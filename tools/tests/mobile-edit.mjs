/* 手机编辑主流程回归：点字即改、拆分、撤销、选区排版、输入法、待办、查找、粘贴、重排、折叠、冲突提示
   用法：node tools/tests/mobile-edit.mjs [http://127.0.0.1:5173] */
import { launch, sleep, checker } from '../cdp.mjs';
import { installWorkspaceFixture } from './workspace-fixture.mjs';

const base = process.argv[2] || 'http://127.0.0.1:5173';
const b = await launch({ base, width: 390, height: 844, mobile: true });
await installWorkspaceFixture(b, base);
const { check, finish } = checker();

const ev = b.ev;
const tap = b.tap;
const rows = () => ev(`[...document.querySelectorAll('.mi-ol .ln')].map(ln => ({
  id: ln.dataset.nid, lv: +ln.dataset.lv, text: ln.querySelector('.tx').innerText,
  todo: ln.classList.contains('todo'), folded: ln.classList.contains('folded'),
  html: ln.querySelector('.tx').innerHTML,
}))`);
const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const select = (index, from, to) => ev(`(() => {
  const tx = document.querySelectorAll('.mi-ol .tx')[${index}];
  tx.focus();
  const walk = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
  const nodes = []; let node;
  while ((node = walk.nextNode())) nodes.push(node);
  const at = (offset) => {
    let rest = offset;
    for (const n of nodes) { if (rest <= n.length) return [n, rest]; rest -= n.length; }
    return [nodes.at(-1), nodes.at(-1).length];
  };
  const r = document.createRange();
  r.setStart(...at(${from})); r.setEnd(...at(${to}));
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  return s.toString();
})()`);
/** 点某一行的第 ch 个字符，模拟真实落点 */
const tapChar = async (index, ch, waitMs = 600) => {
  const box = await ev(`(() => {
    const tx = document.querySelectorAll('.mi-ol .tx')[${index}];
    if (!tx) return null;
    const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
    let node, acc = 0;
    while ((node = walker.nextNode())) {
      const len = node.data.length;
      if (acc + len > ${ch}) {
        const r = document.createRange();
        r.setStart(node, ${ch} - acc);
        r.setEnd(node, ${ch} - acc + 1);
        const b = r.getBoundingClientRect();
        return { x: b.left + 1, y: b.top + b.height / 2 };
      }
      acc += len;
    }
    return null;
  })()`);
  if (!box) throw new Error('取不到字符坐标');
  for (const type of ['mousePressed', 'mouseReleased']) {
    await b.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await sleep(30);
  }
  await sleep(waitMs);
};

await b.goto('/doc/d7');
await sleep(300);

