import { HttpError } from './http/errors.js';

// Small input checks shared by the services. Each one returns the cleaned value or throws 400.
export function requireText(value, field, max = 100) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${field} is required`);
  const text = value.trim();
  if (text.length > max) throw new HttpError(400, `${field} is too long`);
  // PostgreSQL cannot store a NUL byte, and no name or e-mail needs other control characters.
  if (/\p{Cc}/u.test(text)) throw new HttpError(400, `${field} has characters that are not allowed`);
  return text;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID.test(value);

export function normalizeEmail(value) {
  const email = requireText(value, 'email', 254).toLowerCase();
  // No spaces or control characters (a NUL byte would be stored as something else).
  if (!/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(email)) throw new HttpError(400, 'email is not valid');
  return email;
}

export const PASSWORD_MIN = 12; // SRS 2.10: at least 12 characters
export const PASSWORD_MAX = 128;

export function requirePassword(value) {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) {
    throw new HttpError(400, `password must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
  }
  return value;
}
