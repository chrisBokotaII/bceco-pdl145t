import crypto from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  calculateTepTefGap,
  detectPotentialDuplicates,
  validateFieldReportForSubmission,
} from '../domain/businessRules.ts';
import { generateUniqueId } from '../domain/formatters.ts';
import {
  buildConsolidatedReportModel,
  type ReportingFilterParams,
} from '../domain/reportingEngine.ts';
import { getDb, warmDb, withDbRetry } from '../db/client.ts';
import {
  assignmentToInsert,
  fieldReportToInsert,
  projectToInsert,
  toAssignment,
  toAuditLog,
  toFieldReport,
  toGeneratedReport,
  toProject,
  toSyncLog,
  toUserProfile,
} from '../db/mappers.ts';
import {
  assignments,
  auditLogs,
  fieldReports,
  generatedReports,
  photos,
  projects,
  syncLogs,
  users,
} from '../db/schema.ts';
import {
  buildConsolidatedCsvBuffer,
  buildConsolidatedExcelBuffer,
  buildConsolidatedPdfBuffer,
  buildMultiSiteRoadmapPdfBuffer,
  type BuiltExportArtifact,
  type CsvExportVariant,
} from '../services/export/reportExporter.ts';
import type {
  AgentAssignment,
  AuditLog,
  ExportFormat,
  FieldReport,
  GeneratedReportRecord,
  Project,
  UserProfile,
} from '../types/domain.ts';
import {
  authenticateEmailPassword,
  createSession,
  hashPassword,
  resolveUserFromBearer,
  revokeAllSessionsForUser,
  revokeSession,
  verifyPassword,
} from './auth.ts';
import {
  readPrivateBlob,
  storeImageDataUrl,
} from './blobStore.ts';
import { assertProductionRuntimeGuards, isProduction, isStagingLike } from './env.ts';
import {
  isAllowedWhileMustChangePassword,
  MUST_CHANGE_PASSWORD_CODE,
  validatePasswordComplexity,
} from '../domain/passwordPolicy.ts';
import {
  signedAvatarPath,
  signedPhotoContentPath,
  verifyAvatarAccessToken,
  verifyPhotoAccessToken,
} from './photoAccess.ts';
import { registerMessagingRoutes } from './messagingApi.ts';
import { checkRateLimit, clientKeyFromRequest } from './rateLimit.ts';
import { stripEmbeddedPhotoDataUrls } from './reportSanitize.ts';
import { seedStagingDemoData } from './seedStaging.ts';

const PHOTO_ID_RE = /^[A-Za-z0-9_-]{2,128}$/;
const MIN_AGENT_PASSWORD_LEN = 10;

type StoredReportRecipe = {
  format: ExportFormat;
  csvVariant?: CsvExportVariant;
  isRoadmap?: boolean;
  params: ReportingFilterParams;
};

function normalizeReportingParams(raw: ReportingFilterParams): ReportingFilterParams {
  return {
    periodicity:
      raw.periodicity === 'HEBDOMADAIRE' || raw.periodicity === 'JOURNALIER'
        ? raw.periodicity
        : 'MENSUEL',
    periodKeyFilter: typeof raw.periodKeyFilter === 'string' ? raw.periodKeyFilter : '',
    periodLabel: typeof raw.periodLabel === 'string' ? raw.periodLabel : undefined,
    dataScope: raw.dataScope === 'SOUMIS_ET_VALIDES' ? 'SOUMIS_ET_VALIDES' : 'VALIDES_UNIQUEMENT',
    province: typeof raw.province === 'string' ? raw.province : '',
    territory: typeof raw.territory === 'string' ? raw.territory : '',
    infrastructureType: raw.infrastructureType || '',
    contractor: typeof raw.contractor === 'string' ? raw.contractor : '',
    workStatus: raw.workStatus || '',
    contractStatus: raw.contractStatus || '',
    referenceDate: typeof raw.referenceDate === 'string' ? raw.referenceDate : undefined,
  };
}

interface AuthedRequest extends Request {
  user?: UserProfile;
}

/**
 * Never expose raw private Blob URLs in API JSON.
 * Mint a short-lived signed proxy URL so <img src> works without Bearer headers
 * (same pattern as private report photos).
 */
function publicUserProfile(user: UserProfile, viewerId: string): UserProfile {
  const avatarUrl = user.avatarUrl;
  if (!avatarUrl) return user;
  if (avatarUrl.startsWith('data:')) return user;
  return {
    ...user,
    avatarUrl: signedAvatarPath(user.id, viewerId),
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const user = await resolveUserFromBearer(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    req.user = user;
    if (
      user.mustChangePassword &&
      !isAllowedWhileMustChangePassword(req.method, req.path)
    ) {
      res.status(403).json({
        error: 'Changement de mot de passe obligatoire avant de continuer.',
        code: MUST_CHANGE_PASSWORD_CODE,
      });
      return;
    }
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur d’authentification.' });
  }
}

function requireCoordinator(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== 'COORDINATEUR') {
    res.status(403).json({ error: 'Opération réservée au Coordonnateur.' });
    return;
  }
  next();
}

async function appendAudit(
  actor: UserProfile,
  action: string,
  entityType: string,
  entityId: string,
  details: string
) {
  const db = getDb();
  await db.insert(auditLogs).values({
    id: generateUniqueId('AUD'),
    actorId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    details,
  });
}

/**
 * Production Express API backed by Neon Postgres (/api/auth, /api/v1, staging seed).
 */
