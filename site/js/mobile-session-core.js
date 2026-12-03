/* 手机编辑会话内核：纯数据 + 副作用描述符，不碰 DOM。
   桌面壳不需要这层——只有手机端把键盘/IME/选区/工具栏耦合在一个会话里。
   输入：当前 doc + 焦点/选区 + 动作。
   输出：{ effects: [...] }，由适配器把每个 effect 翻译成 DOM 操作。
   副作用描述符：
     { kind: 'focus', id, start, end }        聚焦并设置选区
     { kind: 'render' }                       整篇重绘
     { kind: 'paint-row', id }                只重绘一行
     { kind: 'touch' }                        标脏触发 save
     { kind: 'title', name }                  同步 document.title
    { kind: 'update-ui', patch }             改 ui.m* 字段
*/

import * as model from './model.js';
import {
  splitRichText, updateRichText,
} from './rich-text.js';

const HISTORY_LIMIT = 30;
const GROUP_TIMEOUT_MS = 850;

/** 一份干净的会话状态：不引用任何 DOM 节点 */
export function createSessionState() {
  return {
    histories: new Map(),          // docId -> { undo, redo, group }
    compositionLineId: null,       // compositionstart 时所在行，用于 end 时确认仍在同一行
    pasteText: null,               // 待粘贴的原文，等用户在面板里选
  };
}

/** 每个文档独立的撤销栈 */
function history(state, docId) {
  if (!docId) return null;
  if (!state.histories.has(docId)) state.histories.set(docId, { undo: [], redo: [], group: null });
  return state.histories.get(docId);
}

function snapshot(doc, focus) {
  return {
    name: doc.name,
    rows: structuredClone(doc.outline),
    id: focus.id,
    selection: focus.selection ? { ...focus.selection } : null,
  };
}

/** 记一次撤销点；同一 group 在 850ms 内合并 */
function record(state, doc, focus, group = null) {
  const h = history(state, doc.id);
  if (!h) return;
  if (!group || group !== h.group?.name || Date.now() - h.group.time > GROUP_TIMEOUT_MS) {
    h.undo.push(snapshot(doc, focus));
    if (h.undo.length > HISTORY_LIMIT) h.undo.shift();
  }
  h.group = group ? { name: group, time: Date.now() } : null;
  h.redo.length = 0;
}

/** 焦点上下文：调用方负责提供；内核不知道 DOM 焦点在哪 */
export function makeFocus({ id = null, start = null, end = null } = {}) {
  return {
    id,
    selection: (Number.isInteger(start) && Number.isInteger(end)) ? { id, start, end } : null,
  };
}

/** 构造效果串 */
function fx(...effects) {
  return { effects: effects.filter(Boolean) };
}

const touch = () => ({ kind: 'touch' });
const render = () => ({ kind: 'render' });
const paintRow = (id) => ({ kind: 'paint-row', id });
const updateUi = (patch) => ({ kind: 'update-ui', patch });
const focusFx = (id, start, end = start) => ({ kind: 'focus', id, start, end });

/** 找到当前焦点对应的行；找不到返回 null */
function activeEntry(doc, focus) {
  const id = focus.id;
  if (!id || id === 'title') return null;
  const index = doc.outline.findIndex((n) => n.id === id);
  if (index < 0) return null;
  return { rows: doc.outline, index, node: doc.outline[index] };
}

/** 选区退化为光标位置 */
function caretOf(focus, fallback) {
  const s = focus.selection;
  return s ? s.end : fallback;
}

function pasteTextAt(state, doc, focus, rawText) {
  const entry = activeEntry(doc, focus);
  if (!entry) return fx();
  const { node } = entry;
  const range = focus.selection || { start: node.text.length, end: node.text.length };
  const text = model.normalizePasteText(rawText);
  record(state, doc, focus);
  const next = node.text.slice(0, range.start) + text + node.text.slice(range.end);
  updateRichText(node, next, { start: range.start, end: range.end });
  const at = range.start + text.length;
  return fx(touch(), focusFx(node.id, at), render());
}

