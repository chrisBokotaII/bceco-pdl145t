import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allowsDemoSeed,
  assertProductionRuntimeGuards,
  getAppEnv,
  isProduction,
  isStagingLike,
} from '../env.ts';
import { escapeCsvCell } from '../../services/export/reportExporter.ts';
import { stripEmbeddedPhotoDataUrls } from '../reportSanitize.ts';
import type { FieldReport } from '../../types/domain.ts';

describe('production runtime guards', () => {
  it('treats NODE_ENV=production with empty APP_ENV as production', () => {
    const prevApp = process.env.APP_ENV;
    const prevNode = process.env.NODE_ENV;
    try {
      delete process.env.APP_ENV;
      process.env.NODE_ENV = 'production';
      assert.equal(getAppEnv(), 'production');
      assert.equal(isProduction(), true);
    } finally {
      if (prevApp === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevApp;
      if (prevNode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNode;
    }
  });

  it('rejects unrecognised APP_ENV values', () => {
    const prev = process.env.APP_ENV;
    try {
      process.env.APP_ENV = 'prod';
      assert.throws(() => getAppEnv(), /Invalid APP_ENV/);
    } finally {
      if (prev === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prev;
    }
  });

  it('scopes staging-like and demo seed correctly', () => {
    const prev = process.env.APP_ENV;
    try {
      process.env.APP_ENV = 'staging';
      assert.equal(isStagingLike(), true);
      assert.equal(allowsDemoSeed(), true);
      process.env.APP_ENV = 'development';
      assert.equal(isStagingLike(), false);
      assert.equal(allowsDemoSeed(), true);
      process.env.APP_ENV = 'production';
      assert.equal(isStagingLike(), false);
      assert.equal(allowsDemoSeed(), false);
    } finally {
      if (prev === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prev;
    }
  });

  it('assertProductionRuntimeGuards fails closed without secrets', () => {
    const prev = {
      APP_ENV: process.env.APP_ENV,
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: process.env.SESSION_SECRET,
      BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN,
      STAGING_SEED_SECRET: process.env.STAGING_SEED_SECRET,
      DEMO_SESSION_SECRET: process.env.DEMO_SESSION_SECRET,
    };
    try {
      process.env.APP_ENV = 'production';
      delete process.env.DATABASE_URL;
      delete process.env.SESSION_SECRET;
      delete process.env.BLOB_READ_WRITE_TOKEN;
      delete process.env.STAGING_SEED_SECRET;
      delete process.env.DEMO_SESSION_SECRET;
      assert.throws(() => assertProductionRuntimeGuards(), /DATABASE_URL/);
      process.env.DATABASE_URL = 'postgresql://example.neon.tech/neondb';
      assert.throws(() => assertProductionRuntimeGuards(), /SESSION_SECRET/);
      process.env.SESSION_SECRET = 'x'.repeat(32);
      assert.throws(() => assertProductionRuntimeGuards(), /BLOB_READ_WRITE_TOKEN/);
      process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_token';
      process.env.STAGING_SEED_SECRET = 'should-not-be-set';
      assert.throws(() => assertProductionRuntimeGuards(), /STAGING_SEED_SECRET/);
      delete process.env.STAGING_SEED_SECRET;
      process.env.DEMO_SESSION_SECRET = 'should-not-be-set';
      assert.throws(() => assertProductionRuntimeGuards(), /DEMO_SESSION_SECRET/);
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe('csv formula injection defence', () => {
  it('prefixes dangerous leading characters', () => {
    assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
    assert.equal(escapeCsvCell('+1+1'), "'+1+1");
    assert.equal(escapeCsvCell('-2.5'), '-2.5');
    assert.equal(escapeCsvCell('-CMD()'), "'-CMD()");
    assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(escapeCsvCell('Normal text'), 'Normal text');
  });
});

describe('report photo payload stripping', () => {
  it('clears dataUrl from reception photos while keeping metadata', () => {
    const report = {
      id: 'RPT-1',
      receptions: {
        photos: [
          {
            id: 'PHO-1',
            fileName: 'a.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 12,
            dataUrl: 'data:image/jpeg;base64,AAAA',
            remoteUrl: '/api/v1/photos/PHO-1/content',
          },
        ],
      },
    } as unknown as FieldReport;
    const stripped = stripEmbeddedPhotoDataUrls(report);
    assert.equal(stripped.receptions.photos[0]!.dataUrl, '');
    assert.equal(stripped.receptions.photos[0]!.remoteUrl, '/api/v1/photos/PHO-1/content');
    assert.equal(stripped.receptions.photos[0]!.fileName, 'a.jpg');
  });
});
