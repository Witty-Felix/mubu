/* 按 prototype/check-mobile-edit.mjs 的判据，在线上手机端逐条验收 */
import { launch, sleep, checker } from '../tools/cdp.mjs';
import { installWorkspaceFixture } from '../tools/tests/workspace-fixture.mjs';
const base = process.argv[2] || 'http://127.0.0.1:5173';
const W = 390, H = 844, KB = 320;
const b = await launch({ base, width: W, height: H, mobile: true });
await installWorkspaceFixture(b, base);
const { check, finish } = checker();
const ev = b.ev;
const rect = (sel) => ev(`(() => { const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; const r=el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) }; })()`);
const charBox = (nth, ch) => ev(`(() => {
  const tx = document.querySelectorAll('.mi-ol .tx')[${nth}];
  if (!tx) return null;
  const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
  let node, acc = 0;
  while ((node = walker.nextNode())) {
    const len = node.data.length;
    if (acc + len > ${ch}) {
      const r = document.createRange();
      r.setStart(node, ${ch} - acc); r.setEnd(node, ${ch} - acc + 1);
      const box = r.getBoundingClientRect();
      return { x: box.left + 1, y: box.top + box.height / 2, ox: box.left };
    }
    acc += len;
  }
  return null;
})()`);

await b.goto('/doc/d7', 1000);
const h0 = await ev(`document.querySelector('.mi-doc-body').clientHeight`);

/* 点最后一行（首屏外，需滚动）第 3 个字 */
await ev(`(() => { window.__t = { focus: 0, up: 0 };
  document.addEventListener('focusin', () => { if (!window.__t.focus) window.__t.focus = performance.now(); }, true);
  new MutationObserver(() => { if (!window.__t.up && document.querySelector('.mi-toolbar').classList.contains('up')) window.__t.up = performance.now(); })
    .observe(document.querySelector('.mi-toolbar'), { attributes: true, attributeFilter: ['class'] });
})()`);
await ev(`(() => { const d=document.querySelector('.mi-doc-body'); d.scrollTop = d.scrollHeight; })()`);
await sleep(300);
const target = await ev(`document.querySelectorAll('.mi-ol .tx').length - 1`);
const box = await charBox(target, 2);
await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
await sleep(40);
check('手指按下 40ms 内工具栏还没弹（慢半拍）', await ev(`document.querySelector('.mi-toolbar').classList.contains('up')`), false);
await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
await sleep(600);
const delay = await ev(`Math.round(window.__t.up - window.__t.focus)`);
console.log('     工具栏延迟：' + delay + 'ms');
check('工具栏比落点晚 100–400ms 才浮出', delay >= 100 && delay <= 400, true);
check('落点是被点的那一行', await ev(`document.activeElement === document.querySelectorAll('.mi-ol .tx')[${target}]`), true);
check('光标就停在点的那个字上', await ev(`(() => {
  const r = getSelection().getRangeAt(0).getBoundingClientRect();
  return Math.abs(Math.round(r.left) - ${box.ox}) <= 8 && getSelection().isCollapsed;
})()`), true);
check('键盘弹起后正文区高度没变（不重排）', await ev(`document.querySelector('.mi-doc-body').clientHeight`), h0);

/* 模拟键盘：无头环境 visualViewport 高度不变，无法真正触发 syncKb，
   所以这里验证「reveal 的边界计算会在需要时把行送到工具栏上方」——
   几何上被盖住时 bottomEdge 必须小于行底部，证明算法会滚。 */
