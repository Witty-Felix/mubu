/* 验证「关页太快、推送没发出」时下次启动会补传，不静默丢编辑 */
import { launch, checker } from '../cdp.mjs';

const EMAIL = process.env.PROBE_EMAIL;
const PASS = process.env.PROBE_PASS;
if (!EMAIL || !PASS) { console.error('需要 PROBE_EMAIL / PROBE_PASS'); process.exit(2); }

const base = process.argv[2] || 'https://mubu.324614917.xyz';
const b = await launch({ base });
const { check, finish } = checker();
const stamp = '关页前未推的改动-' + Date.now().toString().slice(-6);

/* 登录 */
await b.goto('/', 1200);
await b.waitFor('#authForm');
await b.ev(`(() => {
  document.querySelector('#authEmail').value = ${JSON.stringify(EMAIL)};
  document.querySelector('#authPass').value = ${JSON.stringify(PASS)};
  document.querySelector('#authForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
})()`);
check('登录成功', await b.waitFor('.sb'), true);

/* 打开第一篇文档，改一行，400ms 内立刻离开（推送在 900ms 后才发） */
await b.ev(`[...document.querySelectorAll('[data-act="open-doc"]')][0].click()`);
await b.waitFor('.doc-title');
const docPath = await b.ev(`location.pathname`);
await b.ev(`(() => {
  const tx = document.querySelectorAll('.ol > .ln .tx')[1];
  tx.focus();
  tx.textContent = ${JSON.stringify(stamp)};
  tx.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await new Promise(r => setTimeout(r, 400));   // 本地缓存已写，推送还没发

check('离开前缓存里有未送出标记', await b.ev(`(() => {
  const d = JSON.parse(localStorage.getItem('mubu.site.v1') || '{}');
  return d.pending === true;
})()`), true);

await b.goto('/', 900);                         // 直接离开，推送来不及发

/* 重新进入：应把本机这份补传，而不是用服务器覆盖 */
await b.goto('/', 1600);
await b.ev(`location.pathname = ${JSON.stringify(docPath)}`);
await new Promise(r => setTimeout(r, 1800));
check('重开后改动还在', await b.ev(`[...document.querySelectorAll('.ol > .ln .tx')].some(t => t.textContent === ${JSON.stringify(stamp)})`), true);
check('补传后标记已清', await b.ev(`(() => {
  const d = JSON.parse(localStorage.getItem('mubu.site.v1') || '{}');
  return d.pending === false;
})()`), true);

/* 换一个干净配置（等价换设备）从服务器读，验证真的落库了 */
const b2 = await launch({ base });
await b2.goto('/', 1200);
await b2.waitFor('#authForm');
await b2.ev(`(() => {
  document.querySelector('#authEmail').value = ${JSON.stringify(EMAIL)};
  document.querySelector('#authPass').value = ${JSON.stringify(PASS)};
  document.querySelector('#authForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
})()`);
await b2.waitFor('.sb');
await b2.goto(docPath, 1600);
check('服务器上也有这条改动', await b2.ev(`[...document.querySelectorAll('.ol > .ln .tx')].some(t => t.textContent === ${JSON.stringify(stamp)})`), true);

check('无未捕获异常', b.errors.length + b2.errors.length, 0);
b.close(); b2.close();
process.exit(finish() ? 1 : 0);
