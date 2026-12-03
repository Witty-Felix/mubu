import { esc } from './util.js';

export const TOGGLE_KEYS = ['bold', 'italic', 'underline', 'strike'];
const KEYS = [...TOGGLE_KEYS, 'color', 'mark'];
const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;

function formatValue(key, value) {
  if (TOGGLE_KEYS.includes(key)) return value === true;
  return typeof value === 'string' && HEX_COLOR.test(value) ? value : null;
}

function nodeFormat(node) {
  return Object.fromEntries(KEYS.map(key => [
    key, formatValue(key, TOGGLE_KEYS.includes(key) ? node.fmt?.[key] : node[key]),
  ]));
}

function bound(value, length) {
  return Math.max(0, Math.min(length, Number.isFinite(value) ? Math.trunc(value) : 0));
}

function append(runs, start, end, fmt) {
  if (start >= end) return;
  const last = runs.at(-1);
  if (last?.end === start && KEYS.every(key => last.fmt[key] === fmt[key])) last.end = end;
  else runs.push({ start, end, fmt });
}

// 补齐未显式指定格式的范围，所有位置均使用 node.text 的 UTF-16 偏移。
function textRuns(node) {
  const length = String(node.text ?? '').length;
  const runs = [];
  let cursor = 0;
  for (const run of Array.isArray(node.rich) ? node.rich : []) {
    if (!run?.fmt) continue;
    const start = Math.max(cursor, bound(run.start, length));
    const end = bound(run.end, length);
    if (end <= start) continue;
    const fmt = {};
    for (const key of KEYS) {
      if (Object.hasOwn(run.fmt, key)) fmt[key] = formatValue(key, run.fmt[key]);
    }
    append(runs, cursor, start, {});
    append(runs, start, end, fmt);
    cursor = end;
  }
  append(runs, cursor, length, {});
  return runs;
}

function explicitRuns(runs) {
  return runs.filter(run => Object.keys(run.fmt).length);
}

function saveRuns(node, runs) {
  const rich = explicitRuns(runs);
  if (rich.length) node.rich = rich;
  else delete node.rich;
}

export function sliceRichText(node, start, end) {
  const runs = [];
  for (const run of textRuns(node)) {
    append(runs, Math.max(run.start, start) - start, Math.min(run.end, end) - start, run.fmt);
  }
  return explicitRuns(runs);
}

/** 把一行在光标处拆成两行：前半留原行，后半进 next，格式范围跟着切 */
export function splitRichText(node, next, start, end) {
  const text = String(node.text ?? '');
  const from = bound(start, text.length);
  const to = bound(end, text.length);
  const left = sliceRichText(node, 0, from);
  const right = sliceRichText(node, to, text.length);
  for (const key of ['style', 'color', 'mark']) {
    if (node[key] != null) next[key] = structuredClone(node[key]);
  }
  if (node.fmt) next.fmt = { ...node.fmt };
  next.text = text.slice(to);
  if (right.length) next.rich = right;
  node.text = text.slice(0, from);
  if (left.length) node.rich = left;
  else delete node.rich;
}

export function inlineFormatValue(node, start, end, key) {
  if (!KEYS.includes(key)) return undefined;
  const inherited = nodeFormat(node)[key];
  const runs = textRuns(node);
  if (start === end) {
    const position = Math.max(0, start - 1);
    const run = runs.find(part => position >= part.start && position < part.end);
    return run && Object.hasOwn(run.fmt, key) ? run.fmt[key] : inherited;
  }
  const values = new Set(runs.filter(run => run.end > start && run.start < end)
    .map(run => Object.hasOwn(run.fmt, key) ? run.fmt[key] : inherited));
  if (values.size === 1) return values.values().next().value;
  return values.size === 0 ? inherited : undefined;
}

/** 整行生效的值：行内有区间格式时看区间，否则看行级 fmt。返回 undefined 表示混杂 */
export function lineFormatValue(node, key) {
  const length = String(node.text ?? '').length;
  if (length && Array.isArray(node.rich) && node.rich.length) {
    const value = inlineFormatValue(node, 0, length, key);
    if (value !== undefined) return value;
  }
  return nodeFormat(node)[key];
}

/** 读取有效格式：有选区看区间，否则看整行。调用方不需要知道 rich / fmt 的优先级。 */
export function effectiveFormatValue(node, key, range = null) {
  if (!KEYS.includes(key)) return undefined;
  if (range && range.start !== range.end) return inlineFormatValue(node, range.start, range.end, key);
  return lineFormatValue(node, key);
}

