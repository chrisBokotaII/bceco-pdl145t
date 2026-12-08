import { and, eq } from 'drizzle-orm';
import type { Express, NextFunction, Request, Response } from 'express';
import { getDb } from '../db/client.ts';
import { conversationKeyWraps, conversations, messagingUserKeys } from '../db/schema.ts';
import type { UserProfile } from '../types/domain.ts';

interface AuthedRequest extends Request {
  user?: UserProfile;
}

type AuthMiddleware = (req: AuthedRequest, res: Response, next: NextFunction) => void;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

function wrap(handler: (req: AuthedRequest, res: Response) => Promise<void>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };
}

async function assertParticipant(conversationId: string, user: UserProfile) {
  const db = getDb();
  const rows = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  const row = rows[0];
  if (!row) throw httpError(404, 'Conversation introuvable.');
  if (row.agentId !== user.id && row.coordinatorId !== user.id) {
    throw httpError(403, 'Accès refusé à cette conversation.');
  }
  return row;
}

export function registerMessagingE2eRoutes(
  app: Express,
  opts: {
    apiPrefix: '/api/v1' | '/api/demo';
    requireAuth: AuthMiddleware;
  }
): void {
  const { apiPrefix, requireAuth } = opts;

  const upsertMyKey = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const publicKeySpki = String((req.body as { publicKeySpki?: string })?.publicKeySpki ?? '').trim();
    if (!publicKeySpki || publicKeySpki.length < 80 || publicKeySpki.length > 2000) {
      throw httpError(400, 'Clé publique invalide.');
    }
    const db = getDb();
    const now = new Date();
    const existing = await db
      .select()
      .from(messagingUserKeys)
      .where(eq(messagingUserKeys.userId, user.id))
      .limit(1);
    if (existing[0]) {
      await db
        .update(messagingUserKeys)
        .set({ publicKeySpki, updatedAt: now })
        .where(eq(messagingUserKeys.userId, user.id));
    } else {
      await db.insert(messagingUserKeys).values({
        userId: user.id,
        publicKeySpki,
        createdAt: now,
        updatedAt: now,
      });
    }
    res.json({ ok: true, publicKeySpki });
  };

  const getUserKey = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const userId = String(req.params.userId ?? '').trim();
    if (!userId) throw httpError(400, 'userId requis.');
    void user;
    const db = getDb();
    const rows = await db
      .select()
      .from(messagingUserKeys)
      .where(eq(messagingUserKeys.userId, userId))
      .limit(1);
    res.json({ publicKeySpki: rows[0]?.publicKeySpki ?? null });
  };

  const listWraps = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    const conv = await assertParticipant(conversationId, user);
    const db = getDb();
    const rows = await db
      .select()
      .from(conversationKeyWraps)
      .where(eq(conversationKeyWraps.conversationId, conversationId));
    const allowed = new Set([conv.agentId, conv.coordinatorId]);
    res.json({
      wraps: rows
        .filter((r) => allowed.has(r.userId))
        .map((r) => ({
          userId: r.userId,
          wrap: {
            ephemeralPublicKey: r.ephemeralPublicKey,
            iv: r.iv,
            ciphertext: r.ciphertext,
          },
        })),
    });
  };

  const putWraps = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    const conv = await assertParticipant(conversationId, user);
    const body = req.body as {
      wraps?: Array<{
        userId: string;
        wrap: { ephemeralPublicKey: string; iv: string; ciphertext: string };
      }>;
    };
    const wraps = Array.isArray(body?.wraps) ? body.wraps : [];
    if (!wraps.length || wraps.length > 4) throw httpError(400, 'wraps invalides.');
    const allowed = new Set([conv.agentId, conv.coordinatorId]);
    const db = getDb();
    const now = new Date();
    for (const item of wraps) {
      const userId = String(item?.userId ?? '').trim();
      const wrap = item?.wrap;
      if (!allowed.has(userId)) throw httpError(403, 'Participant invalide.');
      if (!wrap?.ephemeralPublicKey || !wrap.iv || !wrap.ciphertext) {
        throw httpError(400, 'Wrap incomplet.');
      }
      const existing = await db
        .select()
        .from(conversationKeyWraps)
        .where(
          and(
            eq(conversationKeyWraps.conversationId, conversationId),
            eq(conversationKeyWraps.userId, userId)
          )
        )
        .limit(1);
      if (existing[0]) {
        await db
          .update(conversationKeyWraps)
          .set({
            ephemeralPublicKey: String(wrap.ephemeralPublicKey).slice(0, 2000),
            iv: String(wrap.iv).slice(0, 128),
            ciphertext: String(wrap.ciphertext).slice(0, 4000),
            updatedAt: now,
          })
          .where(
            and(
              eq(conversationKeyWraps.conversationId, conversationId),
              eq(conversationKeyWraps.userId, userId)
            )
          );
      } else {
        await db.insert(conversationKeyWraps).values({
          conversationId,
          userId,
          ephemeralPublicKey: String(wrap.ephemeralPublicKey).slice(0, 2000),
          iv: String(wrap.iv).slice(0, 128),
          ciphertext: String(wrap.ciphertext).slice(0, 4000),
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    res.json({ ok: true });
  };

  app.put(`${apiPrefix}/messages/e2e/keys/me`, requireAuth, wrap(upsertMyKey));
  app.get(`${apiPrefix}/messages/e2e/keys/:userId`, requireAuth, wrap(getUserKey));
  app.get(`${apiPrefix}/messages/conversations/:id/e2e/wraps`, requireAuth, wrap(listWraps));
  app.put(`${apiPrefix}/messages/conversations/:id/e2e/wraps`, requireAuth, wrap(putWraps));
}
