import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isAllowedWhileMustChangePassword,
  validatePasswordComplexity,
} from '../passwordPolicy.ts';
import { generateSecureTemporaryPassword } from '../../server/generateTempPassword.ts';

describe('passwordPolicy', () => {
  it('accepts strong passwords and rejects weak ones', () => {
    assert.equal(validatePasswordComplexity('Short1!'), 'Le mot de passe doit contenir entre 12 et 128 caractères.');
    assert.equal(validatePasswordComplexity('alllowercase1!'), 'Le mot de passe doit contenir une lettre majuscule.');
    assert.equal(validatePasswordComplexity('ALLUPPERCASE1!'), 'Le mot de passe doit contenir une lettre minuscule.');
    assert.equal(validatePasswordComplexity('NoDigitsHere!'), 'Le mot de passe doit contenir un chiffre.');
    assert.equal(validatePasswordComplexity('NoSpecialChar1'), 'Le mot de passe doit contenir un caractère non alphanumérique.');
    assert.equal(validatePasswordComplexity('GoodPassw0rd!'), null);
  });

  it('generates unique cryptographic temporary passwords that pass complexity', () => {
    const a = generateSecureTemporaryPassword(20);
    const b = generateSecureTemporaryPassword(20);
    assert.notEqual(a, b);
    assert.equal(a.length >= 16, true);
    assert.equal(validatePasswordComplexity(a), null);
    assert.equal(validatePasswordComplexity(b), null);
  });

  it('allowlists only me / logout / password while must-change is active', () => {
    assert.equal(isAllowedWhileMustChangePassword('GET', '/api/auth/me'), true);
    assert.equal(isAllowedWhileMustChangePassword('POST', '/api/v1/account/password'), true);
    assert.equal(isAllowedWhileMustChangePassword('POST', '/api/auth/logout'), true);
    assert.equal(isAllowedWhileMustChangePassword('GET', '/api/v1/bootstrap'), false);
    assert.equal(isAllowedWhileMustChangePassword('GET', '/api/v1/projects'), false);
    assert.equal(isAllowedWhileMustChangePassword('POST', '/api/v1/agents'), false);
  });
});
