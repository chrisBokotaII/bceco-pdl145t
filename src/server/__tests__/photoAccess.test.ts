import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  mintAvatarAccessToken,
  mintPhotoAccessToken,
  verifyAvatarAccessToken,
  verifyPhotoAccessToken,
} from '../photoAccess.ts';

describe('signed photo access tokens', () => {
  it('mints and verifies a valid token for the same photo', () => {
    const token = mintPhotoAccessToken('PHO-1', 'USR-A', 60_000);
    const result = verifyPhotoAccessToken(token, 'PHO-1');
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.userId, 'USR-A');
  });

  it('rejects token for a different photo id', () => {
    const token = mintPhotoAccessToken('PHO-1', 'USR-A', 60_000);
    assert.equal(verifyPhotoAccessToken(token, 'PHO-2').ok, false);
  });

  it('rejects expired tokens', () => {
    const token = mintPhotoAccessToken('PHO-1', 'USR-A', -1000);
    assert.equal(verifyPhotoAccessToken(token, 'PHO-1').ok, false);
  });
});

describe('signed avatar access tokens', () => {
  it('mints and verifies a valid token for the same target user', () => {
    const token = mintAvatarAccessToken('USR-TARGET', 'USR-VIEWER', 60_000);
    const result = verifyAvatarAccessToken(token, 'USR-TARGET');
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.viewerUserId, 'USR-VIEWER');
  });

  it('rejects token for a different target user', () => {
    const token = mintAvatarAccessToken('USR-TARGET', 'USR-VIEWER', 60_000);
    assert.equal(verifyAvatarAccessToken(token, 'USR-OTHER').ok, false);
  });

  it('rejects expired tokens', () => {
    const token = mintAvatarAccessToken('USR-TARGET', 'USR-VIEWER', -1000);
    assert.equal(verifyAvatarAccessToken(token, 'USR-TARGET').ok, false);
  });
});
