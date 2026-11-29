import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mintPhotoAccessToken, verifyPhotoAccessToken } from '../photoAccess.ts';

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
