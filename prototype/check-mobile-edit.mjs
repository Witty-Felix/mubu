/* 原型自检：用 Edge 无头 + CDP，按 390×844 手机视口跑一遍六条要求
   用法：node prototype/check-mobile-edit.mjs [http://127.0.0.1:5180] */
import { launch, sleep, checker } from '../tools/cdp.mjs';

const base = process.argv[2] || 'http://127.0.0.1:5180';
const W = 390, H = 844, KB = 320;
const b = await launch({ base, width: W, height: H, mobile: true });
const { check, finish } = checker();
const ev = b.ev;

const tapAt = async (x, y) => {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(20);
  }
};

/** 精确点到第 nth 行的第 ch 个字符上 */
const charBox = (nth, ch) => ev(`(() => {
  const tx = document.querySelectorAll('#ol .tx')[${nth}];
  if (!tx) return null;
  const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
  let node, acc = 0;
  while ((node = walker.nextNode())) {
    const len = node.data.length;
    if (acc + len > ${ch}) {
      const r = document.createRange();
      r.setStart(node, ${ch} - acc);
      r.setEnd(node, ${ch} - acc + 1);
      const box = r.getBoundingClientRect();
      return { x: box.left + 1, y: box.top + box.height / 2, ox: box.left };
    }
    acc += len;
  }
  return null;
})()`);

const selectIn = (nth, from, to) => ev(`(() => {
  const tx = document.querySelectorAll('#ol .tx')[${nth}];
  tx.focus();
  const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
  const nodes = []; let n;
  while ((n = walker.nextNode())) nodes.push(n);
  const at = (offset) => {
    let rest = offset;
    for (const node of nodes) { if (rest <= node.length) return [node, rest]; rest -= node.length; }
    const last = nodes[nodes.length - 1];
    return [last, last.length];
  };
  const r = document.createRange();
  r.setStart(...at(${from})); r.setEnd(...at(${to}));
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  return s.toString();
})()`);

const rect = (sel) => ev(`(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) };
})()`);

/* ══════════ A. 新交互 ══════════ */
await b.goto(`/?v=new&kb=${KB}&debug=1`, 900);

check('默认没有「编辑」按钮', await ev(`(() => {
  const b = document.querySelector('#editBtn');
  return getComputedStyle(b).display === 'none';
})()`), true);

check('所有行天生可改（无需按钮）', await ev(`[...document.querySelectorAll('#ol .tx')].every(el => el.isContentEditable)`), true);

check('初始工具栏不在屏内', await ev(`(() => {
  const t = document.querySelector('#toolbar');
  return { up: t.classList.contains('up'), bottom: Math.round(t.getBoundingClientRect().top) };
})()`), { up: false, bottom: H });

/* 排版：对标原版量出来的字号 */
check('标题 28px 且不是粗体', await ev(`(() => {
  const s = getComputedStyle(document.querySelector('#title'));
  return { size: s.fontSize, weight: s.fontWeight };
})()`), { size: '28px', weight: '400' });

check('H3：23px / 中等字重（不要压成粗黑）', await ev(`(() => {
  const s = getComputedStyle(document.querySelector('#ol .ln[data-style="2"] .tx'));
  return { size: s.fontSize, weight: s.fontWeight };
})()`), { size: '23px', weight: '500' });

check('正文 18px / 常规', await ev(`(() => {
  const s = getComputedStyle(document.querySelector('#ol .ln[data-lv="1"] .tx'));
  return { size: s.fontSize, weight: s.fontWeight };
})()`), { size: '18px', weight: '400' });

check('层级竖线画出来了', await ev(`(() => {
  const lines = [...document.querySelectorAll('#ol .gd i')];
  const half = lines.filter(el => el.hasAttribute('data-last')).length;
  return { total: lines.length, half: half, w: lines.length ? getComputedStyle(lines[0]).width : '0' };
})()`), { total: 20, half: 6, w: '1px' });

check('竖线两端留白一样（上端多少、下端就多少）', await ev(`(() => {
  const rows = [...document.querySelectorAll('#ol .ln')];
  const dotY = (ln) => { const r = ln.querySelector('.dot').getBoundingClientRect(); return r.top + r.height / 2; };
  const gaps = [];
  rows.forEach((ln, i) => {
    const next = rows[i + 1];
    [...ln.querySelectorAll('.gd i')].forEach((el, k) => {
      if (!el.hasAttribute('data-last') || !next || +next.dataset.lv !== k) return;
      let parent = null;
      for (let j = i; j >= 0; j--) if (+rows[j].dataset.lv === k) { parent = rows[j]; break; }
      if (!parent) return;
      const top = parent.getBoundingClientRect().bottom - dotY(parent);
      const bottom = dotY(next) - el.getBoundingClientRect().bottom;
      gaps.push(bottom - top);
    });
  });
  return gaps.length >= 3 && gaps.every((g) => Math.abs(g) <= 1);
})()`), true);

