/* 纯函数：口令、cookie、校验。不碰数据库，方便单独测 */
import crypto from 'node:crypto';

export const SESSION_DAYS = 30;
export const COOKIE = 'mubu_session';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { pass: key.toString('hex'), salt };
}

export function verifyPassword(password, salt, expected) {
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const a = Buffer.from(key.toString('hex'), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

export function readCookie(header, name = COOKIE) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function sessionCookie(token, secure) {
  const base = `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
  return secure ? base + '; Secure' : base;
}

export function clearCookie(secure) {
  const base = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  return secure ? base + '; Secure' : base;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 160 ? email : null;
}

export function checkPassword(raw) {
  const password = String(raw || '');
  if (password.length < 8) return '密码至少 8 位';
  if (password.length > 200) return '密码太长';
  return null;
}