function pasteTopicsAt(state, doc, focus, rawText) {
  const entry = activeEntry(doc, focus);
  if (!entry) return fx();
  const topics = model.parsePastedTopics(model.normalizePasteText(rawText));
  if (topics.length <= 1) return fx();
  record(state, doc, focus);
  const last = model.insertPastedTopics(doc.outline, entry.index, topics);
  return fx(touch(), updateUi({ mLine: last.id }), focusFx(last.id, 0), render());
}

/**
 * 派发动作。
 * @param {object} state  createSessionState() 出来的对象（可变）
 * @param {object} doc    当前文档（含 outline），可变；null 表示没打开
 * @param {object} focus  makeFocus() 出来的对象
 * @param {object} action { type, ... }
 * @returns { effects: [...] }
 */
export function dispatch(state, doc, focus, action) {
  if (action.type === 'reset') {
    state.histories = new Map();
    state.compositionLineId = null;
    state.pasteText = null;
    return fx();
  }

  if (action.type === 'composition-start') {
    state.compositionLineId = focus.id;
    return fx();
  }

  if (action.type === 'composition-end') {
    const sameLine = state.compositionLineId === focus.id;
    state.compositionLineId = null;
    return { effects: [], flushInput: sameLine };
  }

  if (!doc) return fx();

  switch (action.type) {
    case 'input-title': {
      record(state, doc, focus, action.group || null);
      const name = String(action.text || '').replace(/\s*\n\s*/g, ' ') || '无标题';
      doc.name = name;
      return fx(touch(), { kind: 'title', name });
    }

    case 'input-line': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      record(state, doc, focus, action.group || null);
      updateRichText(entry.node, String(action.text ?? ''));
      return fx(touch());
    }

    case 'split': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      record(state, doc, focus);
      const { rows, index, node } = entry;
      const text = node.text || '';
      const from = focus.selection?.start ?? text.length;
      const till = focus.selection?.end ?? text.length;
      if (from === 0 && till === 0) {
        const before = model.insertBefore(rows, index, node.level);
        return fx(touch(), focusFx(before.id, 0), updateUi({ mLine: before.id }), render());
      }
      if (till >= text.length) {
        const after = model.insertTopic(rows, index, 'sibling');
        return fx(touch(), focusFx(after.id, 0), updateUi({ mLine: after.id }), render());
      }
      const next = model.splitTopic(rows, index);
      splitRichText(node, next, from, till);
      return fx(touch(), focusFx(next.id, 0), updateUi({ mLine: next.id }), render());
    }

    case 'add': {
      record(state, doc, focus);
      const entry = activeEntry(doc, focus);
      const item = model.insertTopic(doc.outline, entry?.index ?? -1, action.mode || 'sibling');
      return fx(touch(), focusFx(item.id, 0), updateUi({ mLine: item.id }), render());
    }

    case 'remove': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      // 能不能删由 model 判定（model.removeAt 内部已有 length<=1 守卫）
      if (doc.outline.length <= 1) return fx();
      record(state, doc, focus);
      const nextId = model.removeAt(doc.outline, entry.index);
      return fx(touch(), updateUi({ mLine: nextId }), focusFx(nextId, 0), render());
    }

    case 'indent': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      if (!model.canIndent(doc.outline, entry.index)) return fx();
      record(state, doc, focus);
      const id = model.setIndent(doc.outline, entry.index, 1);
      return fx(touch(), focusFx(id, focus.selection?.start ?? 0, focus.selection?.end ?? 0), render());
    }

    case 'outdent': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      if (entry.node.level === 0) return fx();
      record(state, doc, focus);
      const id = model.setIndent(doc.outline, entry.index, -1);
      return fx(touch(), focusFx(id, focus.selection?.start ?? 0, focus.selection?.end ?? 0), render());
    }

    case 'toggle-todo': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      record(state, doc, focus);
      model.toggleTopicTodo(entry.node);
      return fx(touch(), render());
    }

    case 'toggle-done':
    case 'fold': {
      const node = doc.outline[action.index];
      if (!node) return fx();
      record(state, doc, focus);
      if (action.type === 'fold') model.toggleFold(node);
      else node.done = !node.done;
      const visible = model.visibleRows(doc.outline);
      const stillVisible = visible.some(({ n }) => n.id === focus.id);
      const targetId = stillVisible ? focus.id : node.id;
      return fx(touch(), updateUi({ mLine: targetId }), focusFx(targetId, 0), render());
    }

    case 'apply-style': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      record(state, doc, focus);
      model.setTopicStyle(entry.node, action.value);
      return fx(touch(), focusFx(entry.node.id, focus.selection?.start ?? 0, focus.selection?.end ?? 0), render());
    }

    case 'apply-line-fmt': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      record(state, doc, focus);
      const { node } = entry;
      const range = focus.selection;
      const hasSelection = !!range && range.start !== range.end;
      const caret = range?.end ?? (node.text?.length ?? 0);
      model.applyTopicFormat(node, action.key, action.value, range);
      return fx(touch(), paintRow(node.id), focusFx(node.id, hasSelection ? range.start : caret, hasSelection ? range.end : caret));
    }

    case 'move': {
      const entry = activeEntry(doc, focus);
      if (!entry) return fx();
      const dir = action.direction;
      if (!model.canMoveBlock(doc.outline, entry.index, dir)) return fx();
      record(state, doc, focus);
      model.moveBlock(doc.outline, entry.index, dir);
      return fx(touch(), focusFx(entry.node.id, focus.selection?.start ?? 0, focus.selection?.end ?? 0), render());
    }

    case 'collapse-to-level': {
      record(state, doc, focus);
      model.collapseToLevel(doc.outline, action.level);
      const visible = new Set(model.visibleRows(doc.outline).map(({ n }) => n.id));
      let targetId = focus.id;
      if (targetId && !visible.has(targetId)) {
        const idx = doc.outline.findIndex((r) => r.id === targetId);
        for (let i = idx; i >= 0; i--) {
          if (visible.has(doc.outline[i].id)) { targetId = doc.outline[i].id; break; }
        }
        if (!visible.has(targetId)) targetId = model.visibleRows(doc.outline)[0]?.n.id ?? null;
      }
      return fx(touch(), updateUi({ mLine: targetId }), render());
    }

    case 'undo':
    case 'redo': {
      const h = history(state, doc.id);
      if (!h || !h[action.type === 'undo' ? 'undo' : 'redo']?.length) return fx();
      h.group = null;
      const dir = action.type === 'undo' ? 'undo' : 'redo';
      const opposite = dir === 'undo' ? 'redo' : 'undo';
      h[opposite].push(snapshot(doc, focus));
      const previous = h[dir].pop();
      doc.name = previous.name;
      doc.outline = previous.rows;
      return fx(
        touch(),
        updateUi({ mLine: previous.id }),
        focusFx(previous.id, previous.selection?.start ?? 0, previous.selection?.end ?? 0),
        render(),
      );
    }

    case 'paste': {
      const text = model.normalizePasteText(action.text);
      if (model.parsePastedTopics(text).length > 1) {
        state.pasteText = text;
        return fx({ kind: 'paste-panel' });
      }
      return pasteTextAt(state, doc, focus, text);
    }

    case 'paste-choice': {
      const text = state.pasteText;
      state.pasteText = null;
      if (!text) return fx();
      return action.mode === 'topics'
        ? pasteTopicsAt(state, doc, focus, text)
        : pasteTextAt(state, doc, focus, text);
    }

    case 'paste-cancel':
      state.pasteText = null;
      return fx();

    case 'paste-text':
      return pasteTextAt(state, doc, focus, action.text);

    case 'paste-as-topics':
      return pasteTopicsAt(state, doc, focus, action.text);

    default:
      return fx();
  }
}

/** 历史可读标记（供工具栏按钮 disabled） */
export function historyFlags(state, docId) {
  const h = state.histories.get(docId);
  return { undo: !!h?.undo.length, redo: !!h?.redo.length };
}