export function createPostgresApiApp(): Express {
  if (isProduction()) {
    assertProductionRuntimeGuards();
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4.5mb' }));

  app.use((req, res, next) => {
    const incoming = req.headers['x-request-id'];
    const requestId =
      typeof incoming === 'string' && incoming.trim().length > 0 && incoming.length <= 128
        ? incoming.trim()
        : crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);
    (req as Request & { requestId?: string }).requestId = requestId;
    next();
  });

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // microphone=(self) required for in-app voice notes; camera stays blocked.
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (isProduction()) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Production: no /api/demo/* surface (memory-demo aliases stay for staging/dev only).
  app.use((req, res, next) => {
    if (isProduction() && req.path.startsWith('/api/demo')) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      env: isProduction() ? 'production' : isStagingLike() ? 'staging' : 'development',
      store: 'neon',
    });
  });

  // --- Auth ---
  const handleLogin = async (req: Request, res: Response) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const ipKey = clientKeyFromRequest(req);
    const limited = checkRateLimit({
      key: `login:${ipKey}:${email || 'empty'}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!limited.ok) {
      res.setHeader('Retry-After', String(limited.retryAfterSec));
      res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.' });
      return;
    }
    const result = await authenticateEmailPassword(email, String(req.body?.password ?? ''));
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    await appendAudit(result.user, 'CONNEXION', 'USER', result.user.id, 'Connexion API.');
    res.json({
      adapter: 'NEON_POSTGRES',
      token: result.token,
      user: publicUserProfile(result.user, result.user.id),
    });
  };

  app.post('/api/auth/login', async (req, res) => {
    try {
      await handleLogin(req, res);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Échec de connexion.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      await revokeSession(header.slice(7));
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ adapter: 'NEON_POSTGRES', user: publicUserProfile(req.user!, req.user!.id) });
  });

  app.post('/api/demo/auth/login', (req, res) => {
    void handleLogin(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec de connexion.' });
    });
  });

  app.get('/api/demo/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ adapter: 'NEON_POSTGRES', user: publicUserProfile(req.user!, req.user!.id) });
  });

  // --- Account ---
  const patchProfile = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const body = req.body ?? {};
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };

    if (body.fullName !== undefined) {
      const fullName = String(body.fullName ?? '').trim();
      if (fullName.length < 2 || fullName.length > 120) {
        res.status(400).json({ error: 'Le nom complet doit contenir entre 2 et 120 caractères.' });
        return;
      }
      patch.fullName = fullName;
    }
    if (body.phone !== undefined) patch.phone = String(body.phone ?? '').trim().slice(0, 40);
    if (body.functionTitle !== undefined) {
      patch.functionTitle = String(body.functionTitle ?? '').trim().slice(0, 120);
    }
    if (body.avatarUrl !== undefined) {
      if (body.avatarUrl === null || body.avatarUrl === '') {
        patch.avatarUrl = null;
      } else {
        const dataUrl = String(body.avatarUrl);
        if (!dataUrl.startsWith('data:image/')) {
          res.status(400).json({ error: 'Photo de profil invalide.' });
          return;
        }
        const stored = await storeImageDataUrl({
          dataUrl,
          pathname: `avatars/${user.id}-${Date.now()}.jpg`,
        });
        // Avatars: store proxy path for private blobs so the SPA never embeds a raw private URL.
        // Avatar private blob URL is server-stored; UI should use signed refresh later.
        patch.avatarUrl = stored.storageUrl;
      }
    }

    await db.update(users).set(patch).where(eq(users.id, user.id));
    const rows = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    const updated = publicUserProfile(toUserProfile(rows[0]!), user.id);
    await appendAudit(updated, 'MAJ_PROFIL_COMPTE', 'USER', updated.id, 'Mise à jour profil.');
    res.json({ adapter: 'NEON_POSTGRES', user: updated });
  };

  /** Stream own (or coordinator-visible) avatar without leaking private Blob URLs. */
  const serveAccountAvatar = async (req: AuthedRequest, res: Response) => {
    const queryToken = typeof req.query.t === 'string' ? req.query.t : '';
    const requestedIdRaw =
      typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const db = getDb();

    let self = req.user;
    if (!self && queryToken && requestedIdRaw) {
      const verified = verifyAvatarAccessToken(queryToken, requestedIdRaw);
      if (verified.ok) {
        const uRows = await db.select().from(users).where(eq(users.id, verified.viewerUserId)).limit(1);
        if (
          uRows[0]?.isActive &&
          !(isProduction() && (uRows[0].isDemoData || uRows[0].email.endsWith('@pd145t.test')))
        ) {
          self = toUserProfile(uRows[0]);
        }
      }
    }
    if (!self) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    const requestedId = requestedIdRaw || self.id;
    if (self.role !== 'COORDINATEUR' && requestedId !== self.id) {
      res.status(403).json({ error: 'Accès avatar non autorisé.' });
      return;
    }
    const rows = await db.select().from(users).where(eq(users.id, requestedId)).limit(1);
    const row = rows[0];
    if (!row?.avatarUrl) {
      res.status(404).json({ error: 'Avatar introuvable.' });
      return;
    }
    if (row.avatarUrl.startsWith('data:')) {
      const base64Idx = row.avatarUrl.indexOf('base64,');
      const buf = Buffer.from(row.avatarUrl.slice(base64Idx + 7), 'base64');
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.status(200).send(buf);
      return;
    }
    const privateBlob = await readPrivateBlob(row.avatarUrl);
    if (!privateBlob) {
      res.status(404).json({ error: 'Contenu avatar indisponible.' });
      return;
    }
    res.setHeader('Content-Type', privateBlob.contentType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    const reader = privateBlob.stream.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    res.status(200).send(Buffer.concat(chunks.map((c) => Buffer.from(c))));
  };

  // Bearer OR short-lived signed query token (for <img src>).
  // Keep /avatar for back-compat; prefer /profile-image (fewer client blockers).
  const mountAvatarGet = (path: string) => {
    app.get(path, async (req, res, next) => {
      try {
        const user = await resolveUserFromBearer(req.headers.authorization);
        if (user) (req as AuthedRequest).user = user;
        await serveAccountAvatar(req as AuthedRequest, res);
      } catch (e) {
        next(e);
      }
    });
  };
  mountAvatarGet('/api/v1/account/avatar');
  mountAvatarGet('/api/v1/account/profile-image');
  mountAvatarGet('/api/demo/account/avatar');
  mountAvatarGet('/api/demo/account/profile-image');

  app.patch('/api/v1/account/profile', requireAuth, (req, res) => {
    void patchProfile(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec mise à jour profil.' });
    });
  });
  app.patch('/api/demo/account/profile', requireAuth, (req, res) => {
    void patchProfile(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec mise à jour profil.' });
    });
  });

  const changePassword = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const ipKey = clientKeyFromRequest(req);
    const limited = checkRateLimit({
      key: `pwd:${ipKey}:${user.id}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!limited.ok) {
      res.setHeader('Retry-After', String(limited.retryAfterSec));
      res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.' });
      return;
    }
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const db = getDb();
    const rows = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: 'Compte introuvable.' });
      return;
    }
    if (!(await verifyPassword(currentPassword, row.passwordHash))) {
      res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
      return;
    }
    const complexityError = validatePasswordComplexity(newPassword);
    if (complexityError) {
      res.status(400).json({ error: complexityError });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Le nouveau mot de passe doit être différent de l’actuel.' });
      return;
    }
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    await db
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: false,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));
    await revokeAllSessionsForUser(user.id);
    const { token } = await createSession(user.id);
    const refreshed = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    const updatedUser = publicUserProfile(toUserProfile(refreshed[0]!), user.id);
    await appendAudit(
      updatedUser,
      'CHANGEMENT_MOT_DE_PASSE',
      'USER',
      updatedUser.id,
      row.mustChangePassword
        ? 'Mot de passe temporaire remplacé; flag first-login levé; sessions régénérées.'
        : 'Mot de passe modifié; sessions régénérées.'
    );
    res.json({
      ok: true,
      token,
      user: updatedUser,
      reauthRequired: false,
    });
  };

  app.post('/api/v1/account/password', requireAuth, (req, res) => {
    void changePassword(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec changement mot de passe.' });
    });
  });
  app.post('/api/demo/account/password', requireAuth, (req, res) => {
    void changePassword(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec changement mot de passe.' });
    });
  });

  // --- Bootstrap ---
  const bootstrap = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();

    if (user.role === 'COORDINATEUR') {
      const [uRows, pRows, aRows, rRows, gRows, sRows, audRows] = await withDbRetry(
        () =>
          Promise.all([
            db.select().from(users).orderBy(users.fullName),
            db.select().from(projects).orderBy(projects.matrixNumber),
            db.select().from(assignments).orderBy(desc(assignments.updatedAt)),
            db.select().from(fieldReports).orderBy(desc(fieldReports.updatedAt)),
            db.select().from(generatedReports).orderBy(desc(generatedReports.createdAt)),
            db.select().from(syncLogs).orderBy(desc(syncLogs.createdAt)).limit(200),
            db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(300),
          ]),
        'bootstrap-coord'
      );
      res.json({
        adapter: 'NEON_POSTGRES',
        users: uRows.map((r) => publicUserProfile(toUserProfile(r), user.id)),
        projects: pRows.map(toProject),
        assignments: aRows.map(toAssignment),
        reports: rRows.map(toFieldReport),
        generatedReports: gRows.map(toGeneratedReport),
        syncLogs: sRows.map(toSyncLog),
        auditLogs: audRows.map(toAuditLog),
      });
      return;
    }

    const aRows = await withDbRetry(
      () => db.select().from(assignments).where(eq(assignments.agentId, user.id)),
      'bootstrap-agent-assign'
    );
    const projectIds = [...new Set(aRows.map((a) => a.projectId))];
    const pRows =
      projectIds.length > 0
        ? await withDbRetry(
            () => db.select().from(projects).where(inArray(projects.id, projectIds)),
            'bootstrap-agent-projects'
          )
        : [];
    const rRows = await withDbRetry(
      () => db.select().from(fieldReports).where(eq(fieldReports.agentId, user.id)),
      'bootstrap-agent-reports'
    );
    const sRows = await db
      .select()
      .from(syncLogs)
      .where(eq(syncLogs.userId, user.id))
      .orderBy(desc(syncLogs.createdAt))
      .limit(100);

    res.json({
      adapter: 'NEON_POSTGRES',
      users: [publicUserProfile(user, user.id)],
      projects: pRows.map(toProject),
      assignments: aRows.map(toAssignment),
      reports: rRows.map(toFieldReport),
      generatedReports: [],
      syncLogs: sRows.map(toSyncLog),
      auditLogs: [],
    });
  };

  app.get('/api/v1/bootstrap', requireAuth, (req, res) => {
    void bootstrap(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec bootstrap.' });
    });
  });
  app.get('/api/demo/bootstrap', requireAuth, (req, res) => {
    void bootstrap(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec bootstrap.' });
    });
  });

  // --- Agents ---
  const createAgent = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    const functionTitle = String(req.body?.functionTitle ?? 'Agent Enquêteur Terrain').trim();
    const provinceScope = String(req.body?.provinceScope ?? '').trim();
    const password = String(req.body?.password ?? '').trim();
    if (!email || !fullName) {
      res.status(400).json({ error: 'Nom et e-mail obligatoires.' });
      return;
    }
    if (password.length < MIN_AGENT_PASSWORD_LEN || password.length > 128) {
      res.status(400).json({
        error: `Mot de passe obligatoire (${MIN_AGENT_PASSWORD_LEN}–128 caractères). Aucun mot de passe par défaut.`,
      });
      return;
    }
    if (isProduction() && email.endsWith('@pd145t.test')) {
      res.status(400).json({ error: 'E-mail de démonstration interdit en production.' });
      return;
    }
    const db = getDb();
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail.' });
      return;
    }
    const id = generateUniqueId('USR');
    const now = new Date();
    await db.insert(users).values({
      id,
      email,
      fullName,
      role: 'AGENT_TERRAIN',
      phone,
      functionTitle,
      provinceScope,
      passwordHash: await hashPassword(password),
      mustChangePassword: false,
      isActive: true,
      isDemoData: false,
      createdAt: now,
      updatedAt: now,
    });
    const row = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0]!;
    const agent = publicUserProfile(toUserProfile(row), coord.id);
    await appendAudit(coord, 'CREATION_AGENT', 'USER', agent.id, `Création agent ${agent.fullName}`);
    res.status(201).json({ agent });
  };

  app.post('/api/v1/agents', requireAuth, requireCoordinator, (req, res) => {
    void createAgent(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec création agent.' });
    });
  });
  app.post('/api/demo/agents', requireAuth, requireCoordinator, (req, res) => {
    void createAgent(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Échec création agent.' });
    });
  });

  const updateAgent = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const agentId = String(req.params.agentId);
    const db = getDb();
    const found = await db.select().from(users).where(eq(users.id, agentId)).limit(1);
    if (!found[0] || found[0].role !== 'AGENT_TERRAIN') {
      res.status(404).json({ error: 'Agent introuvable.' });
      return;
    }
    const body = req.body ?? {};
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (body.fullName !== undefined) patch.fullName = String(body.fullName).trim();
    if (body.phone !== undefined) patch.phone = String(body.phone).trim();
    if (body.functionTitle !== undefined) patch.functionTitle = String(body.functionTitle).trim();
    if (body.provinceScope !== undefined) patch.provinceScope = String(body.provinceScope).trim();
    if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);
    await db.update(users).set(patch).where(eq(users.id, agentId));
    const row = (await db.select().from(users).where(eq(users.id, agentId)).limit(1))[0]!;
    const agent = publicUserProfile(toUserProfile(row), coord.id);
    await appendAudit(coord, 'MAJ_AGENT', 'USER', agent.id, `Mise à jour agent ${agent.fullName}`);
    res.json({ agent });
  };

  app.patch('/api/v1/agents/:agentId', requireAuth, requireCoordinator, (req, res) => {
    void updateAgent(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec mise à jour agent.' });
    });
  });
  app.patch('/api/demo/agents/:agentId', requireAuth, requireCoordinator, (req, res) => {
    void updateAgent(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec mise à jour agent.' });
    });
  });

  // --- Projects import ---
  const importProjects = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const incoming = Array.isArray(req.body?.projects) ? (req.body.projects as Project[]) : [];
    if (!incoming.length) {
      res.status(400).json({ error: 'Aucun ouvrage fourni.' });
      return;
    }
    const db = getDb();
    const existing = await db.select({ matrixNumber: projects.matrixNumber }).from(projects);
    const existingMatrix = new Set(existing.map((p) => p.matrixNumber));
    const added: Project[] = [];
    let rejectedCount = 0;
    for (const p of incoming) {
      const matrixNumber = String(p?.matrixNumber ?? '').trim();
      if (!matrixNumber || existingMatrix.has(matrixNumber)) {
        rejectedCount += 1;
        continue;
      }
      const sanitized: Project = {
        ...p,
        id: p.id && /^[a-zA-Z0-9_-]{2,128}$/.test(p.id) ? p.id : generateUniqueId('PRJ'),
        matrixNumber,
        currentGap: calculateTepTefGap(Number(p.currentTep ?? 0), Number(p.currentTef ?? 0)),
        assignedAgentIds: [],
        isDemoData: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await db.insert(projects).values(projectToInsert(sanitized));
      existingMatrix.add(matrixNumber);
      added.push(sanitized);
    }
    if (!added.length) {
      res.status(400).json({ error: 'Importation rejetée.', rejectedCount });
      return;
    }
    await appendAudit(user, 'IMPORT_AUDIT_MATRICE', 'PROJECT', 'BATCH', `Import ${added.length} ouvrages`);
    res.json({ addedCount: added.length, rejectedCount, projects: added });
  };

  app.post('/api/v1/projects/import', requireAuth, requireCoordinator, (req, res) => {
    void importProjects(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec import.' });
    });
  });
  app.post('/api/demo/projects/import', requireAuth, requireCoordinator, (req, res) => {
    void importProjects(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec import.' });
    });
  });

  // --- Assignments ---
  const createAssignments = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const agentId = String(req.body?.agentId ?? '');
    const projectIds: string[] = Array.isArray(req.body?.projectIds) ? req.body.projectIds.map(String) : [];
    const startDate = String(req.body?.startDate ?? new Date().toISOString().slice(0, 10));
    const notes = String(req.body?.notes ?? '');
    const db = getDb();
    const agentRows = await db.select().from(users).where(eq(users.id, agentId)).limit(1);
    const agent = agentRows[0];
    if (!agent || agent.role !== 'AGENT_TERRAIN') {
      res.status(404).json({ error: 'Agent introuvable.' });
      return;
    }
    const created: AgentAssignment[] = [];
    for (const projectId of projectIds) {
      const pRows = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
      const project = pRows[0];
      if (!project) continue;
      const id = generateUniqueId('ASG');
      const now = new Date().toISOString();
      const assignment: AgentAssignment = {
        id,
        agentId: agent.id,
        agentName: agent.fullName,
        projectId: project.id,
        projectMatrixNumber: project.matrixNumber,
        projectName: project.projectName,
        startDate,
        endDate: null,
        status: 'ACTIVE',
        assignedBy: coord.id,
        assignedByName: coord.fullName,
        notes,
        isDemoData: false,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(assignments).values(assignmentToInsert(assignment));
      const agentIds = Array.from(new Set([...(project.assignedAgentIds ?? []), agent.id]));
      await db
        .update(projects)
        .set({ assignedAgentIds: agentIds, updatedAt: new Date() })
        .where(eq(projects.id, project.id));
      created.push(assignment);
    }
    await appendAudit(coord, 'AFFECTATION', 'ASSIGNMENT', 'BATCH', `${created.length} affectation(s)`);
    res.status(201).json({ assignments: created });
  };

  app.post('/api/v1/assignments', requireAuth, requireCoordinator, (req, res) => {
    void createAssignments(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec affectations.' });
    });
  });
  app.post('/api/demo/assignments', requireAuth, requireCoordinator, (req, res) => {
    void createAssignments(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec affectations.' });
    });
  });

  const endAssignment = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const assignmentId = String(req.params.assignmentId);
    const notes = String(req.body?.notes ?? '');
    const db = getDb();
    const rows = await db.select().from(assignments).where(eq(assignments.id, assignmentId)).limit(1);
    if (!rows[0]) {
      res.status(404).json({ error: 'Affectation introuvable.' });
      return;
    }
    const now = new Date();
    await db
      .update(assignments)
      .set({
        status: 'TERMINEE',
        endDate: now.toISOString().slice(0, 10),
        notes: notes || rows[0].notes,
        updatedAt: now,
      })
      .where(eq(assignments.id, assignmentId));
    const updated = toAssignment(
      (await db.select().from(assignments).where(eq(assignments.id, assignmentId)).limit(1))[0]!
    );
    const pRows = await db.select().from(projects).where(eq(projects.id, updated.projectId)).limit(1);
    if (pRows[0]) {
      const ids = (pRows[0].assignedAgentIds ?? []).filter((id) => id !== updated.agentId);
      await db
        .update(projects)
        .set({ assignedAgentIds: ids, updatedAt: now })
        .where(eq(projects.id, updated.projectId));
    }
    await appendAudit(coord, 'CLOTURE_AFFECTATION', 'ASSIGNMENT', assignmentId, notes);
    res.json({ assignment: updated });
  };

  app.post('/api/v1/assignments/:assignmentId/end', requireAuth, requireCoordinator, (req, res) => {
    void endAssignment(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec clôture.' });
    });
  });
  app.post('/api/demo/assignments/:assignmentId/end', requireAuth, requireCoordinator, (req, res) => {
    void endAssignment(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec clôture.' });
    });
  });

  const reassignAssignment = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const assignmentId = String(req.params.assignmentId);
    const targetAgentId = String(req.body?.targetAgentId ?? '');
    const notes = String(req.body?.notes ?? '');
    const db = getDb();
    const rows = await db.select().from(assignments).where(eq(assignments.id, assignmentId)).limit(1);
    if (!rows[0] || rows[0].status !== 'ACTIVE') {
      res.status(404).json({ error: 'Affectation active introuvable.' });
      return;
    }
    const agentRows = await db.select().from(users).where(eq(users.id, targetAgentId)).limit(1);
    if (!agentRows[0] || agentRows[0].role !== 'AGENT_TERRAIN') {
      res.status(404).json({ error: 'Agent cible introuvable.' });
      return;
    }
    if (!agentRows[0].isActive) {
      res.status(400).json({ error: 'Agent cible inactif.' });
      return;
    }
    const now = new Date();
    await db
      .update(assignments)
      .set({
        status: 'REAFFECTEE',
        endDate: now.toISOString().slice(0, 10),
        reassignedToAgentId: targetAgentId,
        notes: notes || rows[0].notes,
        updatedAt: now,
      })
      .where(eq(assignments.id, assignmentId));
    const closed = toAssignment(
      (await db.select().from(assignments).where(eq(assignments.id, assignmentId)).limit(1))[0]!
    );
    const project = (await db.select().from(projects).where(eq(projects.id, closed.projectId)).limit(1))[0]!;
    const newId = generateUniqueId('ASG');
    const newAssignment: AgentAssignment = {
      id: newId,
      agentId: agentRows[0].id,
      agentName: agentRows[0].fullName,
      projectId: project.id,
      projectMatrixNumber: project.matrixNumber,
      projectName: project.projectName,
      startDate: now.toISOString().slice(0, 10),
      endDate: null,
      status: 'ACTIVE',
      assignedBy: coord.id,
      assignedByName: coord.fullName,
      notes,
      isDemoData: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    await db.insert(assignments).values(assignmentToInsert(newAssignment));
    const agentIds = Array.from(
      new Set([
        ...(project.assignedAgentIds ?? []).filter((id) => id !== closed.agentId),
        agentRows[0].id,
      ])
    );
    await db
      .update(projects)
      .set({ assignedAgentIds: agentIds, updatedAt: now })
      .where(eq(projects.id, project.id));
    await appendAudit(coord, 'REAFFECTATION', 'ASSIGNMENT', newId, notes);
    res.json({ closedAssignment: closed, newAssignment });
  };

  app.post('/api/v1/assignments/:assignmentId/reassign', requireAuth, requireCoordinator, (req, res) => {
    void reassignAssignment(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec réaffectation.' });
    });
  });
  app.post('/api/demo/assignments/:assignmentId/reassign', requireAuth, requireCoordinator, (req, res) => {
    void reassignAssignment(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec réaffectation.' });
    });
  });

  // --- Photos ---
  const uploadPhoto = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const photoId = String(req.body?.photoId ?? req.body?.id ?? '').trim();
    const reportId = String(req.body?.reportId ?? '').trim();
    const projectId = String(req.body?.projectId ?? '').trim();
    const fileName = String(req.body?.fileName ?? 'photo.jpg').trim();
    const mimeType = String(req.body?.mimeType ?? 'image/jpeg').trim().toLowerCase();
    const dataUrl = String(req.body?.dataUrl ?? '');
    const checksum = typeof req.body?.checksum === 'string' ? req.body.checksum : undefined;
    if (!photoId || !PHOTO_ID_RE.test(photoId) || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ error: 'Photo invalide.' });
      return;
    }
    const db = getDb();

    if (user.role !== 'COORDINATEUR') {
      if (!projectId) {
        res.status(403).json({ error: 'Projet requis pour l’upload photo.' });
        return;
      }
      const active = await db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.agentId, user.id),
            eq(assignments.projectId, projectId),
            eq(assignments.status, 'ACTIVE')
          )
        )
        .limit(1);
      if (!active[0]) {
        res.status(403).json({ error: 'Upload refusé : aucune affectation active sur cet ouvrage.' });
        return;
      }
    }

    const existing = await db.select().from(photos).where(eq(photos.id, photoId)).limit(1);
    if (existing[0]) {
      if (user.role !== 'COORDINATEUR' && existing[0].agentId !== user.id) {
        res.status(403).json({ error: 'Accès photo non autorisé.' });
        return;
      }
      res.json({
        photoId: existing[0].id,
        remoteUrl: signedPhotoContentPath(existing[0].id, user.id),
        uploadedAt: existing[0].uploadedAt.toISOString(),
        deduplicated: true,
        access: existing[0].blobUrl.startsWith('data:') ? 'local-data-url' : 'private',
      });
      return;
    }
    const stored = await storeImageDataUrl({
      dataUrl,
      pathname: `field-photos/${user.id}/${photoId}`,
      contentType: mimeType.startsWith('image/') ? mimeType : 'image/jpeg',
    });
    const uploadedAt = new Date();
    // Always return signed proxy path — never raw Blob URL or inline data URL to clients.
    const clientUrl = signedPhotoContentPath(photoId, user.id);
    // Neon free compute may suspend during Blob I/O; retry insert only (same photoId → no dup rows).
    await withDbRetry(async () => {
      await warmDb(2);
      const again = await db.select().from(photos).where(eq(photos.id, photoId)).limit(1);
      if (again[0]) return;
      await db.insert(photos).values({
        id: photoId,
        reportId: reportId || null,
        projectId: projectId || null,
        agentId: user.id,
        fileName,
        mimeType: stored.contentType,
        sizeBytes: stored.sizeBytes,
        checksum: checksum ?? null,
        blobUrl: stored.storageUrl,
        caption: String(req.body?.caption ?? ''),
        capturedAt: String(req.body?.capturedAt ?? '') || null,
        uploadedAt,
        isDemoData: false,
      });
    }, 'photo-insert');
    res.status(201).json({
      photoId,
      remoteUrl: clientUrl,
      uploadedAt: uploadedAt.toISOString(),
      deduplicated: false,
      access: stored.access,
    });
  };

  app.post('/api/v1/uploads/photos', requireAuth, (req, res) => {
    void uploadPhoto(req, res).catch((e) => {
      console.error(e);
      const status = typeof e?.status === 'number' ? e.status : 500;
      res.status(status).json({ error: e instanceof Error ? e.message : 'Échec upload.' });
    });
  });
  app.post('/api/demo/uploads/photos', requireAuth, (req, res) => {
    void uploadPhoto(req, res).catch((e) => {
      console.error(e);
      const status = typeof e?.status === 'number' ? e.status : 500;
      res.status(status).json({ error: e instanceof Error ? e.message : 'Échec upload.' });
    });
  });

  const servePhotoContent = async (req: AuthedRequest, res: Response) => {
    const photoId = String(req.params.photoId ?? '').trim();
    const queryToken = typeof req.query.t === 'string' ? req.query.t : '';
    const db = getDb();
    const rows = await withDbRetry(
      () => db.select().from(photos).where(eq(photos.id, photoId)).limit(1),
      'photo-meta'
    );
    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: 'Photo introuvable.' });
      return;
    }

    let authorizedUser = req.user;
    if (!authorizedUser && queryToken) {
      const verified = verifyPhotoAccessToken(queryToken, photoId);
      if (verified.ok) {
        const uRows = await withDbRetry(
          () => db.select().from(users).where(eq(users.id, verified.userId)).limit(1),
          'photo-token-user'
        );
        if (
          uRows[0]?.isActive &&
          !(isProduction() && (uRows[0].isDemoData || uRows[0].email.endsWith('@pd145t.test')))
        ) {
          authorizedUser = toUserProfile(uRows[0]);
        }
      }
    }
    if (!authorizedUser) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    if (authorizedUser.role !== 'COORDINATEUR' && row.agentId !== authorizedUser.id) {
      if (!row.projectId) {
        res.status(403).json({ error: 'Accès photo non autorisé.' });
        return;
      }
      const active = await withDbRetry(
        () =>
          db
            .select()
            .from(assignments)
            .where(
              and(
                eq(assignments.agentId, authorizedUser!.id),
                eq(assignments.projectId, row.projectId!),
                eq(assignments.status, 'ACTIVE')
              )
            )
            .limit(1),
        'photo-assignment'
      );
      if (!active[0]) {
        res.status(403).json({ error: 'Accès photo non autorisé.' });
        return;
      }
    }

    if (row.blobUrl.startsWith('data:')) {
      const base64Idx = row.blobUrl.indexOf('base64,');
      const buf = Buffer.from(row.blobUrl.slice(base64Idx + 7), 'base64');
      res.setHeader('Content-Type', row.mimeType || 'image/jpeg');
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).send(buf);
      return;
    }

    const privateBlob = await readPrivateBlob(row.blobUrl);
    if (!privateBlob) {
      res.status(404).json({ error: 'Contenu photo indisponible.' });
      return;
    }
    res.setHeader('Content-Type', privateBlob.contentType || row.mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    // Node ReadableStream → Express: convert via Buffer for serverless compatibility
    const reader = privateBlob.stream.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    res.status(200).send(Buffer.concat(chunks.map((c) => Buffer.from(c))));
  };

  // Auth optional here: Bearer OR short-lived signed query token (for <img src>).
  app.get('/api/v1/photos/:photoId/content', async (req, res, next) => {
    try {
      const user = await resolveUserFromBearer(req.headers.authorization);
      if (user) (req as AuthedRequest).user = user;
      await servePhotoContent(req as AuthedRequest, res);
    } catch (e) {
      next(e);
    }
  });
  app.get('/api/demo/photos/:photoId/content', async (req, res, next) => {
    try {
      const user = await resolveUserFromBearer(req.headers.authorization);
      if (user) (req as AuthedRequest).user = user;
      await servePhotoContent(req as AuthedRequest, res);
    } catch (e) {
      next(e);
    }
  });

  // --- Reports ---
  const submitReport = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const report = req.body?.report as FieldReport | undefined;
    if (!report?.id || !report.projectId) {
      res.status(400).json({ error: 'Fiche invalide.' });
      return;
    }
    const db = getDb();
    if (report.clientSubmissionId) {
      const prior = await db
        .select()
        .from(fieldReports)
        .where(eq(fieldReports.clientSubmissionId, report.clientSubmissionId))
        .limit(1);
      if (prior[0]) {
        const priorReport = toFieldReport(prior[0]);
        if (user.role !== 'COORDINATEUR' && priorReport.agentId !== user.id) {
          res.status(403).json({ error: 'Soumission refusée : identifiant client déjà utilisé.' });
          return;
        }
        res.json({
          report: priorReport,
          conflictDetected: false,
          duplicates: [],
          idempotentReplay: true,
        });
        return;
      }
    }

    // Agents may only submit for an active assignment on the project.
    if (user.role !== 'COORDINATEUR') {
      const active = await db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.agentId, user.id),
            eq(assignments.projectId, report.projectId),
            eq(assignments.status, 'ACTIVE')
          )
        )
        .limit(1);
      if (!active[0]) {
        res.status(409).json({
          error:
            'Affectation inactive ou réassignée sur le serveur. La fiche locale est conservée — contactez le Coordonnateur.',
          conflictDetected: true,
        });
        return;
      }
      if (report.assignmentId && report.assignmentId !== active[0].id) {
        res.status(409).json({
          error:
            'L’affectation locale ne correspond plus à l’affectation active serveur. Soumission bloquée sans perte de données locales.',
          conflictDetected: true,
        });
        return;
      }
    }

    const validationErrors = validateFieldReportForSubmission(report);
    if (validationErrors.length > 0) {
      res.status(400).json({
        error: validationErrors.map((e) => e.message).join('; ') || 'Validation échouée.',
      });
      return;
    }

    const siblings = await db
      .select()
      .from(fieldReports)
      .where(and(eq(fieldReports.projectId, report.projectId), eq(fieldReports.agentId, user.id)));
    const duplicates = detectPotentialDuplicates(
      report,
      siblings.map(toFieldReport)
    );

    const existing = await db.select().from(fieldReports).where(eq(fieldReports.id, report.id)).limit(1);
    if (existing[0]) {
      const prior = toFieldReport(existing[0]);
      if (prior.status === 'VALIDE') {
        res.status(409).json({
          error: 'Fiche déjà validée : historique préservé, écrasement interdit.',
          report: prior,
          conflictDetected: true,
          duplicates: [],
          idempotentReplay: false,
        });
        return;
      }
      if (prior.status === 'SOUMIS' || prior.status === 'EN_COURS_VERIFICATION') {
        res.status(409).json({
          error:
            'Fiche déjà en cours de vérification. Attendez la décision du Coordonnateur ou une demande de correction.',
          report: prior,
          conflictDetected: true,
          duplicates: [],
          idempotentReplay: false,
        });
        return;
      }
      if (prior.agentId !== user.id && user.role !== 'COORDINATEUR') {
        res.status(403).json({ error: 'Soumission refusée : fiche appartenant à un autre agent.' });
        return;
      }
    }

    const projectRows = await db.select().from(projects).where(eq(projects.id, report.projectId)).limit(1);
    const projectRow = projectRows[0] ? toProject(projectRows[0]) : null;

    const now = new Date().toISOString();
    const priorReport = existing[0] ? toFieldReport(existing[0]) : null;
    const nextVersion = priorReport ? priorReport.version + 1 : report.version || 1;
    const versionHistory = priorReport
      ? [
          ...(priorReport.versionHistory ?? []),
          {
            version: priorReport.version,
            savedAt: now,
            statusAtSnapshot: priorReport.status,
            currentTep: priorReport.currentTep,
            currentTef: priorReport.currentTef,
            workStatus: priorReport.progress.workStatus,
            summary: `Resoumission agent ${user.id}`,
          },
        ]
      : [];

    const ownerAgentId = priorReport?.agentId ?? (user.role === 'COORDINATEUR' ? report.agentId : user.id);
    const ownerAgentName =
      priorReport?.agentName ?? (user.role === 'COORDINATEUR' ? report.agentName : user.fullName);

    const lockedIdentification = projectRow
      ? {
          ...report.identification,
          matrixNumber: projectRow.matrixNumber,
          province: projectRow.province,
          territory: projectRow.territory,
          sectorChiefdom: projectRow.sectorChiefdom,
          infrastructureType: projectRow.infrastructureType,
          projectName: projectRow.projectName,
          contractor: projectRow.contractor,
          contractStatus: projectRow.contractStatus,
          startDate: projectRow.startDate,
          definitiveReceptionDeadline: projectRow.definitiveReceptionDeadline,
        }
      : report.identification;

    const toSave: FieldReport = stripEmbeddedPhotoDataUrls({
      ...report,
      identification: lockedIdentification,
      agentId: ownerAgentId || user.id,
      agentName: ownerAgentName || user.fullName,
      reviews: priorReport?.reviews ?? [],
      validatedAt: priorReport?.validatedAt,
      createdAt: priorReport?.createdAt ?? report.createdAt ?? now,
      status: 'SOUMIS',
      syncStatus: 'SYNCHRONISE',
      potentialDuplicateOf: duplicates,
      version: nextVersion,
      versionHistory,
      submittedAt: now,
      lastSyncedAt: now,
      updatedAt: now,
      isDemoData: false,
    });

    if (existing[0]) {
      await db
        .update(fieldReports)
        .set(fieldReportToInsert(toSave))
        .where(eq(fieldReports.id, report.id));
    } else {
      await db.insert(fieldReports).values({
        ...fieldReportToInsert(toSave),
        clientSubmissionId: toSave.clientSubmissionId || null,
      });
    }

    await appendAudit(user, 'SOUMISSION_FICHE', 'REPORT', toSave.id, `Soumission ${toSave.matrixNumber}`);
    res.status(201).json({
      report: toSave,
      conflictDetected: false,
      duplicates,
      idempotentReplay: false,
    });
  };

  app.post('/api/v1/reports', requireAuth, (req, res) => {
    void submitReport(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec soumission.' });
    });
  });
  app.post('/api/demo/reports', requireAuth, (req, res) => {
    void submitReport(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec soumission.' });
    });
  });

  const reviewReport = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const reportId = String(req.params.reportId);
    const decision = String(req.body?.decision ?? '') as FieldReport['status'];
    const comment = String(req.body?.comment ?? '');
    if (!['EN_COURS_VERIFICATION', 'VALIDE', 'RETOURNE'].includes(decision)) {
      res.status(400).json({ error: 'Décision invalide.' });
      return;
    }
    const db = getDb();
    const rows = await db.select().from(fieldReports).where(eq(fieldReports.id, reportId)).limit(1);
    if (!rows[0]) {
      res.status(404).json({ error: 'Fiche introuvable.' });
      return;
    }
    const report = toFieldReport(rows[0]);
    const review = {
      id: generateUniqueId('REV'),
      reportId,
      reportVersion: report.version,
      reviewerId: coord.id,
      reviewerName: coord.fullName,
      decision: decision as 'EN_COURS_VERIFICATION' | 'VALIDE' | 'RETOURNE',
      comment,
      createdAt: new Date().toISOString(),
    };
    const updated: FieldReport = {
      ...report,
      status: decision,
      reviews: [...report.reviews, review],
      validatedAt: decision === 'VALIDE' ? new Date().toISOString() : report.validatedAt,
      updatedAt: new Date().toISOString(),
    };
    await db.update(fieldReports).set(fieldReportToInsert(updated)).where(eq(fieldReports.id, reportId));

    let project: Project | undefined;
    if (decision === 'VALIDE') {
      const pRows = await db.select().from(projects).where(eq(projects.id, report.projectId)).limit(1);
      if (pRows[0]) {
        project = toProject(pRows[0]);
        project = {
          ...project,
          currentStatus: report.progress.workStatus,
          currentTep: report.currentTep,
          currentTef: report.currentTef,
          currentGap: calculateTepTefGap(report.currentTep, report.currentTef),
          latestPeriodRealization: report.progress.periodWorksExecuted,
          latestExecutionStages: report.progress.executionStages,
          lastValidatedReportId: report.id,
          lastValidatedAt: updated.validatedAt,
          updatedAt: new Date().toISOString(),
        };
        await db.update(projects).set(projectToInsert(project)).where(eq(projects.id, project.id));
      }
    }

    await appendAudit(coord, 'REVUE_FICHE', 'REPORT', reportId, `Décision ${decision}`);
    res.json({ report: updated, review, project });
  };

  app.post('/api/v1/reports/:reportId/review', requireAuth, requireCoordinator, (req, res) => {
    void reviewReport(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec revue.' });
    });
  });
  app.post('/api/demo/reports/:reportId/review', requireAuth, requireCoordinator, (req, res) => {
    void reviewReport(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec revue.' });
    });
  });

  // --- Sync logs ---
  const postSyncLog = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const id = generateUniqueId('SYN');
    const createdAt = new Date();
    await db.insert(syncLogs).values({
      id,
      userId: user.id,
      syncedCount: Number(req.body?.syncedCount ?? 0),
      failedCount: Number(req.body?.failedCount ?? 0),
      conflictCount: Number(req.body?.conflictCount ?? 0),
      summary: String(req.body?.summary ?? ''),
      createdAt,
    });
    res.status(201).json({
      syncLog: {
        id,
        userId: user.id,
        syncedCount: Number(req.body?.syncedCount ?? 0),
        failedCount: Number(req.body?.failedCount ?? 0),
        conflictCount: Number(req.body?.conflictCount ?? 0),
        summary: String(req.body?.summary ?? ''),
        createdAt: createdAt.toISOString(),
      },
    });
  };

  app.post('/api/v1/sync-logs', requireAuth, (req, res) => {
    void postSyncLog(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec sync log.' });
    });
  });
  app.post('/api/demo/sync-logs', requireAuth, (req, res) => {
    void postSyncLog(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec sync log.' });
    });
  });

  // --- Generated reports + exports ---
  const recordGenerated = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const body = req.body as Partial<GeneratedReportRecord>;
    const id = generateUniqueId('RPT-GEN');
    const createdAt = new Date();
    const record: GeneratedReportRecord = {
      id,
      title: String(body.title ?? 'Rapport consolidé BCECO / PDL-145T'),
      periodicity: body.periodicity ?? 'MENSUEL',
      periodLabel: String(body.periodLabel ?? ''),
      format: body.format ?? 'PDF',
      dataScope: body.dataScope ?? 'VALIDES_UNIQUEMENT',
      filtersSummary: String(body.filtersSummary ?? 'Périmètre national'),
      generatedBy: coord.id,
      generatedByName: coord.fullName,
      projectCount: Number(body.projectCount ?? 0),
      reportCount: Number(body.reportCount ?? 0),
      averageTep: Number(body.averageTep ?? 0),
      averageTef: Number(body.averageTef ?? 0),
      isDemoData: false,
      createdAt: createdAt.toISOString(),
    };
    const db = getDb();
    await db.insert(generatedReports).values({
      id: record.id,
      title: record.title,
      periodicity: record.periodicity,
      periodLabel: record.periodLabel,
      format: record.format,
      dataScope: record.dataScope,
      filtersSummary: record.filtersSummary,
      generatedBy: record.generatedBy,
      generatedByName: record.generatedByName,
      projectCount: record.projectCount,
      reportCount: record.reportCount,
      averageTep: String(record.averageTep),
      averageTef: String(record.averageTef),
      isDemoData: false,
      createdAt,
    });
    await appendAudit(
      coord,
      'GENERATION_RAPPORT',
      'GENERATED_REPORT',
      record.id,
      `Export ${record.format} (${record.periodicity} — ${record.periodLabel}) sur ${record.projectCount} ouvrages.`
    );
    res.status(201).json({ generatedReport: record });
  };

  app.post('/api/v1/generated-reports', requireAuth, requireCoordinator, (req, res) => {
    void recordGenerated(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec enregistrement rapport.' });
    });
  });
  app.post('/api/demo/generated-reports', requireAuth, requireCoordinator, (req, res) => {
    void recordGenerated(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec enregistrement rapport.' });
    });
  });

  const reportingPreview = async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const [pRows, rRows] = await Promise.all([
      db.select().from(projects),
      db.select().from(fieldReports),
    ]);
    const params = normalizeReportingParams(
      (req.body?.params ?? req.body ?? {}) as ReportingFilterParams
    );
    const model = buildConsolidatedReportModel(
      pRows.map(toProject),
      rRows.map(toFieldReport),
      params
    );
    res.json({ model });
  };

  app.post('/api/v1/reporting/preview', requireAuth, requireCoordinator, (req, res) => {
    void reportingPreview(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec aperçu reporting.' });
    });
  });
  app.post('/api/demo/reporting/preview', requireAuth, requireCoordinator, (req, res) => {
    void reportingPreview(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec aperçu reporting.' });
    });
  });

  const reportingExport = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const format = String(req.body?.format ?? 'PDF').toUpperCase() as ExportFormat;
    const csvVariant = (req.body?.csvVariant ?? 'MATRICE_21') as CsvExportVariant;
    const isRoadmap = Boolean(req.body?.isRoadmap);
    if (!['EXCEL', 'CSV', 'PDF'].includes(format)) {
      res.status(400).json({ error: 'Format d’export invalide (formats autorisés : EXCEL, CSV, PDF).' });
      return;
    }
    const params = normalizeReportingParams((req.body?.params ?? {}) as ReportingFilterParams);
    const db = getDb();
    const [pRows, rRows] = await withDbRetry(async () => {
      await warmDb(2);
      return Promise.all([db.select().from(projects), db.select().from(fieldReports)]);
    }, 'export-read');
    const model = buildConsolidatedReportModel(
      pRows.map(toProject),
      rRows.map(toFieldReport),
      params
    );
    if (model.rows.length === 0) {
      res.status(400).json({
        error: 'Aucun ouvrage ne correspond aux filtres sélectionnés. Élargissez le périmètre avant d’exporter.',
      });
      return;
    }
    const now = new Date();
    const ctx = {
      model,
      generatedByName: coord.fullName,
      generatedAt: now.toISOString(),
      isDemoData: false,
    };
    let artifact: BuiltExportArtifact;
    if (format === 'EXCEL') {
      artifact = buildConsolidatedExcelBuffer(ctx);
    } else if (format === 'CSV') {
      artifact = buildConsolidatedCsvBuffer(ctx, csvVariant);
    } else if (isRoadmap) {
      artifact = buildMultiSiteRoadmapPdfBuffer(ctx);
    } else {
      artifact = buildConsolidatedPdfBuffer(ctx);
    }
    const title = isRoadmap
      ? `Annexe Terrain — Feuille de Route Multi-Chantiers (${params.province || 'National'})`
      : format === 'CSV' && csvVariant !== 'MATRICE_21'
        ? `${model.title} — Annexe CSV (${csvVariant})`
        : model.title;
    const id = generateUniqueId('RPT-GEN');
    const recipe: StoredReportRecipe = {
      format,
      csvVariant: format === 'CSV' ? csvVariant : undefined,
      isRoadmap: format === 'PDF' ? isRoadmap : undefined,
      params: model.params,
    };
    // Archive row is additive metadata only; new id each request → no duplicate overwrite of prior exports.
    await withDbRetry(async () => {
      await db.insert(generatedReports).values({
        id,
        title: title.slice(0, 220),
        periodicity: model.params.periodicity,
        periodLabel: model.params.periodLabel.slice(0, 80),
        format,
        dataScope: model.params.dataScope,
        filtersSummary: model.filtersSummary,
        generatedBy: coord.id,
        generatedByName: coord.fullName,
        projectCount: model.kpis.totalProjects,
        reportCount: model.kpis.reportsCount,
        averageTep: String(model.kpis.averageTep),
        averageTef: String(model.kpis.averageTef),
        recipe,
        isDemoData: false,
        createdAt: now,
      });
    }, 'export-archive');
    await withDbRetry(
      () =>
        appendAudit(
          coord,
          'GENERATION_RAPPORT',
          'GENERATED_REPORT',
          id,
          `Export serveur ${format}${isRoadmap ? ' (Feuille de Route)' : ''} (${model.params.periodicity} — ${model.params.periodLabel}) sur ${model.kpis.totalProjects} ouvrages.`
        ),
      'export-audit'
    );
    res.setHeader('Content-Type', artifact.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${artifact.fileName}"`);
    res.setHeader('X-Generated-Report-Id', id);
    res.setHeader('X-Export-Filename', artifact.fileName);
    res.setHeader(
      'X-Validation-Status',
      model.hasCheckFailures ? 'FAIL' : model.allChecksPassed ? 'PASS' : 'WARNING'
    );
    res.status(200).send(Buffer.from(artifact.bytes));
  };

  app.post('/api/v1/reporting/export', requireAuth, requireCoordinator, (req, res) => {
    void reportingExport(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec export reporting.' });
    });
  });
  app.post('/api/demo/reporting/export', requireAuth, requireCoordinator, (req, res) => {
    void reportingExport(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec export reporting.' });
    });
  });

  const downloadArchived = async (req: AuthedRequest, res: Response) => {
    const coord = req.user!;
    const reportId = String(req.params.reportId ?? '').trim();
    const db = getDb();
    const rows = await db.select().from(generatedReports).where(eq(generatedReports.id, reportId)).limit(1);
    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: 'Archive de rapport introuvable.' });
      return;
    }
    const recipe = (row.recipe as StoredReportRecipe | null) ?? {
      format: row.format as ExportFormat,
      isRoadmap: row.title.toLowerCase().includes('feuille de route'),
      params: {
        periodicity: row.periodicity as ReportingFilterParams['periodicity'],
        periodLabel: row.periodLabel,
        dataScope: row.dataScope as ReportingFilterParams['dataScope'],
      },
    };
    const [pRows, rRows] = await Promise.all([
      db.select().from(projects),
      db.select().from(fieldReports),
    ]);
    const model = buildConsolidatedReportModel(
      pRows.map(toProject),
      rRows.map(toFieldReport),
      recipe.params
    );
    const ctx = {
      model,
      generatedByName: row.generatedByName || coord.fullName,
      generatedAt: row.createdAt.toISOString(),
      isDemoData: row.isDemoData,
    };
    let artifact: BuiltExportArtifact;
    if (recipe.format === 'EXCEL') {
      artifact = buildConsolidatedExcelBuffer(ctx);
    } else if (recipe.format === 'CSV') {
      artifact = buildConsolidatedCsvBuffer(ctx, recipe.csvVariant ?? 'MATRICE_21');
    } else if (recipe.isRoadmap) {
      artifact = buildMultiSiteRoadmapPdfBuffer(ctx);
    } else {
      artifact = buildConsolidatedPdfBuffer(ctx);
    }
    res.setHeader('Content-Type', artifact.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${artifact.fileName}"`);
    res.setHeader('X-Export-Filename', artifact.fileName);
    res.status(200).send(Buffer.from(artifact.bytes));
  };

  app.get('/api/v1/generated-reports/:reportId/download', requireAuth, requireCoordinator, (req, res) => {
    void downloadArchived(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec téléchargement archive.' });
    });
  });
  app.get('/api/demo/generated-reports/:reportId/download', requireAuth, requireCoordinator, (req, res) => {
    void downloadArchived(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: 'Échec téléchargement archive.' });
    });
  });

  // --- Staging seed ---
  app.post('/api/staging/seed', async (req, res) => {
    if (!isStagingLike()) {
      res.status(403).json({ error: 'Seed interdit hors staging.' });
      return;
    }
    const secret = process.env.STAGING_SEED_SECRET;
    if (!secret || req.headers['x-staging-seed-secret'] !== secret) {
      res.status(401).json({ error: 'Secret de seed invalide.' });
      return;
    }
    try {
      const counts = await seedStagingDemoData();
      res.json({ ok: true, ...counts });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Seed échoué.' });
    }
  });

  registerMessagingRoutes(app, { apiPrefix: '/api/v1', requireAuth });
  registerMessagingRoutes(app, { apiPrefix: '/api/demo', requireAuth });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API introuvable.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' && err && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message = err instanceof Error ? err.message : 'Erreur interne API.';
    console.error(`[api-error] status=${status} message=${message.slice(0, 200)}`);
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: status >= 500 ? 'Erreur interne API.' : message,
    });
  });

  return app;
}
