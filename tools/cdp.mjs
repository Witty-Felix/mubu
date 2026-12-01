/* 浏览器测试的共用底座：起 Edge、连 CDP、给几个常用动作
   用法：import { launch } from './cdp.mjs'; const b = await launch(); await b.goto('/doc/d1'); */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export async function launch({ base = 'http://127.0.0.1:5173', width = 1440, height = 900, mobile = false } = {}) {
  const port = 9200 + Math.floor(Math.random() * 600);   // 随机端口，避免残留进程占死
  const profile = mkdtempSync(join(tmpdir(), 'mubu-cdp-'));
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' });

  let page;
  for (let i = 0; i < 40 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = list.find(t => t.type === 'page');
    } catch {}
    if (!page) await sleep(250);
  }
  if (!page) { proc.kill(); throw new Error('CDP 没起来'); }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.method) listeners.forEach(fn => fn(msg));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  if (mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  }

  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS 异常');
    return r.result.value;
  };

  const goto = async (path, wait = 1000) => {
    await send('Page.navigate', { url: base + path });
    await sleep(wait);
  };

  /** 真实手指点按：合成的 click 不会让 contenteditable 获得焦点 */
  const tap = async (selector, nth = 0) => {
    const box = await ev(`(() => {
      const el = document.querySelectorAll(${JSON.stringify(selector)})[${nth}];
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.left + Math.min(b.width / 2, 40), y: b.top + b.height / 2 };
    })()`);
    if (!box) throw new Error(`找不到元素 ${selector}[${nth}]`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
    }
    await sleep(120);
  };

  const waitFor = async (selector, timeout = 6000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await ev(`!!document.querySelector(${JSON.stringify(selector)})`)) return true;
      await sleep(200);
    }
    return false;
  };

  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(file, Buffer.from(r.data, 'base64'));
  };

  const errors = [];
  listeners.push((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description?.split('\n')[0] || '异常');
    }
  });

  const close = () => { try { ws.close(); } catch {} proc.kill(); };

  return { send, ev, goto, tap, waitFor, shot, close, errors, base };
}

/** 断言小工具：失败不中断，最后统一 exit */
export function checker() {
  const fails = [];
  const check = (name, got, want) => {
    const good = JSON.stringify(got) === JSON.stringify(want);
    console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
    if (!good) fails.push(name);
  };
  const finish = () => {
    console.log(`\n${fails.length ? fails.length + ' 项失败' : '全部通过'}`);
    return fails.length;
  };
  return { check, finish, fails };
}