// 不只检查最终隐藏：记录等待期间是否曾经浮出过。
await ev(`window.__toolbarObserver = new MutationObserver(() => {
  window.__toolbarShown ||= document.querySelector('.mi-toolbar').classList.contains('up');
})`);
for (const exit of ['blur', 'outside']) {
  await ev(`(() => {
    window.__toolbarShown = false;
    window.__toolbarObserver.observe(document.querySelector('.mi-toolbar'), { attributes: true, attributeFilter: ['class'] });
  })()`);
  await tapChar(0, 2, 0);
  check('回归先真实聚焦正文', await ev(`document.activeElement.matches('.mi-ol .tx')`), true);
  if (exit === 'blur') await ev(`document.activeElement.blur()`);
  else {
    const outside = await ev(`(() => { const b = document.querySelector('.mi-bar').getBoundingClientRect(); return { x: b.left + 6, y: b.top + b.height / 2 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...outside, button: 'left', clickCount: 1 });
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...outside, button: 'left', clickCount: 1 });
  }
  await sleep(600);
  check(`等待期间${exit === 'blur' ? '失焦' : '点空白'}工具栏未闪现`, await ev(`window.__toolbarShown`), false);
  check(`等待期间${exit === 'blur' ? '失焦' : '点空白'}工具栏最终隐藏`, await ev(`document.querySelector('.mi-toolbar')?.classList.contains('up')`), false);
  await ev(`window.__toolbarObserver.disconnect(); document.activeElement.blur()`);
  await sleep(300);
}

/* 1. 默认就是编辑态：点字即改，没有「编辑」按钮，工具栏默认在屏外 */
check('默认没有阅读态外壳', await ev(`document.querySelector('.mi--reading') === null`), true);
check('默认没有「编辑」按钮', await ev(`!!document.querySelector('[data-act="m-edit"]')`), false);
check('标题天生可改', await ev(`document.querySelector('.mi-title').getAttribute('contenteditable')`), 'true');
check('正文天生可改', await ev(`[...document.querySelectorAll('.mi-ol .tx')].every(el => el.isContentEditable)`), true);
check('初始工具栏在屏外', await ev(`(() => {
  const bar = document.querySelector('.mi-toolbar');
  return { up: bar.classList.contains('up'), hidden: Math.round(bar.getBoundingClientRect().top) >= innerHeight - 1 };
})()`), { up: false, hidden: true });
check('工具栏只有一行', await ev(`Math.round(document.querySelector('.mi-toolbar .mi-row').getBoundingClientRect().height)`), 46);
check('工具栏多了往右翻', await ev(`(() => {
  const r = document.querySelector('.mi-tools');
  return r.scrollWidth > r.clientWidth;
})()`), true);
check('缩进那一对钉在右边', await ev(`(() => {
  const pinned = document.querySelector('.mi-pinned');
  const scroll = document.querySelector('.mi-tools');
  const before = Math.round(pinned.getBoundingClientRect().right);
  scroll.scrollLeft = 240;
  const after = Math.round(pinned.getBoundingClientRect().right);
  scroll.scrollLeft = 0;
  return before === after && before >= 390 - 12;
})()`), true);

/* 2. 排版：字号对齐官方 App 实测（正文 16/26，一级主题自动 20/32，标题 24） */
check('标题 24px 且不是粗体', await ev(`(() => {
  const s = getComputedStyle(document.querySelector('.mi-title'));
  return { size: s.fontSize, weight: s.fontWeight };
})()`), { size: '24px', weight: '400' });
check('正文 16px / 常规', await ev(`(() => {
  /* 一级主题已被官方规则抬到 20px，这里量的是非一级的正文行 */
  const ln = [...document.querySelectorAll('.mi-ol .ln[data-style="3"]')].find(el => el.dataset.lv !== '0');
  if (!ln) return { missing: true };
  const s = getComputedStyle(ln.querySelector('.tx'));
  return { size: s.fontSize, weight: s.fontWeight };
})()`), { size: '16px', weight: '400' });
check('一级主题与正文同字号（16px / 行高 26）', await ev(`(() => {
  const ln = document.querySelector('.mi-ol .ln[data-style="3"][data-lv="0"]');
  if (!ln) return { missing: true };
  const s = getComputedStyle(ln.querySelector('.tx'));
  return { size: s.fontSize, weight: s.fontWeight, lh: parseFloat(getComputedStyle(ln).getPropertyValue('--lh')) };
})()`), { size: '16px', weight: '400', lh: 26 });
check('H3：20px / 常规（对齐官方实测）', await ev(`(() => {
  /* 夹具里不一定有 H3 行，先临时把第一行换成 H3 量一次再恢复 */
  const ln = document.querySelector('.mi-ol .ln');
  const before = ln.dataset.style;
  ln.dataset.style = '2';
  const s = getComputedStyle(ln.querySelector('.tx'));
  const out = { size: s.fontSize, weight: s.fontWeight };
  ln.dataset.style = before;
  return out;
})()`), { size: '20px', weight: '400' });

/* 2b. 层级竖线：有对齐圆点时画满整行；正对文字时末端留白等于上端留白 */
check('竖线是 1px', await ev(`(() => {
  const lines = [...document.querySelectorAll('.mi-ol .gd i')];
  return { w: lines.length ? getComputedStyle(lines[0]).width : '0', total: lines.length > 0 };
})()`), { w: '1px', total: true });
check('一级主题行距归零（不继承桌面 8px 顶间距）', await ev(`(() => {
  const rows = [...document.querySelectorAll('.mi-ol .ln')];
  return rows.every((ln, i) => +ln.dataset.lv !== 0 || i === 0 || Math.abs(ln.getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().bottom) <= 0.5);
})()`), true);
check('有对齐圆点时竖线画满整行', await ev(`(() => {
  const rows = [...document.querySelectorAll('.mi-ol .ln')];
  const bad = [];
  rows.forEach((ln, i) => {
    const next = rows[i + 1];
    if (!next) return;
    const dot = next.querySelector('.dot')?.getBoundingClientRect();
    if (!dot) return;
    const rowH = ln.getBoundingClientRect().height;
    ln.querySelectorAll('.gd i').forEach(el => {
      const box = el.getBoundingClientRect();
      if (Math.abs(box.left + box.width / 2 - (dot.left + dot.width / 2)) < 1.5 && Math.abs(box.height - rowH) > 1) bad.push(i);
    });
  });
  return bad.length === 0;
})()`), true);
check('正对文字时末端留白等于上端留白', await ev(`(() => {
  const rows = [...document.querySelectorAll('.mi-ol .ln')];
  const bad = [];
  rows.forEach((ln, i) => {
    const next = rows[i + 1];
    if (!next) return;
    const tx = next.querySelector('.tx');
    if (!tx || !tx.textContent) return;
    const range = document.createRange();
    range.selectNodeContents(tx);
    const textBox = range.getBoundingClientRect();
    const nextRow = next.getBoundingClientRect();
    const cs = getComputedStyle(tx);
    const inkTop = nextRow.top + (parseFloat(getComputedStyle(next).paddingTop) || 0) + (parseFloat(cs.lineHeight) - parseFloat(cs.fontSize) * 0.917) / 2;
    const dot = next.querySelector('.dot')?.getBoundingClientRect();
    [...ln.querySelectorAll('.gd i')].forEach((el, g) => {
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      if (dot && Math.abs(dot.left + dot.width / 2 - x) < 1.5) return;
      if (x < textBox.left || x > textBox.right) return;
      let parent = null;
      for (let j = i - 1; j >= 0; j--) if (+rows[j].dataset.lv === g) { parent = rows[j]; break; }
      if (!parent) return;
      const pd = parent.querySelector('.dot')?.getBoundingClientRect();
      if (!pd) return;
      const topGap = parent.getBoundingClientRect().bottom - (pd.top + pd.height / 2) - pd.height / 2;
      const bottomGap = inkTop - box.bottom;
      if (Math.abs(topGap - bottomGap) > 1) bad.push({ i, g, topGap, bottomGap });
    });
  });
  return bad.length === 0;
})()`), true);

/* 2c. 待办行的样式：圆点 + 方框同时在（按原型结构，方框只在待办行才渲染） */
await ev(`document.querySelectorAll('.mi-ol .tx')[0].focus()`);
await sleep(300);
await ev(`document.querySelector('[data-act="m-todo"]').click()`);
await sleep(400);
check('待办行 = 圆点 + 方框', await ev(`(() => {
  const ln = document.querySelector('.mi-ol .ln.todo');
  if (!ln) return { missing: true };
  const dot = getComputedStyle(ln.querySelector('.dot'));
  const chk = getComputedStyle(ln.querySelector('.chk'));
  const dotBox = ln.querySelector('.dot').getBoundingClientRect();
  const chkBox = ln.querySelector('.chk').getBoundingClientRect();
  return {
    dot: dot.display !== 'none' && Math.round(dotBox.width) === 5,
    box: chk.display !== 'none' && Math.round(chkBox.width) === 15,
    apart: chkBox.left >= dotBox.right,
  };
})()`), { dot: true, box: true, apart: true });
check('待办方框与圆点同高居中', await ev(`(() => {
  const ln = document.querySelector('.mi-ol .ln.todo');
  const chk = ln.querySelector('.chk');
  const cs = getComputedStyle(chk);
  const dot = ln.querySelector('.dot').getBoundingClientRect();
  const svg = chk.querySelector('svg').getBoundingClientRect();
  return {
    centered: cs.placeItems === 'center',
    sameHeight: Math.abs(chk.getBoundingClientRect().height - ln.querySelector('.bul').getBoundingClientRect().height) <= 0.5,
    checkmarkOnDot: Math.abs((svg.top + svg.height / 2) - (dot.top + dot.height / 2)) <= 0.5,
  };
})()`), { centered: true, sameHeight: true, checkmarkOnDot: true });
await ev(`document.querySelector('[data-act="m-todo"]').click()`);
await sleep(300);
await ev(`document.activeElement.blur()`);
await sleep(250);

/* 3. 点字直接编辑：无底纹、无方框，工具栏慢半拍浮上来 */
const before = await rows();
const bodyHeight = await ev(`document.querySelector('.mi-doc-body').clientHeight`);
const focusAt = await ev(`(() => { window.__t = { focus: 0, up: 0 };
  document.addEventListener('focusin', () => { if (!window.__t.focus) window.__t.focus = performance.now(); }, true);
  new MutationObserver(() => { if (!window.__t.up && document.querySelector('.mi-toolbar').classList.contains('up')) window.__t.up = performance.now(); })
    .observe(document.querySelector('.mi-toolbar'), { attributes: true, attributeFilter: ['class'] });
  return true; })()`);
await tapChar(0, 2);
check('落点是被点的那一行', await ev(`document.activeElement === document.querySelectorAll('.mi-ol .tx')[0]`), true);
check('工具栏浮上来了', await ev(`document.querySelector('.mi-toolbar').classList.contains('up')`), true);
check('工具栏比落点晚 100–400ms 才浮出', await ev(`(() => {
  const d = Math.round(window.__t.up - window.__t.focus);
  return d >= 100 && d <= 400;
})()`), true);
check('被编辑的行没有底纹', await ev(`getComputedStyle(document.querySelectorAll('.mi-ol .ln')[0]).backgroundColor`), 'rgba(0, 0, 0, 0)');
check('编辑中的行没有方框', await ev(`(() => {
  const s = getComputedStyle(document.querySelectorAll('.mi-ol .tx')[0]);
  return { outline: s.outlineStyle, shadow: s.boxShadow, border: s.borderStyle };
})()`), { outline: 'none', shadow: 'none', border: 'none' });
check('键盘弹起后正文区高度没变（不重排）', await ev(`document.querySelector('.mi-doc-body').clientHeight`), bodyHeight);
check('没有「完成」按钮', await ev(`!!document.querySelector('[data-act="m-blur"]')`), false);

/* 3b. 键盘高度：工具栏贴键盘上沿（等 300ms 位移动画走完再量） */
await ev(`document.querySelector('.mi--doc').style.setProperty('--mi-kb', '320px')`);
await sleep(420);
check('工具栏贴在键盘上沿', await ev(`(() => {
  const t = document.querySelector('.mi-toolbar').getBoundingClientRect();
  return Math.round(innerHeight - 320 - t.bottom);
})()`), 0);
await ev(`document.querySelector('.mi--doc').style.removeProperty('--mi-kb')`);
await sleep(420);

/* 3c. 点正文以外立刻收起工具栏 */
const outside = await ev(`(() => { const r = document.querySelector('.mi-bar').getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; })()`);
for (const type of ['mousePressed', 'mouseReleased']) {
  await b.send('Input.dispatchMouseEvent', { type, x: outside.x, y: outside.y, button: 'left', clickCount: 1 });
}
await sleep(400);
check('点正文以外工具栏收起', await ev(`document.querySelector('.mi-toolbar').classList.contains('up')`), false);
check('点正文以外不再停留在正文里', await ev(`!!document.activeElement.closest?.('.tx')`), false);

/* 4. 句中回车：后半句成为同级主题，子主题改挂到后半句 */
await select(0, 2, 2);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(200);
const afterSplit = await rows();
check('回车后多出一条主题', afterSplit.length, before.length + 1);
check('回车后前一条被截断', afterSplit[0].text, before[0].text.slice(0, 2));
check('回车后新主题承接后半句', afterSplit[1].text, before[0].text.slice(2));
check('拆分后层级相同', afterSplit[1].lv, before[0].lv);
check('原行子主题改挂到后半句', afterSplit[2].lv, before[1].lv);

/* 5. 撤销恢复拆分（含子树） */
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(200);
const undone = await rows();
check('撤销后条数回到拆分前', undone.length, before.length);
check('撤销后原文恢复', undone[0].text, before[0].text);
check('撤销后子主题回到原行下', undone[1].lv > undone[0].lv, true);

/* 5b. 行尾回车：接在整块之后，原有子树不被空行抢走 */
await select(0, before[0].text.length, before[0].text.length);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(200);
const endSplit = await rows();
const kidsAfter = endSplit.filter((r) => r.lv > 0).length;
check('行尾回车新增一条同级', endSplit.filter((r) => r.lv === 0).length, before.filter((r) => r.lv === 0).length + 1);
check('行尾回车不吞原有子树', kidsAfter, before.filter((r) => r.lv > 0).length);
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(200);

/* 5c. 行首回车：插在当前行之前 */
await select(0, 0, 0);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(200);
const startSplit = await rows();
check('行首回车插在最前', startSplit[0].text, '');
check('原行退到第二条', startSplit[1].text, before[0].text);
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(200);

/* 6. 选中两个字加粗：只影响所选，且选区保留 */
const picked = await select(0, 1, 3);
await click('[data-act="m-fmt"][data-f="bold"]');
await sleep(250);
const bolded = await rows();
check('加粗只作用于选区', /<span style="font-weight:700;">.{1,4}<\/span>/.test(bolded[0].html), true);
check('选区内容未变', await ev(`getSelection().toString()`), picked);
check('工具栏回显加粗状态', await ev(`document.querySelector('[data-act="m-fmt"][data-f="bold"]').classList.contains('on')`), true);

/* 6a. 样式 effect 真实穿过 dispatch → run：整篇 render 后焦点与面板都要保留 */
await click('[data-act="m-style"]');
await sleep(150);
await click('[data-act="m-select-style"][data-v="2"]');
await sleep(250);
check('样式 effect 经 dispatch→run 后面板保持', await ev(`!!document.querySelector('.mi-doc-panel [data-act="m-select-style"]')`), true);
check('样式 effect 经 dispatch→run 后正文焦点保留', await ev(`document.activeElement?.matches('.mi-ol .tx')`), true);
await click('[data-act="m-select-style"][data-v="3"]');
await sleep(250);
await click('[data-act="m-panel-close"]');
await sleep(150);

/* 6b. 高亮只盖字，不盖行 */
await select(0, 0, 4);
await sleep(100);
await click('[data-act="m-mark"]');
await sleep(150);
check('高亮面板打开', await ev(`!!document.querySelector('.mi-doc-panel [data-act="m-select-mark"]')`), true);
await click('[data-act="m-select-mark"][data-v="#FFF3B0"]');
await sleep(250);
const markGeom = await ev(`(() => {
  const tx = document.querySelectorAll('.mi-ol .tx')[0];
  const ln = document.querySelectorAll('.mi-ol .ln')[0];
  const spans = [...tx.querySelectorAll('span')].filter(s => s.style.backgroundColor);
  if (!spans.length) return { count: 0 };
  const s = spans[0].getBoundingClientRect();
  const t = tx.getBoundingClientRect();
  return { count: spans.length, narrow: Math.round(s.width) < Math.round(t.width) * 0.6, bg: getComputedStyle(ln).backgroundColor };
})()`);
check('高亮落在 inline span 上（不是整行）', markGeom.count > 0 && markGeom.narrow, true);
check('行本身仍然没有底色', markGeom.bg, 'rgba(0, 0, 0, 0)');
check('选完颜色面板还开着', await ev(`!!document.querySelector('.mi-doc-panel [data-act="m-select-mark"]')`), true);
await click('[data-act="m-panel-close"]');
await sleep(150);

/* 7. 输入法组词期间回车不新建主题 */
const beforeIme = await rows();
await ev(`document.activeElement.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))`);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }))`);
await sleep(150);
check('组词中回车不新增主题', (await rows()).length, beforeIme.length);
await ev(`document.activeElement.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '测' }))`);
// 候选确认后紧跟着的回车（isComposing 已为 false）也要吞掉
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(80);
check('确认候选后的回车不拆行', (await rows()).length, beforeIme.length);