check('待办行 = 圆点 + 方框', await ev(`(() => {
  const ln = document.querySelector('#ol .ln.todo');
  return {
    dot: !!ln.querySelector('.bul .dot'),
    box: !!ln.querySelector('.chk'),
    radius: getComputedStyle(ln.querySelector('.chk'), '::before').borderRadius,
  };
})()`), { dot: true, box: true, radius: '3.5px' });

check('完成的行：整体变浅 + 一条横向删除线', await ev(`(() => {
  const tx = document.querySelector('#ol .ln.done .tx');
  const s = getComputedStyle(tx);
  const box = getComputedStyle(document.querySelector('#ol .ln.done .chk'), '::before');
  return { deco: s.textDecorationLine, color: s.color, border: box.boxShadow };
})()`), { deco: 'line-through', color: 'rgb(180, 181, 189)', border: 'rgb(211, 212, 220) 0px 0px 0px 1.5px inset' });

check('工具栏只有一行', await ev(`Math.round(document.querySelector('#toolbar').getBoundingClientRect().height)`), 46);
check('工具栏多出来的往右翻', await ev(`(() => {
  const r = document.querySelector('#toolScroll');
  return r.scrollWidth > r.clientWidth;
})()`), true);

check('缩进那一对钉在右边，翻工具栏也不会跟着走', await ev(`(() => {
  const pinned = document.querySelector('.pinned');
  const scroll = document.querySelector('#toolScroll');
  const before = Math.round(pinned.getBoundingClientRect().right);
  scroll.scrollLeft = 240;
  const after = Math.round(pinned.getBoundingClientRect().right);
  scroll.scrollLeft = 0;
  return before === after && before >= ${W} - 12;
})()`), true);
check('没有「完成」按钮', await ev(`!document.querySelector('[data-act="done"]')`), true);
check('顶栏没有「已保存」', await ev(`!document.querySelector('#sync')`), true);

/* 折叠箭头能真的收起分支 */
const beforeFold = await ev(`document.querySelectorAll('#ol .ln').length`);
await b.tap('.caret');
await sleep(220);
check('点右侧箭头能收起子主题', await ev(`document.querySelectorAll('#ol .ln').length < ${beforeFold}`), true);
check('折叠后圆点外围有浅灰底盘', await ev(`(() => {
  const rg = document.querySelector('#ol .ln.folded .rg');
  if (!rg) return null;
  const s = getComputedStyle(rg);
  return { op: s.opacity, bg: s.backgroundColor, size: Math.round(rg.getBoundingClientRect().width) };
})()`), { op: '1', bg: 'rgb(236, 237, 242)', size: 20 });
await b.tap('.caret');
await sleep(220);
check('再点一次展开回来', await ev(`document.querySelectorAll('#ol .ln').length`), beforeFold);

const h0 = await ev(`document.querySelector('#doc').clientHeight`);

/* 1. 点字直接编辑：点最后一行（在首屏之外，必须靠滚动才看得见）第 3 个字 */
await ev(`(() => { window.__t = { focus: 0, up: 0 }; document.addEventListener('focusin', () => { if (!window.__t.focus) window.__t.focus = performance.now(); }, true); new MutationObserver(() => { if (!window.__t.up && document.querySelector('#toolbar').classList.contains('up')) window.__t.up = performance.now(); }).observe(document.querySelector('#toolbar'), { attributes: true, attributeFilter: ['class'] }); })()`);
/* 先把正文滚到底，跟真机上「翻到下面再点」一致 */
await ev(`(() => { const d = document.querySelector('#doc'); d.scrollTop = d.scrollHeight; })()`);
await sleep(250);
const target = await ev(`document.querySelectorAll('#ol .tx').length - 1`);
const box = await charBox(target, 2);
check('能取到字符坐标', !!box, true);
await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
await sleep(40);
check('手指按下 40ms 内工具栏还没弹（慢半拍）', await ev(`document.querySelector('#toolbar').classList.contains('up')`), false);
await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
await sleep(560);
const delay = await ev(`Math.round(window.__t.up - window.__t.focus)`);
console.log('     工具栏相对落点的延迟：' + delay + 'ms');
check('工具栏比落点晚 100–400ms 才浮出', delay >= 100 && delay <= 400, true);

