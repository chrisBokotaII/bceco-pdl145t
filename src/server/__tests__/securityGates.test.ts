import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import { detectImageKind, mimeForKind, stripJpegExif } from '../blobStore.ts';
import { checkRateLimit } from '../rateLimit.ts';
import { hashToken, mintSessionToken, GENERIC_AUTH_ERROR } from '../auth.ts';
import { generateUniqueId } from '../../domain/formatters.ts';
import { isDemoEmail, isProduction } from '../env.ts';

describe('auth primitives', () => {
  it('stores only hashed session tokens', () => {
    const token = mintSessionToken();
    assert.equal(token.length >= 32, true);
    const hashed = hashToken(token);
    assert.equal(hashed, createHash('sha256').update(token).digest('hex'));
    assert.notEqual(hashed, token);
  });

  it('uses cryptographically strong session material', () => {
    const a = mintSessionToken();
    const b = mintSessionToken();
    assert.notEqual(a, b);
    assert.equal(Buffer.from(a, 'base64url').length >= 24, true);
  });

  it('exposes a generic auth error constant', () => {
    assert.equal(GENERIC_AUTH_ERROR, 'Identifiants incorrects.');
  });
});

describe('rate limiting', () => {
  it('blocks after the configured login window', () => {
    const key = `test:${randomBytes(4).toString('hex')}`;
    for (let i = 0; i < 3; i++) {
      assert.equal(checkRateLimit({ key, limit: 3, windowMs: 60_000 }).ok, true);
    }
    const blocked = checkRateLimit({ key, limit: 3, windowMs: 60_000 });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.retryAfterSec >= 1, true);
  });
});

describe('photo magic bytes', () => {
  it('accepts jpeg/png/webp headers and rejects arbitrary bytes', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP'),
    ]);
    assert.equal(detectImageKind(jpeg), 'jpeg');
    assert.equal(detectImageKind(png), 'png');
    assert.equal(detectImageKind(webp), 'webp');
    assert.equal(detectImageKind(Buffer.from('not-an-image')), null);
    assert.equal(mimeForKind('jpeg'), 'image/jpeg');
  });

  it('strips JPEG APP1 EXIF while keeping SOI/SOF/SOS structure', () => {
    // Minimal JPEG: SOI + APP1 (fake EXIF) + SOS-like tail
    const app1Payload = Buffer.from('Exif\0\0GPS-SECRET');
    const app1Len = app1Payload.length + 2;
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff]),
      app1Payload,
      Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]),
    ]);
    const stripped = stripJpegExif(jpeg);
    assert.equal(stripped[0], 0xff);
    assert.equal(stripped[1], 0xd8);
    assert.equal(stripped.includes(Buffer.from('GPS-SECRET')), false);
    assert.equal(detectImageKind(stripped), 'jpeg');
  });
});

describe('ids and env gates', () => {
  it('generates unique prefixed ids', () => {
    const a = generateUniqueId('SUB');
    const b = generateUniqueId('SUB');
    assert.notEqual(a, b);
    assert.match(a, /^SUB-\d{8}-[0-9A-F]+$/);
  });

  it('detects demo emails', () => {
    assert.equal(isDemoEmail('agent1.demo@pd145t.test'), true);
    assert.equal(isDemoEmail('coordonnateur@bceco.cd'), false);
  });

  it('production env detection respects APP_ENV', () => {
    const prev = process.env.APP_ENV;
    try {
      process.env.APP_ENV = 'production';
      assert.equal(isProduction(), true);
      process.env.APP_ENV = 'staging';
      assert.equal(isProduction(), false);
    } finally {
      if (prev === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prev;
    }
  });
});