/* 8. 父主题待办：勾选不改折叠 */
await select(0, 0, 0);
await click('[data-act="m-todo"]');
await sleep(200);
check('父主题可设为待办', (await rows())[0].todo, true);
const foldedBefore = await ev(`document.querySelector('.mi-ol .ln').classList.contains('folded')`);
await tap('.mi-ol .ln .chk');
check('点复选框不改折叠状态', await ev(`document.querySelector('.mi-ol .ln').classList.contains('folded')`), foldedBefore);
check('点复选框勾选完成', await ev(`document.querySelector('.mi-ol .ln').classList.contains('done')`), foldedBefore === false);

/* 9. 新建入口：一次点击直接加同级（原型手感）；加子主题走主题操作面板 */
const beforeAdd = await rows();
await click('[data-act="m-add-topic"]');
await sleep(250);
const addedSibling = await rows();
check('点新建主题一次就加一行', addedSibling.length, beforeAdd.length + 1);
check('新行是同层级', addedSibling.filter(r => r.lv === beforeAdd[0].lv).length, beforeAdd.filter(r => r.lv === beforeAdd[0].lv).length + 1);
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(250);

await select(0, 0, 0);
await sleep(200);
/* 「主题更多操作」在工具栏右侧，需要先横向滚到可见再点（与真机一致） */
await ev(`(() => { const s = document.querySelector('.mi-tools'); if (s) s.scrollLeft = s.scrollWidth; return true; })()`);
await sleep(150);
await click('[data-act="m-node-tools"]');
await sleep(350);
check('主题操作面板给出添加子主题', await ev(`!!document.querySelector('[data-act="m-insert"][data-mode="child"]')`), true);
const beforeChild = await rows();
await click('[data-act="m-insert"][data-mode="child"]');
await sleep(250);
const added = await rows();
check('添加子主题多一行', added.length, beforeChild.length + 1);
check('子主题层级加一', added[1].lv, beforeChild[0].lv + 1);
await ev(`(() => { const p = document.querySelector('.mi-doc-panel'); if (p) { const c = p.querySelector('[data-act="m-panel-close"]'); if (c) c.click(); } return true; })()`);
await sleep(150);

