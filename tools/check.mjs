#!/usr/bin/env node
/* 守卫：静态可查的规则，一条命令跑完。node tools/check.mjs */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, copyFileSync, mkdtempSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');

let failures = 0;
const ok = (msg) => console.log('ok  ', msg);
const bad = (msg, detail) => { failures++; console.log('FAIL', msg, detail ? `\n     ${detail}` : ''); };

const walk = (dir, ext, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules' || name.startsWith('.')) continue;
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
};

/* 1. 每个 JS 文件都要能被解析（复制成 .mjs 让 node --check 按模块解析，不执行） */
{
  const tmp = mkdtempSync(join(tmpdir(), 'mubu-check-'));
  const files = [...walk(join(SITE, 'js'), '.js'), ...walk(join(ROOT, 'server', 'src'), '.js'), ...walk(join(ROOT, 'tools'), '.mjs')];
  let broken = 0;
  files.forEach((f, i) => {
    const copy = join(tmp, `c${i}.mjs`);
    copyFileSync(f, copy);
    try {
      execFileSync('node', ['--check', copy], { stdio: 'pipe' });
    } catch (err) {
      broken++;
      bad(`语法错误 ${relative(ROOT, f)}`, String(err.stderr || err.message).split('\n').slice(0, 3).join(' '));
    }
  });
  if (!broken) ok(`${files.length} 个 JS 文件语法通过`);
}

/* 2. index.html 的资源必须是站点绝对路径：相对路径在 /doc/xx 下会解析错 */
{
  const html = readFileSync(join(SITE, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1])
    .filter(u => !u.startsWith('data:') && !u.startsWith('http'));
  const rel = refs.filter(u => !u.startsWith('/'));
  if (rel.length) bad('index.html 有相对路径资源', rel.join(', '));
  else ok(`index.html 的 ${refs.length} 个资源都是绝对路径`);

  const missing = refs.filter(u => u.startsWith('/')).filter(u => {
    const p = join(SITE, u.replace(/^\//, ''));
    try { return !statSync(p).isFile(); } catch { return true; }
  });
  if (missing.length) bad('index.html 引用了不存在的文件', missing.join(', '));
  else ok('引用的本地文件都存在');
}

/* 3. 断点：抽屉断点必须写进 CSS；手机断点是纯 JS 切壳，只查有没有别处写死 */
{
  const { BP_MOBILE, BP_DRAWER } = await import(pathToFileURL(join(SITE, 'js', 'constants.js')).href);
  const css = readFileSync(join(SITE, 'css', 'app.css'), 'utf8');
  if (!css.includes(`max-width:${BP_DRAWER}px`)) {
    bad('抽屉断点与 CSS 不一致', `constants.js 是 ${BP_DRAWER}px，app.css 里没有 max-width:${BP_DRAWER}px`);
  } else ok(`抽屉断点 ${BP_DRAWER}px 与 CSS 一致`);

  const hard = [];
  for (const f of walk(join(SITE, 'js'), '.js')) {
    if (f.endsWith('constants.js')) continue;
    const src = readFileSync(f, 'utf8');
    if (src.includes(String(BP_MOBILE)) && /\b(max-width|innerWidth|matchMedia)\b/.test(src)) {
      hard.push(relative(SITE, f));
    }
  }
  if (hard.length) bad('手机断点被写死在别处', hard.join(', '));
  else ok(`手机断点 ${BP_MOBILE}px 只在 constants.js 定义`);
}

/* 4. 写接口的自定义头两端必须一致 */
{
  const { WRITE_HEADER } = await import(pathToFileURL(join(SITE, 'js', 'constants.js')).href);
  const server = readFileSync(join(ROOT, 'server', 'src', 'app.js'), 'utf8');
  const m = server.match(/const WRITE_HEADER = '([^']+)'/);
  if (!m) bad('server 里找不到 WRITE_HEADER');
  else if (m[1] !== WRITE_HEADER) bad('写接口头不一致', `site=${WRITE_HEADER} server=${m[1]}`);
  else ok(`写接口头一致（${WRITE_HEADER}）`);
}

/* 5. 色板只允许定义一次（防止两套「字色」导致行为不一致）
   从 constants.js 里把所有十六进制色值读出来，逐个在其它 JS 里查。
   以前只硬查两个色号，mobile-editor 里写死 #FFD84D 完全没被拦住。 */
{
  const palette = readFileSync(join(SITE, 'js', 'constants.js'), 'utf8')
    .match(/#[0-9A-Fa-f]{6}/g) || [];
  const files = walk(join(SITE, 'js'), '.js');
  const offenders = [];
  for (const f of files) {
    if (f.endsWith('constants.js')) continue;
    const src = readFileSync(f, 'utf8');
    for (const hex of palette) {
      if (src.toLowerCase().includes(hex.toLowerCase())) offenders.push(`${relative(SITE, f)}: ${hex}`);
    }
  }
  if (offenders.length) bad('颜色常量散落在 constants.js 之外', offenders.join(', '));
  else ok(`色板只在 constants.js 定义（${palette.length} 个色号未外泄）`);
}

console.log(`\n${failures ? failures + ' 项失败' : '全部通过'}`);
process.exit(failures ? 1 : 0);
