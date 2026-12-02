/* 手机编辑主流程回归：阅读/编辑、拆分、撤销、选区排版、输入法、待办、查找、粘贴、重排、折叠、冲突提示
   用法：node tools/tests/mobile-edit.mjs [http://127.0.0.1:5173] */
import { launch, sleep, checker } from '../cdp.mjs';

const base = process.argv[2] || 'http://127.0.0.1:5173';
const b = await launch({ base, width: 390, height: 844, mobile: true });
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

await b.goto('/doc/d7');
await sleep(300);

/* 1. 阅读态：无编辑栏，标题不可编辑 */
check('初始为阅读态', await ev(`document.querySelector('.mi--reading') !== null`), true);
check('阅读态没有格式栏', await ev(`!!document.querySelector('.mi-fmt')`), false);
check('阅读态标题不可编辑', await ev(`document.querySelector('.mi-title').getAttribute('contenteditable')`), 'false');
check('阅读态有编辑入口', await ev(`!!document.querySelector('[data-act="m-edit"]')`), true);

/* 2. 进入编辑：底部两栏出现；软键盘高度变量可驱动布局 */
await tap('[data-act="m-edit"]');
check('进入编辑态', await ev(`document.querySelector('.mi--editing') !== null`), true);
check('编辑态有格式栏', await ev(`!!document.querySelector('.mi-fmt')`), true);
check('编辑态点完成可退出', await ev(`!!document.querySelector('[data-act="m-blur"]')`), true);
check('键盘占位可缩短编辑区', await ev(`(() => {
  const el = document.querySelector('.mi--doc');
  const base = Math.round(el.getBoundingClientRect().height);
  el.style.setProperty('--mi-keyboard-inset', '300px');
  const shrunk = Math.round(el.getBoundingClientRect().height);
  el.style.removeProperty('--mi-keyboard-inset');
  return base - shrunk;
})()`), 300);

/* 3. 句中回车：后半句成为同级主题，子主题改挂到后半句 */
const before = await rows();
await select(0, 2, 2);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(200);
const afterSplit = await rows();
check('回车后多出一条主题', afterSplit.length, before.length + 1);
check('回车后前一条被截断', afterSplit[0].text, before[0].text.slice(0, 2));
check('回车后新主题承接后半句', afterSplit[1].text, before[0].text.slice(2));
check('拆分后层级相同', afterSplit[1].lv, before[0].lv);
check('原行子主题改挂到后半句', afterSplit[2].lv, before[1].lv);

/* 4. 撤销恢复拆分（含子树） */
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(200);
const undone = await rows();
check('撤销后条数回到拆分前', undone.length, before.length);
check('撤销后原文恢复', undone[0].text, before[0].text);
check('撤销后子主题回到原行下', undone[1].lv > undone[0].lv, true);

/* 4b. 行尾回车：接在整块之后，原有子树不被空行抢走 */
await select(0, before[0].text.length, before[0].text.length);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(200);
const endSplit = await rows();
const kidsAfter = endSplit.filter((r) => r.lv > 0).length;
check('行尾回车新增一条同级', endSplit.filter((r) => r.lv === 0).length, before.filter((r) => r.lv === 0).length + 1);
check('行尾回车不吞原有子树', kidsAfter, before.filter((r) => r.lv > 0).length);
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(200);

/* 4c. 行首回车：插在当前行之前 */
await select(0, 0, 0);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
await sleep(200);
const startSplit = await rows();
check('行首回车插在最前', startSplit[0].text, '');
check('原行退到第二条', startSplit[1].text, before[0].text);
await click('[data-act="m-history"][data-dir="undo"]');
await sleep(200);

/* 5. 选中两个字加粗：只影响所选，且选区保留 */
const picked = await select(0, 1, 3);
await click('[data-act="m-fmt"][data-f="bold"]');
await sleep(200);
const bolded = await rows();
check('加粗只作用于选区', /<span style="font-weight:700;">.{1,4}<\/span>/.test(bolded[0].html), true);
check('选区内容未变', await ev(`getSelection().toString()`), picked);
check('工具栏回显加粗状态', await ev(`document.querySelector('[data-act="m-fmt"][data-f="bold"]').classList.contains('on')`), true);

/* 6. 输入法组词期间回车不新建主题 */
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