/** 应用格式：选区、整行 toggle、颜色/标记的空白处理与 rich/fmt 清理都藏在本 module。 */
export function applyFormat(node, key, value, range = null) {
  if (!KEYS.includes(key)) return false;
  if (range && range.start !== range.end) return applyInlineFormat(node, range.start, range.end, key, value);

  if (TOGGLE_KEYS.includes(key)) {
    const next = value === undefined ? !lineFormatValue(node, key) : formatValue(key, value);
    const length = String(node.text ?? '').length;
    if (length && Array.isArray(node.rich) && node.rich.length) {
      applyInlineFormat(node, 0, length, key, next);
      if (node.fmt && Object.hasOwn(node.fmt, key)) {
        delete node.fmt[key];
        if (!Object.keys(node.fmt).length) delete node.fmt;
      }
    } else {
      node.fmt = { ...node.fmt, [key]: next };
    }
    return true;
  }

  const text = String(node.text ?? '');
  let from = 0;
  let till = text.length;
  while (from < till && /\s/.test(text[from])) from++;
  while (till > from && /\s/.test(text[till - 1])) till--;
  if (from < till) return applyInlineFormat(node, from, till, key, value);
  if (value) node[key] = value;
  else delete node[key];
  return true;
}

export function applyInlineFormat(node, start, end, key, value) {
  const length = String(node.text ?? '').length;
  start = bound(start, length);
  end = bound(end, length);
  if (!KEYS.includes(key) || start >= end) return false;
  const inherited = nodeFormat(node)[key];
  const next = value === undefined && TOGGLE_KEYS.includes(key)
    ? inlineFormatValue(node, start, end, key) !== true
    : formatValue(key, value);
  const runs = [];
  for (const run of textRuns(node)) {
    const from = Math.max(run.start, start);
    const to = Math.min(run.end, end);
    if (from >= to) {
      append(runs, run.start, run.end, run.fmt);
      continue;
    }
    const fmt = { ...run.fmt };
    if (next === inherited) delete fmt[key];
    else fmt[key] = next;
    append(runs, run.start, from, run.fmt);
    append(runs, from, to, fmt);
    append(runs, to, run.end, run.fmt);
  }
  saveRuns(node, runs);
  return true;
}

function textChange(before, after, edit) {
  if (edit) {
    let { start, end } = edit;
    const removed = before.length - after.length;
    if (removed > 0 && start === end) {
      if (edit.inputType?.endsWith('Backward')) start -= removed;
      if (edit.inputType?.endsWith('Forward')) end += removed;
    }
    const added = after.length - before.length + end - start;
    if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start
        && end <= before.length && added >= 0 && before.slice(0, start) === after.slice(0, start)
        && before.slice(end) === after.slice(start + added)) return { start, end, added };
  }
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = before.length;
  let afterEnd = after.length;
  while (end > start && afterEnd > start && before[end - 1] === after[afterEnd - 1]) {
    end--;
    afterEnd--;
  }
  return { start, end, added: afterEnd - start };
}

export function updateRichText(node, newText, edit) {
  const previous = String(node.text ?? '');
  if (previous === newText) return;
  if (Array.isArray(node.rich) && node.rich.length) {
    const { start, end, added } = textChange(previous, newText, edit);
    const delta = start + added - end;
    const runs = textRuns(node);
    const next = [];
    const typingAt = start === end ? Math.max(0, start - 1) : start;
    const inherited = runs.find(run => typingAt >= run.start && typingAt < run.end)?.fmt;
    for (const run of runs) append(next, run.start, Math.min(run.end, start), run.fmt);
    append(next, start, start + added, inherited || {});
    for (const run of runs) append(next, Math.max(run.start, end) + delta, run.end + delta, run.fmt);
    saveRuns(node, next);
  }
  node.text = newText;
}

function formatStyle(fmt, overrides) {
  const decorations = [];
  if (fmt.underline) decorations.push('underline');
  if (fmt.strike) decorations.push('line-through');
  const weight = fmt.bold ? 'font-weight:700;' : overrides.bold === false ? 'font-weight:400;' : '';
  return weight
    + (fmt.italic ? 'font-style:italic;' : '')
    + (decorations.length ? `text-decoration:${decorations.join(' ')};` : '')
    + (fmt.color ? `color:${fmt.color};` : '')
    + (fmt.mark ? `background-color:${fmt.mark};` : '');
}

