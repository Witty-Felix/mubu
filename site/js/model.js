/* 大纲的纯操作：不碰 DOM，不碰存储，便于单独测 */

let seq = 0;
export const nid = (p = 'n') => p + (++seq).toString(36) + Date.now().toString(36).slice(-4);

/** rows: [[level, text], ...] */
export function mkOutline(rows, extra = {}) {
  return rows.map(([level, text]) => ({ id: nid('t'), text, level, done: false, collapsed: false, ...extra }));
}

export function hasKids(ol, i) {
  return i + 1 < ol.length && ol[i + 1].level > ol[i].level;
}

/** 本块（自己 + 全部子孙）之后的第一个下标 */
export function blockEnd(ol, i) {
  const lv = ol[i].level;
  let j = i + 1;
  while (j < ol.length && ol[j].level > lv) j++;
  return j;
}

/** 折叠态下不可见的行被剔除，但保留原数组下标 */
export function visibleRows(ol) {
  const out = [];
  for (let i = 0; i < ol.length; i++) {
    const n = ol[i];
    out.push({ n, i });
    if (n.collapsed) {
      let j = i + 1;
      while (j < ol.length && ol[j].level > n.level) j++;
      i = j - 1;
    }
  }
  return out;
}

/**
 * 回车：在整块之后插入同级新行。
 * 若插在这一行紧后面，后面所有内容都会变成新行的子主题，按块尾插入才符合大纲习惯。
 */
export function insertSibling(ol, i) {
  const n = ol[i];
  n.collapsed = false;
  const at = blockEnd(ol, i);
  const nn = { id: nid('t'), text: '', level: n.level, done: false, collapsed: false };
  ol.splice(at, 0, nn);
  return nn;
}

/** 只允许降一级到「上一个同级 + 1」，升一级到 0 */
export function setIndent(ol, i, delta) {
  const n = ol[i];
  const prev = ol[i - 1];
  let target = n.level + delta;
  if (delta > 0) target = Math.min(target, prev ? prev.level + 1 : 0);
  target = Math.max(0, target);
  if (target === n.level) return n.id;
  const diff = target - n.level;
  const oldLv = n.level;
  n.level = target;
  for (let j = i + 1; j < ol.length && ol[j].level > oldLv; j++) ol[j].level += diff;
  return n.id;
}

/** 删除一行：子主题上提一级，不连带删掉内容 */
export function removeAt(ol, i) {
  if (ol.length <= 1) return null;
  const focus = ol[i - 1] || ol[i + 1];
  const lv = ol[i].level;
  for (let j = i + 1; j < ol.length && ol[j].level > lv; j++) ol[j].level -= 1;
  ol.splice(i, 1);
  return focus ? focus.id : null;
}

/** 整块上移/下移，与同级兄弟交换 */
export function moveBlock(ol, i, dir) {
  const lv = ol[i].level;
  const end = blockEnd(ol, i);

  if (dir < 0) {
    let p = i - 1;
    if (p < 0) return false;
    while (p > 0 && ol[p].level > lv) p--;
    if (ol[p].level !== lv) return false;
    const block = ol.splice(i, end - i);
    ol.splice(p, 0, ...block);
    return true;
  }

  if (end >= ol.length || ol[end].level !== lv) return false;
  const nextEnd = blockEnd(ol, end);
  const block = ol.splice(i, end - i);
  ol.splice(nextEnd - block.length, 0, ...block);
  return true;
}

export function collapseAll(ol) {
  const anyOpen = ol.some((n, i) => hasKids(ol, i) && !n.collapsed);
  ol.forEach((n, i) => { if (hasKids(ol, i)) n.collapsed = anyOpen; });
  return anyOpen;
}

/** n = 0 表示全部展开；n > 0 折叠所有第 n 级标题的子主题 */
export function collapseToLevel(ol, n) {
  ol.forEach((x, i) => { x.collapsed = n > 0 && x.level === n - 1 && hasKids(ol, i); });
}

export function stats(ol, range) {
  const slice = range ? ol.slice(range[0], range[1]) : ol;
  return { count: slice.length, chars: slice.reduce((s, n) => s + (n.text || '').length, 0) };
}

/** 缩进树 → 导图树（level 即深度） */
export function mapTree(ol, rootTitle) {
  const root = { t: rootTitle, c: [] };
  const stack = [root];
  ol.forEach(n => {
    while (stack.length > n.level + 1) stack.pop();
    const node = { t: n.text || '（空）', c: [] };
    stack[stack.length - 1].c.push(node);
    stack.push(node);
  });
  return root;
}

/** 中文按全角、西文按半角估算宽度，供导图排版 */
export function textWidth(str, fs) {
  let w = 0;
  for (const ch of str) {
    if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) w += fs;
    else if (ch === ' ') w += fs * 0.32;
    else w += fs * 0.56;
  }
  return w;
}
