import { randomBytes } from 'node:crypto';
import {
  MAX_PASSWORD_LEN,
  TEMP_PASSWORD_LEN,
  validatePasswordComplexity,
} from '../domain/passwordPolicy.ts';

/** Alphabet without ambiguous characters (0/O, 1/l/I). */
const TEMP_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+';

/** Cryptographically secure temporary password (≥16, default 20). Never log the result. */
export function generateSecureTemporaryPassword(length = TEMP_PASSWORD_LEN): string {
  const len = Math.max(16, Math.min(length, MAX_PASSWORD_LEN));
  for (let attempt = 0; attempt < 8; attempt++) {
    const bytes = randomBytes(len + 8);
    const chars: string[] = [];
    for (let i = 0; i < len; i++) {
      chars.push(TEMP_ALPHABET[bytes[i]! % TEMP_ALPHABET.length]!);
    }
    const required = ['A', 'a', '2', '!'] as const;
    for (let i = 0; i < required.length; i++) {
      chars[i] = required[i]!;
    }
    for (let i = chars.length - 1; i > 0; i--) {
      const j = bytes[i]! % (i + 1);
      const tmp = chars[i]!;
      chars[i] = chars[j]!;
      chars[j] = tmp;
    }
    const password = chars.join('');
    if (!validatePasswordComplexity(password)) return password;
  }
  throw new Error('Failed to generate a compliant temporary password.');
}