/* 7. 父主题待办：勾选不改折叠 */
await select(0, 0, 0);
await click('[data-act="m-todo"]');
await sleep(200);
check('父主题可设为待办', (await rows())[0].todo, true);
const foldedBefore = await ev(`document.querySelector('.mi-ol .ln').classList.contains('folded')`);
await tap('.mi-ol .ln .bul');
check('点复选框不改折叠状态', await ev(`document.querySelector('.mi-ol .ln').classList.contains('folded')`), foldedBefore);
check('点复选框勾选完成', await ev(`document.querySelector('.mi-ol .ln').classList.contains('done')`), foldedBefore === false);

/* 8. 新建入口：添加子主题落在当前行下 */
const beforeAdd = await rows();
await click('[data-act="m-add-menu"]');
await sleep(120);
check('新建面板给出同级/子级', await ev(`[...document.querySelectorAll('[data-act="m-insert"]')].map(x => x.dataset.mode).join(',')`), 'sibling,child');
await click('[data-act="m-insert"][data-mode="child"]');
await sleep(200);
const added = await rows();
check('添加子主题多一行', added.length, beforeAdd.length + 1);
check('子主题层级加一', added[1].lv, beforeAdd[0].lv + 1);

/* 9. 字色面板直接选色 */
await select(0, 0, 0);
await click('[data-act="m-color"]');
await sleep(120);
check('色板直接给出十档', await ev(`document.querySelectorAll('[data-act="m-select-color"]').length`), 11);
await click('[data-act="m-select-color"][data-v="#D64545"]');
await sleep(200);
check('所选颜色写入正文', await ev(`[...document.querySelectorAll('.mi-ol .tx')].some(t => t.innerHTML.includes('#D64545') || t.innerHTML.includes('rgb(214, 69, 69)'))`), true);

/* 10. 重排：第二个一级主题上移 */
const snapshot = await rows();
const topIndexes = snapshot.map((r, i) => (r.lv === 0 ? i : -1)).filter(i => i >= 0);
const secondTop = topIndexes[1];
const topTextsBefore = topIndexes.map(i => snapshot[i].text);
await select(secondTop, 0, 0);
await click('[data-act="m-node-tools"]');
await sleep(120);
await click('[data-act="m-move"][data-d="-1"]');
await sleep(200);
const afterMove = await rows();
const topTextsAfter = afterMove.filter(r => r.lv === 0).map(r => r.text);
check('上移交换了同级顺序', topTextsAfter.slice(0, 2), [topTextsBefore[1], topTextsBefore[0]]);

/* 11. 按级折叠：仅显示一级 */
const total = (await rows()).length;
await click('[data-act="m-levels"]');
await sleep(120);
await click('[data-act="m-level-set"][data-v="1"]');
await sleep(200);
const folded = await rows();
check('按级折叠后行数减少', folded.length < total, true);
check('折叠后只剩一级主题', folded.every(r => r.lv === 0), true);

/* 12. 查找：计数 + 高亮 + 回车跳下一个 */
await click('[data-act="m-find-open"]');
await sleep(150);
await ev(`(() => { const i = document.querySelector('#mDocFind'); i.value = '主题'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await sleep(200);
const findStatus = await ev(`document.querySelector('[data-m-find-status]').textContent`);
check('查找结果显示计数', /[0-9]+ \/ [0-9]+/.test(findStatus), true);
check('查找高亮已标注', await ev(`CSS.highlights.has('mubu-find') || !!document.querySelector('.m-find-current')`), true);
await click('[data-act="m-find-close"]');
check('关闭查找回到编辑态', await ev(`document.querySelector('.mi--editing') !== null`), true);

/* 13. 多行粘贴：按主题/原样二选一，按主题保留缩进 */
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

/* 14. 冲突提示条：有本机草稿时可见，可导出/恢复 */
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
check('提示条不遮挡编辑区', await ev(`(() => {
  const bar = document.querySelector('.sync-feedback').getBoundingClientRect();
  const body = document.querySelector('.mi-doc-body').getBoundingClientRect();
  return bar.bottom <= body.top + 1;
})()`), true);

check('页面没有未捕获异常', b.errors, []);
b.close();
process.exit(finish() ? 1 : 0);
