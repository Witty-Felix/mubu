import * as model from './model.js';
import { readText } from './util.js';
import { outlineHTML, fixGuides } from './views/outline.js';
import {
  TOGGLE_KEYS, getSelectionOffsets, setSelectionOffsets, readEditorText, updateRichText,
  applyInlineFormat, inlineFormatValue, splitRichText,
} from './rich-text.js';

function inlineValue(node, range, key) {
  if (!range || range.start === range.end) return node.fmt?.[key] ?? node[key];
  return inlineFormatValue(node, range.start, range.end, key);
}

const lineSelector = '.mi-ol .tx';
const editorSelector = '.mi-title, .mi-ol .tx, .mi-ol .tx-desc';
const historyLimit = 30;
/* 输入法确认候选后，浏览器可能紧接着发一个 isComposing=false 的回车 */
const imeGuardMs = 120;

function matchingTopics(outline, title, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits = [];
  const scan = (raw, id, field) => {
    const text = (raw || '').toLowerCase();
    for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) {
      hits.push({ id, field, start: i, end: i + needle.length });
    }
  };
  scan(title, '__title', 'title');
  for (const node of outline) {
    scan(node.text, node.id, 'text');
    scan(node.desc, node.id, 'desc');
  }
  return hits;
}

export function createMobileEditor({ root, ui, current, render, touch, toast }) {
  const histories = new Map();
  let composing = false;
  let compositionElement = null;
  let inputEdit = null;
  let pending = null;
  let pasteText = null;
  let cachedSelection = null;
  let scrollBack = null;
  let lastComposedAt = 0;
  let viewportFrame = 0;

  const body = () => root.querySelector('.mi-doc-body');
  const outline = () => root.querySelector('.mi-ol');
  const lines = () => [...root.querySelectorAll(lineSelector)];
  const lineId = (element) => element?.closest('.ln')?.dataset.nid;
  const byId = (id) => lines().find((element) => lineId(element) === id);
  const active = () => {
    const rows = current()?.outline;
    const index = rows?.findIndex((node) => node.id === ui.mLine) ?? -1;
    return index < 0 ? null : { rows, index, node: rows[index] };
  };

  function history() {
    const id = current()?.id;
    if (!id) return null;
    if (!histories.has(id)) histories.set(id, { undo: [], redo: [], group: null });
    return histories.get(id);
  }

  function refreshHistory() {
    const h = history();
    ui.mHistory = { undo: !!h?.undo.length, redo: !!h?.redo.length };
    root.querySelectorAll('[data-act="m-history"]').forEach((button) => {
      button.disabled = !ui.mHistory[button.dataset.dir];
    });
  }

  function selection() {
    const element = byId(ui.mLine);
    const range = element && getSelectionOffsets(element);
    return range ? { id: ui.mLine, ...range } : cachedSelection?.id === ui.mLine ? cachedSelection : null;
  }

  function snapshot() {
    const { name, outline: rows } = current();
    return { name, rows: structuredClone(rows), id: ui.mLine, selection: selection() };
  }

  function record(group = null) {
    const h = history();
    if (!h) return;
    if (!group || group !== h.group?.name || Date.now() - h.group.time > 850) {
      h.undo.push(snapshot());
      if (h.undo.length > historyLimit) h.undo.shift();
    }
    h.group = group ? { name: group, time: Date.now() } : null;
    h.redo.length = 0;
    refreshHistory();
  }

  function finishMutation(id, range) {
    const doc = current();
    if (!doc) return;
    touch(doc.id);
    ui.mPanel = null;
    if (id && ui.mEditing) {
      const node = doc.outline.find((item) => item.id === id);
      const end = node?.text?.length || 0;
      pending = { id, start: range?.start ?? end, end: range?.end ?? end };
    }
    render();
  }

  function travel(direction) {
    const h = history();
    const doc = current();
    if (!h || !doc || !h[direction]?.length) return;
    h.group = null;
    h[direction === 'undo' ? 'redo' : 'undo'].push(snapshot());
    const previous = h[direction].pop();
    doc.name = previous.name;
    doc.outline = previous.rows;
    ui.mLine = previous.id;
    cachedSelection = previous.selection;
    finishMutation(previous.id, previous.selection);
  }

  function refreshActive() {
    const entry = active();
    const range = selection();
    const node = entry?.node;
    const nextActive = ui.mEditing ? byId(ui.mLine)?.closest('.ln') : null;
    const previousActive = outline()?.querySelector('.m-active');
    if (previousActive !== nextActive) {
      previousActive?.classList.remove('m-active');
      nextActive?.classList.add('m-active');
    }
    for (const button of root.querySelectorAll('[data-act="m-fmt"]')) {
      const on = !!node && !!inlineValue(node, range, button.dataset.f);
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
      button.disabled = !node;
    }
    for (const button of root.querySelectorAll('[data-act="m-indent"], [data-act="m-outdent"], [data-act="m-mark"], [data-act="m-color"], [data-act="m-style"], [data-act="m-todo"], [data-act="m-del"], [data-act="m-node-tools"]')) {
      const act = button.dataset.act;
      let disabled = !node;
      if (node && act === 'm-outdent') disabled = node.level === 0;
      if (node && act === 'm-indent') disabled = !model.canIndent(entry.rows, entry.index);
      if (node && act === 'm-del') disabled = entry.rows.length <= 1;
      button.disabled = disabled;
      if (act === 'm-todo') button.setAttribute('aria-pressed', String(!!node?.todo));
    }
    syncPanel(node, range);
  }

  /** 面板打开时，切行或换选区要跟着回显，不能停在上一行的值 */
  function syncPanel(node, range) {
    if (!ui.mPanel) return;
    if (ui.mPanel === 'color' || ui.mPanel === 'mark') {
      const key = ui.mPanel;
      const current = node ? inlineValue(node, range, key) || '' : '';
      for (const button of root.querySelectorAll(`[data-act="m-select-${key}"]`)) {
        button.setAttribute('aria-pressed', String((button.dataset.v || '') === current));
      }
    }
    if (ui.mPanel === 'style') {
      const value = node?.style ?? 3;
      for (const button of root.querySelectorAll('[data-act="m-select-style"]')) {
        button.setAttribute('aria-pressed', String(Number(button.dataset.v) === value));
      }
    }
  }

  function start(id, range = null) {
    if (composing) return;
    if (!ui.mEditing) scrollBack = body()?.scrollTop ?? 0;
    const target = id || ui.mLine || lineId(lines()[0]);
    ui.mEditing = true;
    ui.mFind = null;
    ui.mLine = target === 'title' ? null : target;
    const node = current()?.outline.find((row) => row.id === target);
    const end = node?.text?.length || 0;
    pending = { id: target || 'title', start: range?.start ?? end, end: range?.end ?? end };
    render();
  }

  function done() {
    if (composing) return;
    ui.mEditing = false;
    ui.mPanel = null;
    cachedSelection = null;
    document.activeElement?.blur();
    render();
    const scroller = body();
    if (scroller && scrollBack != null) scroller.scrollTop = scrollBack;
    scrollBack = null;
  }

  function add(mode) {
    const doc = current();
    if (!doc) return;
    record();
    const entry = active();
    const item = model.insertTopic(doc.outline, entry?.index ?? -1, mode);
    ui.mEditing = true;
    ui.mLine = item.id;
    finishMutation(item.id);
  }

  function split() {
    const entry = active();
    if (!entry) return;
    record();
    const { rows, index, node } = entry;
    const range = selection();
    const text = node.text || '';
    const from = range ? range.start : text.length;
    const till = range ? range.end : text.length;

    // 行首回车：在当前行之前插一条同级空行，原有子树仍属于当前行
    if (from === 0 && till === 0) {
      const before = model.insertBefore(rows, index, node.level);
      ui.mLine = before.id;
      finishMutation(before.id, { start: 0, end: 0 });
      return;
    }
    // 行尾回车：接在整块之后，避免空行把原有子树吞过去
    if (till >= text.length) {
      const after = model.insertTopic(rows, index, 'sibling');
      ui.mLine = after.id;
      finishMutation(after.id, { start: 0, end: 0 });
      return;
    }
    const next = model.splitTopic(rows, index);
    splitRichText(node, next, from, till);
    ui.mLine = next.id;
    finishMutation(next.id, { start: 0, end: 0 });
  }

  function applyStyle(property, value) {
    const entry = active();
    if (!entry) return;
    const range = selection();
    record();
    if (property === 'style') model.setTopicStyle(entry.node, value);
    else if (range && range.start !== range.end) applyInlineFormat(entry.node, range.start, range.end, property, value);
    else model.setTopicFormat(entry.node, property, value);
    finishMutation(entry.node.id, range);
  }

  function changeStructure(act) {
    const entry = active();
    if (!entry) return;
    const { rows, index, node } = entry;
    const range = selection();
    if (act === 'm-del' && rows.length <= 1) return;
    record();
    if (act === 'm-del') {
      const next = model.removeAt(rows, index);
      ui.mLine = next;
      finishMutation(next);
    } else {
      if (act === 'm-todo') model.toggleTopicTodo(node);
      else model.setIndent(rows, index, act === 'm-indent' ? 1 : -1);
      finishMutation(node.id, range);
    }
  }

  function openPanel(panel) {
    cachedSelection = selection();
    ui.mPanel = ui.mPanel === panel ? null : panel;
    if (ui.mEditing && cachedSelection) pending = cachedSelection;
    render();
  }

  function paintFind() {
    const state = ui.mFind;
    const el = root.querySelector('#mDocFind');
    const status = root.querySelector('[data-m-find-status]');
    if (!state || !el) {
      globalThis.CSS?.highlights?.delete('mubu-find');
      globalThis.CSS?.highlights?.delete('mubu-find-current');
      return;
    }
    if (status) status.textContent = state.count ? `${state.index + 1} / ${state.count}` : '0 / 0';
    root.querySelectorAll('[data-act="m-find-step"]').forEach((btn) => { btn.disabled = !state.count; });
    const selected = state.matches[state.index];
    const map = new Map(lines().map((line) => [lineId(line), line]));
    const target = (hit) => {
      if (!hit) return null;
      if (hit.id === '__title') return root.querySelector('.mi-title');
      const line = map.get(hit.id);
      return hit.field === 'desc' ? line?.closest('.ln')?.querySelector('.tx-desc') : line;
    };
    for (const line of map.values()) line.closest('.ln').classList.remove('m-find-current');
    const highlights = globalThis.CSS?.highlights;
    if (highlights && globalThis.Highlight) {
      highlights.delete('mubu-find');
      highlights.delete('mubu-find-current');
      const ranges = [];
      let currentRange = null;
      for (const hit of state.matches) {
        const tx = target(hit);
        if (!tx) continue;
        const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
        let part, offset = 0, start, end;
        while ((part = walker.nextNode())) {
          const after = offset + part.length;
          if (!start && hit.start < after) start = [part, hit.start - offset];
          if (hit.end <= after) { end = [part, hit.end - offset]; break; }
          offset = after;
        }
        if (start && end) {
          const range = document.createRange();
          range.setStart(...start);
          range.setEnd(...end);
          if (hit === selected) currentRange = range;
          else ranges.push(range);
        }
      }
      highlights.set('mubu-find', new Highlight(...ranges.slice(0, 1000)));
      if (currentRange) highlights.set('mubu-find-current', new Highlight(currentRange));
    }
    const selectedEl = target(selected);
    const line = selectedEl?.closest?.('.ln');
    if (line) line.classList.add('m-find-current');
    if (selectedEl) {
      const scroller = body();
      if (scroller) {
        const box = selectedEl.getBoundingClientRect();
        const window = scroller.getBoundingClientRect();
        if (box.top < window.top || box.bottom > window.bottom) {
          scroller.scrollTop += box.top - window.top - window.height / 3;
        }
      }
    }
  }

  function updateFind(query, step = null) {
    const state = ui.mFind;
    const rows = current()?.outline || [];
    if (!state) return;
    if (step === null) {
      state.query = query;
      state.matches = matchingTopics(rows, current()?.name, query);
      state.count = state.matches.length;
      state.index = 0;
    } else if (state.count) {
      state.index = (state.index + step + state.count) % state.count;
    }
    const id = state.matches[state.index]?.id;
    const set = new Set();
    const index = rows.findIndex((row) => row.id === id);
    let depth = rows[index]?.level ?? 0;
    for (let i = index - 1; i >= 0 && depth > 0; i--) {
      if (rows[i].level < depth) {
        if (rows[i].collapsed) set.add(rows[i].id);
        depth = rows[i].level;
      }
    }
    const previous = state.reveal || new Set();
    if (set.size !== previous.size || [...set].some((key) => !previous.has(key))) {
      state.reveal = set;
      // 局部刷新大纲，查找框保留焦点与选区。
      const old = outline();
      if (old) old.outerHTML = outlineHTML(rows, { cls: 'mi-ol', editable: false, mobile: true, reveal: set });
      fixGuides(root);
    }
    paintFind();
  }

  function viewport() {
    cancelAnimationFrame(viewportFrame);
    viewportFrame = requestAnimationFrame(() => {
      const doc = root.querySelector('.mi--doc');
      const vv = window.visualViewport;
      if (!doc || !vv || !body() || vv.scale !== 1) return;
      // 只计算被软键盘顶掉的高度；提示条等占位交给 flex 布局，别用绝对高度盖掉
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      doc.style.setProperty('--mi-keyboard-inset', `${inset}px`);
      const element = document.activeElement;
      if (!element?.matches(editorSelector) || !ui.mEditing) return;
      const selected = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0).getBoundingClientRect() : null;
      const caret = selected?.height ? selected : element.getBoundingClientRect();
      const scroller = body();
      const bounds = scroller.getBoundingClientRect();
      if (caret.bottom > bounds.bottom - 10) scroller.scrollTop += caret.bottom - bounds.bottom + 10;
      if (caret.top < bounds.top + 10) scroller.scrollTop -= bounds.top - caret.top + 10;
    });
  }

  window.visualViewport?.addEventListener('resize', viewport);
  window.visualViewport?.addEventListener('scroll', viewport);

  function mount() {
    if (!body()) {
      globalThis.CSS?.highlights?.delete('mubu-find');
      globalThis.CSS?.highlights?.delete('mubu-find-current');
      return;
    }
    if (pending) {
      const { id, start: from, end } = pending;
      pending = null;
      const el = id === 'title' ? root.querySelector('.mi-title') : byId(id);
      if (el) {
        el.focus({ preventScroll: true });
        setSelectionOffsets(el, from, end);
        cachedSelection = id === 'title' ? null : { id, start: from, end };
      }
    }
    refreshHistory();
    refreshActive();
    paintFind();
    viewport();
  }

  function reset() {
    ui.mEditing = false;
    ui.mLine = null;
    ui.mFind = null;
    ui.mPanel = null;
    ui.mHistory = { undo: false, redo: false };
    pending = null;
    cachedSelection = null;
    pasteText = null;
    composing = false;
    compositionElement = null;
  }

  function click(e, button) {
    if (!body() || e.target.closest('[data-act]') !== button) return false;
    if (!button) {
      // 阅读态只读：点正文不抢焦点，留出选词复制的余地；进编辑走顶栏「编辑」
      return false;
    }
    const act = button.dataset.act;
    if (composing && (act.startsWith('m-') || act === 'fold' || act === 'toggle-done')) return true;
    switch (act) {
      case 'm-edit': start(); return true;
      case 'm-blur': done(); return true;
      case 'm-history': travel(button.dataset.dir); return true;
      case 'm-fmt': {
        const key = button.dataset.f;
        if (TOGGLE_KEYS.includes(key) && active()) applyStyle(key, !inlineValue(active().node, selection(), key));
        return true;
      }
      case 'm-color': case 'm-mark': case 'm-style': openPanel(act.slice(2)); return true;
      case 'm-select-color': case 'm-select-mark': applyStyle(act.slice(9), button.dataset.v || ''); return true;
      case 'm-select-style': applyStyle('style', Number(button.dataset.v)); return true;
      case 'm-indent': case 'm-outdent': case 'm-todo': case 'm-del': changeStructure(act); return true;
      case 'm-add-menu': openPanel('add'); return true;
      case 'm-node-tools': openPanel('node'); return true;
      case 'm-levels': openPanel('level'); return true;
      case 'm-panel-close': {
        if (ui.mPanel === 'paste') pasteText = null;
        openPanel(ui.mPanel);
        return true;
      }
      case 'm-insert': add(button.dataset.mode); return true;
      case 'm-paste-choice': {
        const text = pasteText;
        pasteText = null;
        if (text) applyPaste(text, button.dataset.mode === 'topics');
        return true;
      }
      case 'm-move': {
        const entry = active();
        if (entry && model.canMoveBlock(entry.rows, entry.index, Number(button.dataset.d))) {
          const range = selection();
          record();
          model.moveBlock(entry.rows, entry.index, Number(button.dataset.d));
          finishMutation(entry.node.id, range);
        }
        return true;
      }
      case 'm-level-set': {
        const rows = current().outline;
        record();
        model.collapseToLevel(rows, Number(button.dataset.v));
        const visible = new Set(model.visibleRows(rows).map(({ n }) => n.id));
        if (ui.mLine && !visible.has(ui.mLine)) {
          const index = rows.findIndex((row) => row.id === ui.mLine);
          for (let i = index; i >= 0; i--) {
            if (visible.has(rows[i].id)) { ui.mLine = rows[i].id; break; }
          }
          if (!visible.has(ui.mLine)) ui.mLine = model.visibleRows(rows)[0]?.n.id ?? null;
        }
        finishMutation(ui.mLine, null);
        return true;
      }
      case 'fold': case 'toggle-done': {
        const node = current()?.outline[Number(button.dataset.i)];
        if (!node) return true;
        const range = selection();
        record();
        if (act === 'fold') node.collapsed = !node.collapsed;
        else node.done = !node.done;
        const target = model.visibleRows(current().outline).some(({ n }) => n.id === ui.mLine) ? ui.mLine : node.id;
        ui.mLine = target;
        finishMutation(target, target === range?.id ? range : null);
        return true;
      }
      case 'm-find-open': {
        const editBack = ui.mEditing;
        ui.mEditing = false;
        ui.mPanel = null;
        ui.mFind = { query: '', count: 0, index: 0, matches: [], reveal: new Set(), editBack };
        render();
        root.querySelector('#mDocFind')?.focus({ preventScroll: true });
        return true;
      }
      case 'm-find-close': {
        const editBack = !!ui.mFind?.editBack;
        ui.mFind = null;
        ui.mEditing = editBack;
        render();
        return true;
      }
      case 'm-find-step': updateFind(ui.mFind?.query, Number(button.dataset.d)); return true;
      default: return false;
    }
  }

  function composition(e) {
    if (!e.target.matches?.(editorSelector) || !body()) return false;
    if (e.type === 'compositionstart') {
      composing = true;
      compositionElement = e.target;
      record();
    } else {
      composing = false;
      lastComposedAt = Date.now();
      if (compositionElement === e.target) input(e);
      compositionElement = null;
      viewport();
    }
    return true;
  }

  function beforeInput(e) {
    if (!body() || !e.target.matches?.(editorSelector)) return;
    if (composing || e.isComposing || Date.now() - lastComposedAt < imeGuardMs) return;
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      travel(e.inputType === 'historyUndo' ? 'undo' : 'redo');
      return;
    }
    if (e.inputType === 'insertParagraph' || (e.target.matches('.mi-title') && e.inputType === 'insertLineBreak')) {
      e.preventDefault();
      if (e.target.matches('.mi-title')) start(lineId(lines()[0]));
      else if (e.target.matches(lineSelector)) split();
      return;
    }
    record(`${lineId(e.target) || 'title'}:${e.inputType || 'input'}`);
  }

  function input(e) {
    if (!body()) return false;
    const element = e.target;
    if (element.id === 'mDocFind') {
      if (!e.isComposing) updateFind(element.value);
      return true;
    }
    if (!element.matches?.(editorSelector)) return false;
    if (composing || e.isComposing) return true;
    const doc = current();
    if (!doc) return true;
    const text = readText(element);
    if (element.matches('.mi-title')) {
      doc.name = text.replace(/\s*\n\s*/g, ' ') || '无标题';
      document.title = `${doc.name} · 幕布`;
    } else {
      const node = doc.outline.find((row) => row.id === lineId(element));
      if (!node) return true;
      if (element.matches('.tx-desc')) node.desc = text;
      else updateRichText(node, text);
    }
    touch(doc.id);
    viewport();
    return true;
  }

  function keydown(e) {
    if (!body()) return false;
    if (e.isComposing || e.keyCode === 229 || composing) return true;
    // 部分安卓输入法在 compositionend 之后才把确认候选的回车送上来
    if (e.key === 'Enter' && Date.now() - lastComposedAt < imeGuardMs) { e.preventDefault(); return true; }
    const key = e.key.toLowerCase();
    if (e.target.id === 'mDocFind') {
      if (key === 'enter') { e.preventDefault(); updateFind(ui.mFind?.query, e.shiftKey ? -1 : 1); }
      if (key === 'escape') { e.preventDefault(); const editBack = !!ui.mFind?.editBack; ui.mFind = null; ui.mEditing = editBack; render(); }
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      travel(e.shiftKey ? 'redo' : 'undo');
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'y') {
      e.preventDefault(); travel('redo'); return true;
    }
    if (key === 'escape' && ui.mPanel) { e.preventDefault(); openPanel(ui.mPanel); return true; }
    if (!e.target.matches?.(editorSelector)) return false;
    if (key === 'enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.target.matches('.mi-title')) start(lineId(lines()[0]));
      else if (e.target.matches(lineSelector)) split();
      return true;
    }
    if (key === 'tab' && e.target.matches(lineSelector)) {
      e.preventDefault(); changeStructure(e.shiftKey ? 'm-outdent' : 'm-indent'); return true;
    }
    if (key === 'backspace' && e.target.matches(lineSelector) && !readText(e.target)) {
      e.preventDefault();
      changeStructure('m-del');
      return true;
    }
    return true;
  }

  function applyPaste(text, asTopics = false) {
    const entry = active();
    if (!entry) return;
    const { rows, index, node } = entry;
    const range = selection() || { start: node.text.length, end: node.text.length };
    const topics = asTopics ? model.parsePastedTopics(text) : [];
    record();
    if (topics.length > 1) {
      const last = model.insertPastedTopics(rows, index, topics);
      ui.mLine = last.id;
      finishMutation(last.id);
      return;
    }
    const next = node.text.slice(0, range.start) + text + node.text.slice(range.end);
    updateRichText(node, next, { start: range.start, end: range.end });
    const at = range.start + text.length;
    finishMutation(node.id, { start: at, end: at });
  }

  function paste(e) {
    if (!body() || !e.target.matches?.(editorSelector) || composing) return;
    const text = e.clipboardData?.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    if (!e.target.matches(lineSelector)) {
      document.execCommand('insertText', false, e.target.matches('.mi-title') ? text.replace(/[\r\n]+/g, ' ') : text);
      return;
    }
    if (model.parsePastedTopics(text).length > 1) {
      pasteText = text.replace(/\r\n?/g, '\n');
      openPanel('paste');
    } else applyPaste(text);
  }

  function focus(e) {
    if (!body() || !e.target.matches?.(editorSelector)) return;
    ui.mLine = lineId(e.target) || null;
    if (cachedSelection?.id !== ui.mLine) cachedSelection = null;
    refreshActive();
    viewport();
  }

  function selectionChanged() {
    const element = document.activeElement;
    if (!body() || !element?.matches(lineSelector)) return;
    const range = getSelectionOffsets(element);
    if (range) cachedSelection = { id: lineId(element), ...range };
    refreshActive();
    viewport();
  }

  function keepFocus(e) {
    if (!body() || !ui.mEditing) return;
    if (e.target.closest('.mi-fmt button, .mi-ops button, .mi-doc-panel button, .mi-bar [data-act="m-history"], .mi-ol .caret, .mi-ol .bul')) e.preventDefault();
  }

  return { mount, reset, click, composition, beforeInput, input, keydown, focus, selectionChanged, keepFocus, paste, refreshHistory };
}