/* 10. 字色面板直接选色 */
await select(0, 0, 0);
await click('[data-act="m-color"]');
await sleep(120);
check('色板直接给出十档', await ev(`document.querySelectorAll('[data-act="m-select-color"]').length`), 11);
await click('[data-act="m-select-color"][data-v="#D64545"]');
await sleep(250);
check('所选颜色写入正文', await ev(`[...document.querySelectorAll('.mi-ol .tx')].some(t => t.innerHTML.includes('#D64545') || t.innerHTML.includes('rgb(214, 69, 69)'))`), true);
await click('[data-act="m-panel-close"]');
await sleep(120);

/* 11. 重排：第二个一级主题上移 */
const snapshot = await rows();
const topIndexes = snapshot.map((r, i) => (r.lv === 0 ? i : -1)).filter(i => i >= 0);
const secondTop = topIndexes[1];
const topTextsBefore = topIndexes.map(i => snapshot[i].text);
await select(secondTop, 0, 0);
await ev(`(() => { const s = document.querySelector('.mi-tools'); if (s) s.scrollLeft = s.scrollWidth; return true; })()`);
await sleep(150);
await click('[data-act="m-node-tools"]');
await sleep(200);
await click('[data-act="m-move"][data-d="-1"]');
await sleep(200);
const afterMove = await rows();
const topTextsAfter = afterMove.filter(r => r.lv === 0).map(r => r.text);
check('上移交换了同级顺序', topTextsAfter.slice(0, 2), [topTextsBefore[1], topTextsBefore[0]]);
await click('[data-act="m-panel-close"]');
await sleep(120);

