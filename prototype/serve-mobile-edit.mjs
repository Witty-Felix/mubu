/* 原型预览用的一次性静态服务：node prototype/serve-mobile-edit.mjs [端口]
   绑 0.0.0.0，手机连同一个 Wi-Fi 就能直接开内网地址 */
import http from 'node:http';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), 'mobile-edit');
const PORT = Number(process.argv[2] || process.env.PORT || 5180);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const target = path === '/' || path.endsWith('/') ? join(ROOT, 'index.html') : join(ROOT, path);
  try {
    const buf = await readFile(target);
    res.writeHead(200, { 'content-type': MIME[extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
}).listen(PORT, '0.0.0.0', () => {
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
  console.log(`本机：http://127.0.0.1:${PORT}/`);
  for (const ip of lan) console.log(`手机（同一 Wi-Fi）：http://${ip}:${PORT}/`);
});
