/* 大纲的纯操作：不碰 DOM，不碰存储，便于单独测 */

import { applyFormat, effectiveFormatValue } from './rich-text.js';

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
export function visibleRows(ol, reveal) {
  const out = [];
  for (let i = 0; i < ol.length; i++) {
    const n = ol[i];
    out.push({ n, i });
    if (n.collapsed && !reveal?.has(n.id)) {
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
  return insertTopic(ol, i, 'sibling');
}

export function insertTopic(ol, i, mode = 'sibling') {
  const node = ol[i];
  if (node) node.collapsed = false;
  const at = node ? blockEnd(ol, i) : ol.length;
  const level = (node?.level || 0) + (node && mode === 'child' ? 1 : 0);
  const topic = { id: nid('t'), text: '', level, done: false, collapsed: false };
  ol.splice(at, 0, topic);
  return topic;
}

/**
 * 光标处拆分：后半句成为紧随其后的一条同级主题。
 * 紧贴原行插入，原行的子主题自然改挂到新行，视觉顺序才是「前半句 / 后半句 + 子主题」。
 */
export function splitTopic(ol, i) {
  const node = ol[i];
  const topic = { id: nid('t'), text: '', level: node.level, done: false, collapsed: false };
  ol.splice(i + 1, 0, topic);
  return topic;
}

/** 紧贴某行之前插一条同级主题（行首回车用） */
export function insertBefore(ol, i, level) {
  const lv = level ?? ol[i]?.level ?? 0;
  const topic = { id: nid('t'), text: '', level: lv, done: false, collapsed: false };
  ol.splice(i, 0, topic);
  return topic;
}

export function insertPastedTopics(ol, i, rows) {
  const node = ol[i];
  const topics = rows.map(({ text, depth }) => ({
    id: nid('t'), text, level: node.level + depth, done: false, collapsed: false,
  }));
  // 含缩进的粘贴内容作为同级块插入，保留原主题已有的子树。
  ol.splice(blockEnd(ol, i), 0, ...topics);
  return topics.at(-1);
}

export function normalizePasteText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n');
}

export function parsePastedTopics(text) {
  const lines = normalizePasteText(text).split('\n').filter(line => line.trim());
  if (lines.length < 2) return [];
  const widths = lines.map(line => line.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length);
  const base = Math.min(...widths);
  const stack = [base];
  return lines.map((line, i) => {
    const width = i === 0 ? base : widths[i];
    while (stack.length > 1 && width < stack.at(-1)) stack.pop();
    if (width > stack.at(-1)) stack.push(width);
    const text = line.trimStart().replace(/^(?:[-+*•]|\d+[.)])\s+/, '');
    return { text, depth: stack.length - 1 };
  });
}

export function toggleTopicTodo(node) {
  node.todo = !node.todo;
  if (!node.todo) node.done = false;
}

export function toggleFold(node) {
  node.collapsed = !node.collapsed;
}

/** 上一个同级兄弟的下标；没有同级返回 -1 */
export function previousSiblingIndex(ol, i) {
  const level = ol[i]?.level;
  if (level == null) return -1;
  let p = i - 1;
  while (p >= 0 && ol[p].level > level) p--;
  return ol[p]?.level === level ? p : -1;
}

/** 还能不能降一级：只能降到「上一个同级 + 1」 */
export function canIndent(ol, i) {
  const node = ol[i];
  if (!node || i === 0) return false;
  return node.level <= ol[i - 1].level;
}

export function setTopicStyle(node, value) {
  if (Number.isInteger(value) && value >= 0 && value <= 3) node.style = value;
}

export function topicFormatValue(node, key, range = null) {
  return effectiveFormatValue(node, key, range);
}

export function applyTopicFormat(node, key, value, range = null) {
  return applyFormat(node, key, value, range);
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
export function canMoveBlock(ol, i, dir) {
  const node = ol[i];
  if (!node || (dir !== -1 && dir !== 1)) return false;
  if (dir > 0) return ol[blockEnd(ol, i)]?.level === node.level;
  return previousSiblingIndex(ol, i) >= 0;
}

export function moveBlock(ol, i, dir) {
  const lv = ol[i].level;
  const end = blockEnd(ol, i);

  if (dir < 0) {
    const p = previousSiblingIndex(ol, i);
    if (p < 0) return false;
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