/* 12. 按级折叠：仅显示一级 */
const total = (await rows()).length;
await click('[data-act="m-levels"]');
await sleep(120);
await click('[data-act="m-level-set"][data-v="1"]');
await sleep(200);
const folded = await rows();
check('按级折叠后行数减少', folded.length < total, true);
check('折叠后只剩一级主题', folded.every(r => r.lv === 0), true);

/* 13. 查找：计数 + 高亮 + 回车跳下一个 */
await click('[data-act="m-find-open"]');
await sleep(150);
await ev(`(() => { const i = document.querySelector('#mDocFind'); i.value = '主题'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await sleep(200);
const findStatus = await ev(`document.querySelector('[data-m-find-status]').textContent`);
check('查找结果显示计数', /[0-9]+ \/ [0-9]+/.test(findStatus), true);
check('查找高亮已标注', await ev(`CSS.highlights.has('mubu-find') || !!document.querySelector('.m-find-current')`), true);
await click('[data-act="m-find-close"]');
check('关闭查找回到正文', await ev(`document.querySelector('.mi-doc-body') !== null`), true);

/* 14. 多行粘贴：按主题/原样二选一，按主题保留缩进 */
await ev(`(() => {
  const tx = document.querySelectorAll('.mi-ol .tx')[0];
  tx.focus();
  const dt = new DataTransfer();
  dt.setData('text/plain', '第一行\\n  第二行\\n第三行');
  tx.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return true;
})()`);
await sleep(200);
check('多行粘贴弹出选择', await ev(`!!document.querySelector('[data-act="m-paste-choice"][data-mode="topics"]')`), true);
const beforePaste = (await rows()).length;
await click('[data-act="m-paste-choice"][data-mode="topics"]');
await sleep(250);
const pasted = await rows();
check('按主题粘贴新增三条', pasted.length, beforePaste + 3);
check('保留缩进层级', pasted.filter(r => r.lv === 1).length >= 1, true);

await ev(`(() => {
  const tx = document.querySelectorAll('.mi-ol .tx')[0];
  tx.focus();
  const dt = new DataTransfer();
  dt.setData('text/plain', '甲\\n  乙');
  tx.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return true;
})()`);
await sleep(150);
await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
await sleep(100);
check('Escape 关闭粘贴面板', await ev(`!!document.querySelector('[data-act="m-paste-choice"]')`), false);

await ev(`(() => {
  const tx = document.querySelectorAll('.mi-ol .tx')[0];
  tx.focus();
  const dt = new DataTransfer();
  dt.setData('text/plain', '甲\\n  乙');
  tx.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return true;
})()`);
await sleep(150);
await ev(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))`);
await sleep(100);
check('点空白关闭粘贴面板', await ev(`!!document.querySelector('[data-act="m-paste-choice"]')`), false);

