import http from 'node:http';
import { pool, migrate, waitForDb } from './db.js';
import { createSession, destroySession, sessionUser, purgeExpired, tooManyAttempts, noteAttempt } from './auth.js';
import {
  hashPassword, verifyPassword, readCookie, sessionCookie, clearCookie,
  normalizeEmail, checkPassword,
} from './crypto.js';

const PORT = Number(process.env.PORT || 8787);
const ALLOW_SIGNUP = process.env.ALLOW_SIGNUP === '1';
const MAX_BODY = 2 * 1024 * 1024;
/* 与 site/js/constants.js 的 WRITE_HEADER 必须一致 */
const WRITE_HEADER = 'mubu';

const json = (res, status, body, headers = {}) => {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(data);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const isHttps = (req) => (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  || req.socket.remoteAddress || 'unknown';

/* 写操作要求自定义头 + JSON，挡掉跨站表单提交 */
function writeGuard(req) {
  if (String(req.headers['x-requested-with'] || '') !== WRITE_HEADER) return '缺少请求头';
  if (!String(req.headers['content-type'] || '').includes('application/json')) return '需要 JSON';
  return null;
}

/** 写接口统一入口：先过跨站守卫，再读 JSON 体 */
async function readWriteBody(req) {
  const bad = writeGuard(req);
  if (bad) throw Object.assign(new Error(bad), { status: 400 });
  return readBody(req);
}

async function currentUser(req) {
  return sessionUser(readCookie(req.headers.cookie));
}

/* ---------- 路由 ---------- */
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method;

  if (path === '/api/health') return json(res, 200, { ok: true });

  if (path === '/api/me' && method === 'GET') {
    const user = await currentUser(req);
    return json(res, 200, { user });
  }

  if (path === '/api/register' && method === 'POST') {
    const body = await readWriteBody(req);
    const email = normalizeEmail(body.email);
    if (!email) return json(res, 400, { error: '邮箱格式不对' });
    const pwdErr = checkPassword(body.password);
    if (pwdErr) return json(res, 400, { error: pwdErr });

    const { rows: counted } = await pool.query('select count(*)::int as n from users');
    if (counted[0].n > 0 && !ALLOW_SIGNUP) {
      return json(res, 403, { error: '注册已关闭，请联系管理员开通' });
    }
    const { rows: dup } = await pool.query('select 1 from users where email = $1', [email]);
    if (dup.length) return json(res, 409, { error: '这个邮箱已经注册过' });

    const { pass, salt } = hashPassword(body.password);
    const { rows } = await pool.query(
      'insert into users(email, pass, salt) values ($1,$2,$3) returning id, email',
      [email, pass, salt],
    );
    const token = await createSession(rows[0].id);
    return json(res, 200, { user: rows[0] }, { 'set-cookie': sessionCookie(token, isHttps(req)) });
  }

  if (path === '/api/login' && method === 'POST') {
    const ip = clientIp(req);
    if (tooManyAttempts(ip)) return json(res, 429, { error: '尝试太频繁，过十分钟再来' });
    const body = await readWriteBody(req);
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    if (!email || !password) return json(res, 400, { error: '邮箱或密码为空' });

    const { rows } = await pool.query('select id, email, pass, salt from users where email = $1', [email]);
    const user = rows[0];
    if (!user || !verifyPassword(password, user.salt, user.pass)) {
      noteAttempt(ip);
      return json(res, 401, { error: '邮箱或密码不对' });
    }
    await purgeExpired();
    const token = await createSession(user.id);
    return json(res, 200, { user: { id: user.id, email: user.email } }, { 'set-cookie': sessionCookie(token, isHttps(req)) });
  }

  if (path === '/api/logout' && method === 'POST') {
    await readWriteBody(req);
    await destroySession(readCookie(req.headers.cookie));
    return json(res, 200, { ok: true }, { 'set-cookie': clearCookie(isHttps(req)) });
  }

  if (path === '/api/state' && method === 'GET') {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { error: '未登录' });
    const { rows } = await pool.query(
      'select doc, rev, updated_at from workspaces where user_id = $1', [user.id],
    );
    if (!rows.length) return json(res, 200, { rev: 0, doc: null });
    return json(res, 200, { rev: rows[0].rev, doc: rows[0].doc, updatedAt: rows[0].updated_at });
  }

  if (path === '/api/state' && method === 'PUT') {
    const body = await readWriteBody(req);
    const user = await currentUser(req);
    if (!user) return json(res, 401, { error: '未登录' });
    const doc = body.doc;
    const rev = Number(body.rev || 0);
    if (!doc || typeof doc !== 'object' || !doc.nodes || typeof doc.nodes !== 'object') {
      return json(res, 400, { error: '文档结构不对' });
    }

    if (rev === 0) {
      const { rows } = await pool.query(
        `insert into workspaces(user_id, doc, rev) values ($1,$2,1)
         on conflict (user_id) do nothing
         returning rev, updated_at`,
        [user.id, doc],
      );
      if (rows.length) return json(res, 200, { rev: rows[0].rev, updatedAt: rows[0].updated_at });
    } else {
      const { rows } = await pool.query(
        `update workspaces set doc = $2, rev = rev + 1, updated_at = now()
          where user_id = $1 and rev = $3
          returning rev, updated_at`,
        [user.id, doc, rev],
      );
      if (rows.length) return json(res, 200, { rev: rows[0].rev, updatedAt: rows[0].updated_at });
    }

    const { rows: cur } = await pool.query('select rev from workspaces where user_id = $1', [user.id]);
    return json(res, 409, { error: '版本冲突', rev: cur.length ? cur[0].rev : 0 });
  }

  return json(res, 404, { error: '没有这个接口' });
}

const server = http.createServer((req, res) => {
  const started = Date.now();
  handle(req, res)
    .catch((err) => {
      const status = err.status || 500;
      if (status >= 500) console.error('[api]', req.method, req.url, err);
      if (!res.headersSent) json(res, status, { error: status >= 500 ? '服务端出错' : err.message });
      else res.end();
    })
    .finally(() => {
      console.log(`${req.method} ${req.url} ${res.statusCode} ${Date.now() - started}ms`);
    });
});

const boot = async () => {
  await waitForDb();
  await migrate();
  server.listen(PORT, '0.0.0.0', () => console.log(`[api] listening on ${PORT}`));
};

boot().catch((err) => {
  console.error('[api] 启动失败', err);
  process.exit(1);
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => pool.end().then(() => process.exit(0)));
  });
}
