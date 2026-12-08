export const MIN_PASSWORD_LEN = 12;
export const MAX_PASSWORD_LEN = 128;
export const TEMP_PASSWORD_LEN = 20;

export const MUST_CHANGE_PASSWORD_CODE = 'MUST_CHANGE_PASSWORD';

/**
 * Paths still allowed while mustChangePassword is true (method + path).
 * Everything else authenticated returns 403 with MUST_CHANGE_PASSWORD.
 */
const ALLOWED_WHILE_MUST_CHANGE: ReadonlyArray<{ method: string; path: string }> = [
  { method: 'GET', path: '/api/auth/me' },
  { method: 'GET', path: '/api/demo/auth/me' },
  { method: 'POST', path: '/api/auth/logout' },
  { method: 'POST', path: '/api/demo/auth/logout' },
  { method: 'POST', path: '/api/v1/account/password' },
  { method: 'POST', path: '/api/demo/account/password' },
  { method: 'GET', path: '/api/v1/account/avatar' },
  { method: 'GET', path: '/api/v1/account/profile-image' },
  { method: 'GET', path: '/api/demo/account/avatar' },
  { method: 'GET', path: '/api/demo/account/profile-image' },
];

export function isAllowedWhileMustChangePassword(method: string, path: string): boolean {
  const m = method.toUpperCase();
  const p = path.split('?')[0] || path;
  return ALLOWED_WHILE_MUST_CHANGE.some((rule) => rule.method === m && rule.path === p);
}

export function validatePasswordComplexity(password: string): string | null {
  if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
    return `Le mot de passe doit contenir entre ${MIN_PASSWORD_LEN} et ${MAX_PASSWORD_LEN} caractères.`;
  }
  if (!/[a-z]/.test(password)) return 'Le mot de passe doit contenir une lettre minuscule.';
  if (!/[A-Z]/.test(password)) return 'Le mot de passe doit contenir une lettre majuscule.';
  if (!/[0-9]/.test(password)) return 'Le mot de passe doit contenir un chiffre.';
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Le mot de passe doit contenir un caractère non alphanumérique.';
  }
  return null;
}