/* 14b. 深跳级末行：d1 的「冲突合并策略」(lv2) 后面直接回到 lv0。
   第二条竖线正对下一行文字，末端留白必须和上端一致；第一条正对圆点，保持满行。 */
await b.goto('/doc/d1');
await sleep(500);
check('深跳级文字下方留白对齐', await ev(`(() => {
  const rows = [...document.querySelectorAll('.mi-ol .ln')];
  for (let i = 0; i < rows.length - 1; i++) {
    const ln = rows[i], next = rows[i + 1];
    if (+ln.dataset.lv !== 2 || +next.dataset.lv !== 0) continue;
    const guides = [...ln.querySelectorAll('.gd i')];
    if (guides.length < 2) continue;
    const tx = next.querySelector('.tx');
    const range = document.createRange(); range.selectNodeContents(tx);
    const textBox = range.getBoundingClientRect();
    const cs = getComputedStyle(tx);
    const inkTop = next.getBoundingClientRect().top + (parseFloat(getComputedStyle(next).paddingTop) || 0) + (parseFloat(cs.lineHeight) - parseFloat(cs.fontSize) * 0.917) / 2;
    let parent = null;
    for (let j = i - 1; j >= 0; j--) if (+rows[j].dataset.lv === 1) { parent = rows[j]; break; }
    const pd = parent.querySelector('.dot').getBoundingClientRect();
    const topGap = parent.getBoundingClientRect().bottom - (pd.top + pd.height / 2) - pd.height / 2;
    const g1 = guides[1].getBoundingClientRect();
    const g0 = guides[0].getBoundingClientRect();
    return {
      textGap: Math.abs((inkTop - g1.bottom) - topGap) <= 1,
      dotFull: Math.abs(g0.height - ln.getBoundingClientRect().height) <= 1,
      textUnderGuide: g1.left + g1.width / 2 >= textBox.left && g1.left + g1.width / 2 <= textBox.right,
    };
  }
  return { missing: true };
})()`), { textGap: true, dotFull: true, textUnderGuide: true });
await b.send('Emulation.setDeviceMetricsOverride', { width: 600, height: 844, deviceScaleFactor: 2, mobile: true });
const leaf = `.mi-ol .ln[data-lv="2"]:has(+ .ln[data-lv="0"])`;
await ev(`document.querySelector('${leaf} .tx').textContent = '主题'.repeat(9)`);
await ev('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
const ends = () => ev(`(() => {
  const row = document.querySelector('${leaf}');
  const rect = row.getBoundingClientRect();
  return [rect.height, ...[...row.querySelectorAll('.gd i')].map(g => rect.bottom - g.getBoundingClientRect().bottom)];
})()`);
const resize = width => b.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
const wide = await ends();
await resize(300);
await ev('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
const narrow = await ends();
check('同一主题收窄后换行', narrow[0] > wide[0], true);
check('换行后圆点线仍画满，文字线保持原留白', wide[2] > 0 && Math.abs(narrow[1]) <= 1 && Math.abs(narrow[2] - wide[2]) <= 1, true);
await resize(390);
await b.goto('/doc/d7');
await sleep(500);

/* 15. 冲突提示条：有本机草稿时可见，可导出/恢复 */
await ev(`(() => {
  const key = 'mubu.site.v1';
  const write = Storage.prototype.setItem;
  const data = JSON.parse(localStorage.getItem(key));
  data.conflict = true; data.pending = true; data.baseRev = 0;
  write.call(localStorage, key, JSON.stringify(data));
  // 离开页面时 beforeunload 会用内存状态回写缓存，这里挡掉以免覆盖刚种下的草稿
  Storage.prototype.setItem = function () {};
  return true;
})()`);
await b.goto('/doc/d7');
await sleep(500);
check('冲突时显示提示条', await ev(`!document.querySelector('.sync-feedback').hidden`), true);
check('提示条说明草稿已保留', await ev(`document.querySelector('.sync-feedback [role="status"]').textContent.includes('冲突')`), true);
check('提供导出与恢复', await ev(`!!document.querySelector('[data-export-draft]') && !!document.querySelector('[data-recover-draft]')`), true);
/* 手机上提示条浮在顶栏之上、不占布局：正文可用高度必须和无提示条时一样 */
check('提示条不挤压编辑区高度', await ev(`(() => {
  const bar = document.querySelector('.sync-feedback');
  const body = document.querySelector('.mi-doc-body');
  const shell = document.querySelector('.mi--doc');
  return {
    floating: getComputedStyle(bar).position === 'fixed',
    bodyTakesFullShell: Math.abs(body.getBoundingClientRect().height - (shell.getBoundingClientRect().height - document.querySelector('.mi-bar').getBoundingClientRect().height)) <= 2,
    overlap: bar.getBoundingClientRect().bottom > body.getBoundingClientRect().top,
  };
})()`), { floating: true, bodyTakesFullShell: true, overlap: true });

check('页面没有未捕获异常', b.errors, []);
b.close();
process.exit(finish() ? 1 : 0);
