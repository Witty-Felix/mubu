#!/usr/bin/env node
/* 发布前浏览器门禁：自动起站点/原型服务，跑 route/mobile/accept/pixel，退出时清理。 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_PORT = 5173;
const PROTO_PORT = 5180;
const SITE_URL = `http://127.0.0.1:${SITE_PORT}/`;
const PROTO_URL = `http://127.0.0.1:${PROTO_PORT}/`;
const children = new Set();
let failed = false;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function ready(url) {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error(`服务未就绪：${url}`);
}

function start(args) {
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}

function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
}

try {
  start(['site/tools/serve.mjs', String(SITE_PORT)]);
  start(['prototype/serve-mobile-edit.mjs', String(PROTO_PORT)]);
  await Promise.all([ready(SITE_URL), ready(PROTO_URL)]);

  const tests = [
    ['tools/tests/route.mjs'],
    ['tools/tests/mobile-edit.mjs'],
    ['prototype/accept.mjs'],
    ['prototype/diff-mobile-edit.mjs'],
  ];
  for (const args of tests) {
    const child = start(args);
    const [code] = await once(child, 'exit');
    if (code !== 0) {
      failed = true;
      break;
    }
  }
} catch (error) {
  console.error(error.message);
  failed = true;
} finally {
  for (const child of children) stop(child);
}

if (failed) process.exitCode = 1;
else console.log('发布前浏览器回归全部通过');
