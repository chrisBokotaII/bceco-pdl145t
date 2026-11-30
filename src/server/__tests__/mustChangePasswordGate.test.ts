/**
 * Integration-style tests for mustChangePassword gating on the Neon Express API.
 * Uses an in-memory stub of the DB layer via real bcrypt + route allowlist helpers,
 * and exercises createPostgresApiApp when DATABASE_URL is unavailable by testing
 * the policy + a lightweight Express harness with injected user state.
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import type { Server } from 'node:http';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  isAllowedWhileMustChangePassword,
  MUST_CHANGE_PASSWORD_CODE,
  validatePasswordComplexity,
} from '../../domain/passwordPolicy.ts';
import { hashPassword, verifyPassword, mintSessionToken, hashToken } from '../auth.ts';

interface AuthedRequest extends Request {
  user?: { id: string; mustChangePassword?: boolean };
}

function buildGateApp(user: { id: string; mustChangePassword: boolean }): Express {
  const app = express();
  app.use(express.json());

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    req.user = user;
    if (user.mustChangePassword && !isAllowedWhileMustChangePassword(req.method, req.path)) {
      res.status(403).json({
        error: 'Changement de mot de passe obligatoire avant de continuer.',
        code: MUST_CHANGE_PASSWORD_CODE,
      });
      return;
    }
    next();
  };

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });
  app.post('/api/auth/logout', requireAuth, (_req, res) => {
    res.json({ ok: true });
  });
  app.post('/api/v1/account/password', requireAuth, (_req, res) => {
    res.json({ ok: true, token: 'new-token', user: { ...user, mustChangePassword: false } });
  });
  app.get('/api/v1/bootstrap', requireAuth, (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/api/v1/projects', requireAuth, (_req, res) => {
    res.json({ projects: [] });
  });
  return app;
}

describe('mustChangePassword HTTP gate', () => {
  let server: Server;
  let baseUrl = '';

  before(async () => {
    const app = buildGateApp({ id: 'USR-TEST', mustChangePassword: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  async function hit(path: string, method = 'GET') {
    const res = await fetch(`${baseUrl}${path}`, { method });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  it('allows me, logout, and password change while flag is set', async () => {
    assert.equal((await hit('/api/auth/me')).status, 200);
    assert.equal((await hit('/api/auth/logout', 'POST')).status, 200);
    assert.equal((await hit('/api/v1/account/password', 'POST')).status, 200);
  });

  it('blocks protected APIs with MUST_CHANGE_PASSWORD', async () => {
    const boot = await hit('/api/v1/bootstrap');
    assert.equal(boot.status, 403);
    assert.equal(boot.body.code, MUST_CHANGE_PASSWORD_CODE);

    const projects = await hit('/api/v1/projects');
    assert.equal(projects.status, 403);
    assert.equal(projects.body.code, MUST_CHANGE_PASSWORD_CODE);
  });
});

describe('password change crypto + session material', () => {
  it('hashes with bcrypt and verifies; session tokens are distinct', async () => {
    const pwd = 'TempPassw0rd!xyz';
    const hash = await hashPassword(pwd);
    assert.equal(hash.startsWith('$2'), true);
    assert.equal(await verifyPassword(pwd, hash), true);
    assert.equal(await verifyPassword('wrong', hash), false);
    assert.equal(validatePasswordComplexity(pwd), null);

    const t1 = mintSessionToken();
    const t2 = mintSessionToken();
    assert.notEqual(t1, t2);
    assert.notEqual(hashToken(t1), t1);
  });
});
