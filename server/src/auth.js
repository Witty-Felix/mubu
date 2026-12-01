/* 数据库相关的会话操作；口令/cookie 的纯函数在 crypto.js */
import { pool } from './db.js';
import { newToken, hashToken, SESSION_DAYS } from './crypto.js';

export async function createSession(userId) {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await pool.query(
    'insert into sessions(token_hash, user_id, expires_at) values ($1,$2,$3)',
    [hashToken(token), userId, expires],
  );
  return token;
}

export async function destroySession(token) {
  if (!token) return;
  await pool.query('delete from sessions where token_hash = $1', [hashToken(token)]);
}

export async function sessionUser(token) {
  if (!token) return null;
  const { rows } = await pool.query(
    `select u.id, u.email from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] || null;
}

export async function purgeExpired() {
  await pool.query('delete from sessions where expires_at <= now()');
}

/* 登录限速：同一 IP 10 分钟内最多 10 次 */
const attempts = new Map();

export function tooManyAttempts(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now > rec.resetAt) return false;
  return rec.count >= 10;
}

export function noteAttempt(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now > rec.resetAt) attempts.set(ip, { count: 1, resetAt: now + 10 * 60000 });
  else rec.count += 1;
  if (attempts.size > 5000) {
    for (const [k, v] of attempts) if (now > v.resetAt) attempts.delete(k);
  }
}