check('落点是被点的那一行', await ev(`document.activeElement === document.querySelectorAll('#ol .tx')[${target}]`), true);
check('光标就停在点的那个字上', await ev(`(() => {
  const r = getSelection().getRangeAt(0).getBoundingClientRect();
  return Math.abs(Math.round(r.left) - ${box.ox}) <= 8 && getSelection().isCollapsed;
})()`), true);

check('被编辑的行没有底纹', await ev(`(() => {
  const ln = document.querySelectorAll('#ol .ln')[${target}];
  return { cls: ln.className, bg: getComputedStyle(ln).backgroundColor };
})()`), { cls: 'ln', bg: 'rgba(0, 0, 0, 0)' });

check('编辑中的行没有方框', await ev(`(() => {
  const s = getComputedStyle(document.querySelectorAll('#ol .tx')[${target}]);
  return { outline: s.outlineStyle, shadow: s.boxShadow, border: s.borderStyle };
})()`), { outline: 'none', shadow: 'none', border: 'none' });

/* 5/6. 键盘：不重排、工具栏贴键盘上沿、正文只滚一点点 */
check('键盘弹起后正文区高度没变（不重排）', await ev(`document.querySelector('#doc').clientHeight`), h0);

check('工具栏贴在键盘上沿', await ev(`(() => {
  const t = document.querySelector('#toolbar').getBoundingClientRect();
  return Math.round(${H} - ${KB} - t.bottom);
})()`), 0);

check('被编辑的行停在工具栏上方一点点', await ev(`(() => {
  const ln = document.querySelectorAll('#ol .ln')[${target}].getBoundingClientRect();
  const tb = document.querySelector('#toolbar').getBoundingClientRect();
  const gap = Math.round(tb.top - ln.bottom);
  return gap >= 6 && gap <= 26;
})()`), true);

check('没被拉去顶到屏幕最上方', await ev(`(() => {
  const r = document.querySelectorAll('#ol .ln')[${target}].getBoundingClientRect();
  return r.top > 80;
})()`), true);

check('能缩进时图标是深色可点', await ev(`(() => {
  const i = document.querySelector('[data-act="indent"]');
  return { disabled: i.disabled, color: getComputedStyle(i).color };
})()`), { disabled: false, color: 'rgb(60, 61, 69)' });

/* 文字样式：T / H1 / H2 / H3 四档要真的换字号，按钮状态要跟着走 */
await b.tap('[data-act="panel"][data-p="style"]');
await sleep(300);
check('样式面板标成 T / H1 / H2 / H3', await ev(`[...document.querySelectorAll('[data-act="style"]')].map(x => x.textContent).join(' ')`), 'H1 H2 H3 T');
const styleSizes = [];
const styleLh = [];
for (const v of [0, 1, 2, 3]) {
  await b.tap(`[data-act="style"][data-v="${v}"]`);
  await sleep(220);
  const box = await ev(`(() => {
    const ln = document.querySelector('#ol .ln[data-style="${v}"]');
    if (!ln) return null;
    return { size: getComputedStyle(ln.querySelector('.tx')).fontSize, lh: parseFloat(getComputedStyle(ln).getPropertyValue('--lh')) };
  })()`);
  styleSizes.push(box && box.size);
  styleLh.push(box && box.lh);
}
check('四档字号各不相同', styleSizes, ['28px', '25px', '23px', '18px']);
check('切完只有一个按钮是选中态', await ev(`[...document.querySelectorAll('[data-act="style"]')].filter(x => x.getAttribute('aria-pressed') === 'true').length`), 1);
check('换档后行高跟着字号走', styleLh.every((v, i) => i === 0 || styleLh[i - 1] > v), true);


/* 3. 高亮只盖字，不盖行（改用一条本来没有颜色的行） */
const row = 4;
await selectIn(row, 0, 4);
await sleep(80);
await b.tap('[data-act="panel"][data-p="mark"]');
await sleep(200);
check('高亮面板打开', await ev(`!document.querySelector('#panel').hidden`), true);
await b.tap('[data-act="pick"][data-k="mark"][data-v="#FFD9D9"]');
await sleep(250);

const markGeom = await ev(`(() => {
  const tx = document.querySelectorAll('#ol .tx')[${row}];
  const ln = document.querySelectorAll('#ol .ln')[${row}];
  const spans = [...tx.querySelectorAll('span')].filter(s => s.style.backgroundColor);
  if (!spans.length) return { count: 0 };
  const s = spans[0].getBoundingClientRect();
  const t = tx.getBoundingClientRect();
  return { count: spans.length, spanW: Math.round(s.width), txW: Math.round(t.width), bg: getComputedStyle(ln).backgroundColor };
})()`);
check('高亮落在 inline span 上（不是整行）', markGeom.count > 0 && markGeom.spanW < markGeom.txW * 0.6, true);
check('行本身仍然没有底色', markGeom.bg, 'rgba(0, 0, 0, 0)');