export function renderRichText(node) {
  const text = String(node.text ?? '');
  const inherited = nodeFormat(node);
  return textRuns(node).map(run => {
    const lineEnd = run.end === text.length && text.endsWith('\n') ? '\n' : '';
    const content = esc(text.slice(run.start, run.end) + lineEnd);
    const style = formatStyle({ ...inherited, ...run.fmt }, run.fmt);
    return style ? `<span style="${style}">${content}</span>` : content;
  }).join('');
}

const BLOCKS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

// 文本、换行和光标共用一份 DOM 遍历，避免在内联 span 及原生换行处换算错位。
function editorContents(editor) {
  let text = '';
  let lastWasText = false;
  const boundaries = new Map();
  const positions = new Map();
  const textNodes = [];
  const trailingBreaks = new Set();
  // 浏览器可能把占位 BR 放在格式 span 外面。沿同一行反向找最后一个 BR。
  function findTrailingBreaks(node, followed) {
    if (node.nodeType === 3) return followed || node.data.length > 0;
    if (node.nodeName === 'BR') {
      if (!followed) trailingBreaks.add(node);
      return true;
    }
    if (node.nodeType !== 1) return followed;
    const children = node.childNodes;
    for (let index = children.length - 1; index >= 0; index--) {
      const child = children[index];
      if (BLOCKS.has(child.nodeName)) {
        findTrailingBreaks(child, false);
        followed = false;
      } else followed = findTrailingBreaks(child, followed);
    }
    return followed;
  }
  findTrailingBreaks(editor, false);
  function point(node, offset) {
    if (!positions.has(text.length)) positions.set(text.length, { node, offset });
  }
  function visit(node) {
    if (node.nodeType === 3) {
      const start = text.length;
      boundaries.set(node, start);
      text += node.data.replace(/\u00a0/g, ' ');
      if (text.length > start) {
        lastWasText = true;
        textNodes.push({ start, end: text.length, node });
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const offsets = [];
    boundaries.set(node, offsets);
    const children = node.childNodes;
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      const previous = children[index - 1];
      if (previous && (BLOCKS.has(child.nodeName) || BLOCKS.has(previous.nodeName))) {
        text += '\n';
        lastWasText = false;
      }
      offsets.push(text.length);
      point(node, index);
      if (child.nodeName === 'BR') {
        lastWasText = false;
        boundaries.set(child, [text.length]);
        if (!trailingBreaks.has(child)) text += '\n';
      } else visit(child);
    }
    offsets.push(text.length);
    point(node, children.length);
  }
  visit(editor);
  // 预保留空白模式下，Chromium 会用一个换行字符维持末行的光标位置。
  if (lastWasText && text.endsWith('\n')) text = text.slice(0, -1);
  return { text, boundaries, positions, textNodes };
}

export function readEditorText(editor) {
  return editorContents(editor).text;
}

export function getSelectionOffsets(editor) {
  const selection = editor.ownerDocument.getSelection();
  if (!selection?.rangeCount || !editor.contains(selection.anchorNode)
      || !editor.contains(selection.focusNode)) return null;
  const { text, boundaries } = editorContents(editor);
  function offsetAt(node, offset) {
    const start = boundaries.get(node);
    const index = typeof start === 'number' ? start + offset : start?.[offset];
    return index === undefined ? undefined : Math.min(index, text.length);
  }
  const anchor = offsetAt(selection.anchorNode, selection.anchorOffset);
  const focus = offsetAt(selection.focusNode, selection.focusOffset);
  if (anchor === undefined || focus === undefined) return null;
  return { start: Math.min(anchor, focus), end: Math.max(anchor, focus), backward: anchor > focus };
}

export function setSelectionOffsets(editor, start, end = start, backward = false) {
  const selection = editor.ownerDocument.getSelection();
  if (!selection) return;
  const { text, positions, textNodes } = editorContents(editor);
  function positionAt(offset) {
    const index = bound(offset, text.length);
    const part = textNodes.find(entry => index >= entry.start && index <= entry.end);
    return part ? { node: part.node, offset: index - part.start } : positions.get(index);
  }
  const anchor = positionAt(backward ? end : start);
  const focus = positionAt(backward ? start : end);
  if (anchor && focus) selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
}