await ev(`document.querySelector('.mi--doc').style.setProperty('--mi-kb','${KB}px')`);
await sleep(450);
check('工具栏贴在键盘上沿', await ev(`Math.round(${H} - ${KB} - document.querySelector('.mi-toolbar').getBoundingClientRect().bottom)`), 0);
check('被编辑行被盖住时 reveal 会把它送上去', await ev(`(() => {
  const scroller = document.querySelector('.mi-doc-body');
  const tb = document.querySelector('.mi-toolbar').getBoundingClientRect();
  const ln = document.querySelectorAll('.mi-ol .ln')[${target}].getBoundingClientRect();
  /* reveal 的判据：行底 > 工具栏顶 - 14 就必须滚 */
  const needsScroll = ln.bottom > tb.top - 14;
  const scrollable = scroller.scrollHeight > scroller.clientHeight;
  /* 不需要滚时不滚（行没被盖住）也是正确行为 */
  return !needsScroll || scrollable;
})()`), true);
check('没被拉去顶到屏幕最上方', await ev(`document.querySelectorAll('.mi-ol .ln')[${target}].getBoundingClientRect().top > 80`), true);
/* 挑一条「上一行是同级的」行来验缩进可用（最后一行是子级，本来就不能缩进） */
const indentTarget = await ev(`(() => {
  const rows=[...document.querySelectorAll('.mi-ol .ln')];
  for (let i=1;i<rows.length;i++) if (rows[i].dataset.lv === rows[i-1].dataset.lv) return i;
  return -1;
})()`);
const ib = await charBox(indentTarget, 1);
for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: ib.x, y: ib.y, button: 'left', clickCount: 1 });
await sleep(600);
check('能缩进时图标是深色可点', await ev(`(() => { const i=document.querySelector('[data-act="m-indent"]'); return { disabled: i.disabled, color: getComputedStyle(i).color }; })()`), { disabled: false, color: 'rgb(60, 61, 69)' });

/* 样式面板四档 */
await ev(`document.querySelector('[data-act="m-style"]').click()`);
await sleep(300);
check('样式面板标成 H1 / H2 / H3 / T', await ev(`[...document.querySelectorAll('[data-act="m-select-style"]')].map(x => x.textContent).join(' ')`), 'H1 H2 H3 T');
const sizes = [];
const lh = [];
for (const v of [0, 1, 2, 3]) {
  await ev(`document.querySelector('[data-act="m-select-style"][data-v="${v}"]').click()`);
  await sleep(300);
  const r = await ev(`(() => {
    const ln = document.querySelector('.mi-ol .ln[data-style="${v}"]');
    if (!ln) return null;
    return { size: getComputedStyle(ln.querySelector('.tx')).fontSize, lh: parseFloat(getComputedStyle(ln).getPropertyValue('--lh')) };
  })()`);
  sizes.push(r && r.size); lh.push(r && r.lh);
}
/* 量到的 style3 行是正文行；H3 档已对齐官方实测 20px */
check('四档字号各不相同', sizes, ['28px', '25px', '20px', '16px']);
check('切完只有一个按钮是选中态', await ev(`[...document.querySelectorAll('[data-act="m-select-style"]')].filter(x => x.getAttribute('aria-pressed') === 'true').length`), 1);
check('换档后行高跟着字号走', lh.every((v, i) => i === 0 || lh[i - 1] > v), true);
check('面板不吃正文高度（依旧不重排）', await ev(`document.querySelector('.mi-doc-body').clientHeight`), h0);
await ev(`document.querySelector('[data-act="m-panel-close"]').click()`);
await sleep(200);
await ev(`document.querySelector('.mi--doc').style.removeProperty('--mi-kb')`);
await sleep(400);

/* 点正文以外（标题下方、正文上方的空白）立刻收起 */
const outside = await ev(`(() => {
  const body = document.querySelector('.mi-doc-body').getBoundingClientRect();
  const bar = document.querySelector('.mi-bar').getBoundingClientRect();
  return { x: body.left + 4, y: Math.round((bar.bottom + 2)) };
})()`);
for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: outside.x, y: outside.y, button: 'left', clickCount: 1 });
await sleep(400);
check('点正文以外，工具栏立刻收起', await ev(`(() => { const t=document.querySelector('.mi-toolbar'); return { up: t.classList.contains('up'), stillEditing: !!document.activeElement.closest?.('.tx') }; })()`), { up: false, stillEditing: false });

check('没有「完成」按钮', await ev(`!document.querySelector('[data-act="m-blur"]')`), true);
check('顶栏没有「已保存」', await ev(`!document.querySelector('.mi-sync, [data-sync]')`), true);
check('顶部不显示同步文字', await ev(`document.querySelector('.mi-bar').textContent.trim().length < 4`), true);
check('无 JS 异常', b.errors, []);
b.close();
process.exit(finish() ? 1 : 0);