/* 4. 字体颜色 */
await selectIn(row, 0, 4);
await sleep(80);
await b.tap('[data-act="panel"][data-p="color"]');
await sleep(200);
await b.tap('[data-act="pick"][data-k="color"][data-v="#3B6BE8"]');
await sleep(250);
check('选中的字变了颜色', await ev(`(() => {
  const tx = document.querySelectorAll('#ol .tx')[${row}];
  const spans = [...tx.querySelectorAll('span')].filter(s => s.style.color);
  return spans.length ? getComputedStyle(spans[0]).color : 'none';
})()`), 'rgb(59, 107, 232)');
check('改完颜色选区还在（能接着换色）', await ev(`(() => {
  const s = getSelection();
  return { collapsed: s.isCollapsed, len: s.toString().length };
})()`), { collapsed: false, len: 4 });
check('工具栏颜色条跟着变色', await ev(`getComputedStyle(document.querySelector('.row-fmt .co'), '::after').backgroundColor`), 'rgb(59, 107, 232)');
check('选完颜色面板还开着（能连着试第二个色）', await ev(`!document.querySelector('#panel').hidden`), true);
check('面板不吃正文高度（依旧不重排）', await ev(`document.querySelector('#doc').clientHeight`), h0);

/* 只改选中的四个字：这一行其余的字不能被染色 */
check('选区之外的文字没被染色', await ev(`(() => {
  const tx = document.querySelectorAll('#ol .tx')[${row}];
  return [...tx.querySelectorAll('span')].filter(s => s.style.color).map(s => s.textContent).join('');
})()`), '每天二十');

/* 安卓用返回键收键盘：不失焦，工具栏也必须跟着走。
   地址栏/导航栏收起会留下几十像素残差（真机实测 46px），这一档也得算「没键盘」 */
await ev(`(() => { window.__kb = 96; window.dispatchEvent(new Event('resize')); })()`);
await sleep(320);
check('键盘收起后工具栏跟着收起（96px 残差也算没键盘）', await ev(`(() => {
  const t = document.querySelector('#toolbar');
  const r = t.getBoundingClientRect();
  return { up: t.classList.contains('up'), top: Math.round(r.top) >= ${H} - 2, blurred: document.activeElement === document.body };
})()`), { up: false, top: true, blurred: true });

/* 收起之后再点一行，要能重新进编辑态 */
const again = await charBox(row, 2);
await tapAt(again.x, again.y);
await sleep(600);
check('再点一行，工具栏还能回来', await ev(`document.querySelector('#toolbar').classList.contains('up')`), true);

/* 点正文以外：立刻结束编辑，工具栏不许留在底部 */
await tapAt(20, 20);
await sleep(320);
check('点正文以外，工具栏立刻收起', await ev(`(() => {
  const t = document.querySelector('#toolbar');
  return { up: t.classList.contains('up'), stillEditing: !!document.activeElement.closest('.tx') };
})()`), { up: false, stillEditing: false });

await b.shot('prototype/shots/new-editing.png');

/* 没有 JS 异常 */
check('无 JS 异常', b.errors, []);

/* ══════════ B. 现方案对照 ══════════ */
await b.goto(`/?v=old&kb=${KB}&debug=1`, 900);
check('现方案有「编辑」按钮', await ev(`getComputedStyle(document.querySelector('#editBtn')).display !== 'none'`), true);
check('现方案正文不可直接改', await ev(`[...document.querySelectorAll('#ol .tx')].every(el => !el.isContentEditable)`), true);
const oldH0 = await ev(`document.querySelector('#app').getBoundingClientRect().height`);

await b.tap('#editBtn');
await sleep(600);
check('进编辑后正文可改', await ev(`[...document.querySelectorAll('#ol .tx')].every(el => el.isContentEditable)`), true);
check('现方案：被编辑的行有整行底纹', await ev(`(() => {
  const ln = document.querySelector('.ln.on');
  return ln ? getComputedStyle(ln).backgroundColor !== 'rgba(0, 0, 0, 0)' : false;
})()`), true);
check('现方案：壳被键盘顶短', await ev(`(() => {
  return Math.round(${oldH0} - document.querySelector('#app').getBoundingClientRect().height);
})()`), KB);

await b.shot('prototype/shots/old-editing.png');
await b.close();
process.exit(finish() ? 1 : 0);
