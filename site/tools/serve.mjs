/* 本地预览：静态文件 + 前端路由回落（生产环境由 nginx 的 try_files 做同一件事）
   用法：node site/tools/serve.mjs [端口] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 5173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const send = (res, status, body, type) => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
};

http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.startsWith('/api/')) {
    return send(res, 501, '{"error":"本地没有后端，前端会进入离线模式"}', 'application/json; charset=utf-8');
  }

  const target = path.endsWith('/') ? join(ROOT, path, 'index.html') : join(ROOT, path);
  try {
    const buf = await readFile(target);
    return send(res, 200, buf, MIME[extname(target)] || 'application/octet-stream');
  } catch {
    // 生产 nginx 对 /js/、/css/ 是 try_files $uri =404；本地也照做，别把打错的资源名回落成 HTML
    if (path.startsWith('/js/') || path.startsWith('/css/')) {
      return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    }
    // 其余路径和生产的 try_files 一致：找不到就走前端路由
    try {
      return send(res, 200, await readFile(join(ROOT, 'index.html')), MIME['.html']);
    } catch {
      return send(res, 500, 'index.html 读不到', 'text/plain; charset=utf-8');
    }
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`本地预览：http://127.0.0.1:${PORT}/`);
});
