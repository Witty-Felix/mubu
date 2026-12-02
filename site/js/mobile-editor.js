import * as model from './model.js';
import { readText } from './util.js';
import { outlineHTML } from './views/outline.js';
import { DEFAULT_COLOR_SWATCH, DEFAULT_MARK_SWATCH } from './constants.js';
import {
  TOGGLE_KEYS, getSelectionOffsets, setSelectionOffsets, updateRichText,
  applyInlineFormat, inlineFormatValue, splitRichText, renderRichText,
} from './rich-text.js';

function inlineValue(node, range, key) {
  if (!range || range.start === range.end) return node.fmt?.[key] ?? node[key];
  return inlineFormatValue(node, range.start, range.end, key);
}

  const lineSelector = '.mi-ol .tx';
  const editorSelector = '.mi-title, .mi-ol .tx, .mi-ol .tx-desc';
  /* 顶栏 / 工具栏 / 面板里的控件：点它们不算「离开正文」 */
  const chromeSelector = '.mi-bar, .mi-toolbar, .mi-doc-panel';
  const historyLimit = 30;
/* 输入法确认候选后，浏览器可能紧接着发一个 isComposing=false 的回车 */
const imeGuardMs = 120;
/* 小于这个数就不算键盘：地址栏、导航栏收起都会留下几十像素的残差 */
const kbMin = 120;
const toolbarHeight = 46;
/* 虚拟键盘 API 优先：让浏览器直接上报键盘遮挡高度（boundingRect / keyboard-inset env）。
   innerHeight−vv.height 反推在部分厂商浏览器上会把底部手势条也当成键盘，
   工具栏被抬得比键盘上沿还高，中间露出一截空白。不支持 API 的浏览器走老路。 */
const virtualKb = navigator.virtualKeyboard;
if (virtualKb) virtualKb.overlaysContent = true;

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
  let pending = null;
  let pasteText = null;
  let cachedSelection = null;
  let lastComposedAt = 0;
  let settleToken = 0;
  let settling = false;
  let kbPoll = 0;
  let kb = 0;
  let toolbarUp = false;
  let scrollFrame = 0;
  let pendingSel = null;
  let pendingUntil = 0;

  const body = () => root.querySelector('.mi-doc-body');
  const toolbar = () => root.querySelector('.mi-toolbar');
  const panelEl = () => root.querySelector('.mi-doc-panel');
  const outline = () => root.querySelector('.mi-ol');
  const lines = () => [...root.querySelectorAll(lineSelector)];
  const lineId = (element) => element?.closest('.ln')?.dataset.nid;
  const byId = (id) => lines().find((element) => lineId(element) === id);
  /** 以实际焦点为准：程序化聚焦不一定发 focusin，只认 ui.mLine 会停在上一行 */
  const focusId = () => {
    const element = document.activeElement;
    if (element?.matches?.(editorSelector) && body()?.contains(element)) return lineId(element) || 'title';
    return ui.mLine;
  };
  const active = () => {
    const rows = current()?.outline;
    const id = focusId();
    const index = rows?.findIndex((node) => node.id === id) ?? -1;
    return index < 0 ? null : { rows, index, node: rows[index] };
  };
  const activeElement = () => (focusId() === 'title' ? root.querySelector('.mi-title') : byId(focusId()));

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
    const id = focusId();
    const element = id === 'title' ? root.querySelector('.mi-title') : byId(id);
    const range = element && getSelectionOffsets(element);
    return range ? { id: id || 'title', ...range } : cachedSelection?.id === (id || 'title') ? cachedSelection : null;
  }

  function snapshot() {
    const { name, outline: rows } = current();
    return { name, rows: structuredClone(rows), id: focusId(), selection: selection() };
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

  /* ---------- 软键盘与工具栏 ---------- */
  function measureKb() {
    if (virtualKb) return Math.max(0, Math.round(virtualKb.boundingRect.height));
    const vv = window.visualViewport;
    if (!vv) return 0;
    return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  }

  /** 写 --mi-kb-js 兜底变量；支持 API 的浏览器上 :root 的 env 值优先于它 */
  function applyKb(next) {
    kb = next;
    document.documentElement.style.setProperty('--mi-kb-js', `${kb}px`);
  }

  /** 把地址栏、导航栏收起留下的几十像素残差抹平成 0 */
  const kbValue = () => (measureKb() < kbMin ? 0 : measureKb());

  function animateScroll(to, duration = 340) {
    cancelAnimationFrame(scrollFrame);
    const scroller = body();
    if (!scroller) return;
    const from = scroller.scrollTop;
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const target = Math.max(0, Math.min(max, to));
    if (duration < 16 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scroller.scrollTop = target;
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / duration);
      const ease = 1 - (1 - k) ** 3;
      scroller.scrollTop = from + (target - from) * ease;
      if (k < 1) scrollFrame = requestAnimationFrame(step);
    };
    scrollFrame = requestAnimationFrame(step);
  }

  /** 只在「被编辑的那一行会被挡住」时轻轻滚一点；绝不整体重排 */
  function reveal(animate = true) {
    const element = activeElement();
    const scroller = body();
    if (!element || !scroller) return;
    const panelHeight = panelEl()?.offsetHeight || 0;
    const covered = kb + (toolbarUp ? toolbarHeight : 0) + panelHeight;
    const bounds = scroller.getBoundingClientRect();
    const topEdge = bounds.top + 8;
    const bottomEdge = window.innerHeight - covered - 14;
    const box = element.getBoundingClientRect();
    let delta = 0;
    if (box.bottom > bottomEdge) delta = box.bottom - bottomEdge;
    else if (box.top < topEdge) delta = box.top - topEdge;
    if (!delta) return;
    animateScroll(scroller.scrollTop + delta, animate ? 340 : 0);
  }

  /** 等键盘落定再让工具栏浮上来：慢半拍是可控的，键盘速度不可控 */
  function showToolbar() {
    settling = true;
    const token = ++settleToken;
    const t0 = performance.now();
    let last = -1;
    let stable = 0;
    const tick = () => {
      if (token !== settleToken) return;
      const focused = document.activeElement;
      if (!focused?.matches?.(editorSelector) && !ui.mPanel) { hideToolbar(); return; }
      const value = kbValue();
      if (value === last) stable++;
      else { stable = 0; last = value; }
      const waited = performance.now() - t0;
      const settled = value > 0 ? stable >= 2 : waited >= 240;
      if (waited >= 100 && settled) { commitToolbar(); return; }
      if (waited > 1200) { commitToolbar(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function commitToolbar() {
    settling = false;
    const bar = toolbar();
    if (!bar) return;
    applyKb(kbValue());
    toolbarUp = true;
    ui.mEditing = true;
    bar.classList.add('up');
    setTimeout(() => { if (toolbarUp) reveal(true); }, 40);
    clearInterval(kbPoll);
    kbPoll = setInterval(syncKb, 150);
  }

  function hideToolbar() {
    settling = false;
    settleToken++;
    clearInterval(kbPoll);
    toolbarUp = false;
    ui.mEditing = false;
    toolbar()?.classList.remove('up');
    applyKb(0);
    /* 面板是固定定位的，不重绘会留在原地 */
    if (ui.mPanel) {
      ui.mPanel = null;
      render();
    }
  }

  function syncKb() {
    if (!toolbarUp) return;
    const focused = document.activeElement;
    if (!focused?.matches?.(editorSelector)) { hideToolbar(); return; }
    const next = kbValue();
    /* 安卓按返回键收键盘时输入框不会失焦：键盘没了工具栏就必须跟着收 */
    if (next === 0 && kb >= kbMin) { focused.blur?.(); hideToolbar(); return; }
    /* 高度没变也要校正视线：键盘稳定后就收手，被编辑的行可能停在工具栏下方 */
    const changed = next !== kb;
    if (changed) applyKb(next);
    reveal(changed || kb > 0);
  }

  window.visualViewport?.addEventListener('resize', syncKb);
  window.visualViewport?.addEventListener('scroll', syncKb);
  window.addEventListener('resize', syncKb);
  virtualKb?.addEventListener('geometrychange', syncKb);

  /* ---------- 渲染 ---------- */
  function finishMutation(id, range) {
    const doc = current();
    if (!doc) return;
    touch(doc.id);
    /* 焦点还在正文里才回填光标：否则点到折叠箭头也会被硬拉回某一行 */
    const focused = document.activeElement;
    const editing = toolbarUp || focused?.matches?.(editorSelector);
    if (id && editing) {
      const node = doc.outline.find((item) => item.id === id);
      const end = node?.text?.length || 0;
      pending = { id, start: range?.start ?? end, end: range?.end ?? end };
    }
    render();
  }

  /** 只重画一行的正文内容：整篇 render() 会换 DOM，手机上键盘会跟着收。
      内容仍走 rich-text 的同一个渲染函数，不另写一份模板。 */
  function paintRow(node) {
    const element = byId(node.id);
    if (!element) return false;
    element.innerHTML = renderRichText(node);
    const line = element.closest('.ln');
    line?.classList.toggle('done', !!node.done);
    if (line) line.dataset.style = String(node.style ?? 3);
    return true;
  }

  function placeCaret(id, start, end = start) {
    const element = id === 'title' ? root.querySelector('.mi-title') : byId(id);
    if (!element) return;
    element.focus({ preventScroll: true });
    setSelectionOffsets(element, start, end);
  }

  /** 改完格式把选区原样还回去：手机上重新拖一次选区太贵了 */
  function restoreAfterFormat(id, hasSelection, start, end, caret = start) {
    const put = () => {
      const element = id === 'title' ? root.querySelector('.mi-title') : byId(id);
      if (!element) return;
      /* 用户已经点到别的行就不要再抢回来 */
      const focused = document.activeElement;
      if (focused?.matches?.(editorSelector) && focused !== element) return;
      element.focus({ preventScroll: true });
      setSelectionOffsets(element, hasSelection ? start : caret, hasSelection ? end : caret);
    };
    put();
    /* 这次点击后续的 mouseup / click 还会再把选区挪走一次，只补一帧会被踩掉 */
    pendingSel = { id, start, end, hasSelection, caret };
    pendingUntil = performance.now() + 600;
    requestAnimationFrame(() => requestAnimationFrame(put));
    setTimeout(put, 0);
    setTimeout(put, 90);
    cachedSelection = { id, start: hasSelection ? start : caret, end: hasSelection ? end : caret };
  }

  function reassert() {
    if (!pendingSel || performance.now() > pendingUntil) return;
    const element = pendingSel.id === 'title' ? root.querySelector('.mi-title') : byId(pendingSel.id);
    if (!element) { pendingSel = null; return; }
    /* 只在这个编辑区仍持有焦点时补选区：否则会把焦点从刚点的那一行抢回来 */
    if (document.activeElement !== element) { pendingSel = null; return; }
    const { start, end, hasSelection, caret } = pendingSel;
    setSelectionOffsets(element, hasSelection ? start : caret, hasSelection ? end : caret);
  }

  document.addEventListener('pointerup', reassert, true);
  document.addEventListener('mouseup', reassert, true);
  document.addEventListener('click', reassert, true);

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
    syncToolbarColors(node, range);
  }

  /** 工具栏上的高亮条与字色条跟着当前选区走 */
  function syncToolbarColors(node, range) {
    const bar = toolbar();
    if (!bar) return;
    const mark = node ? inlineValue(node, range, 'mark') : '';
    const color = node ? inlineValue(node, range, 'color') : '';
    bar.querySelector('.hl')?.style.setProperty('--hl', mark || DEFAULT_MARK_SWATCH);
    bar.querySelector('.co')?.style.setProperty('--c', color || DEFAULT_COLOR_SWATCH);
    if (node) {
      bar.querySelector('[data-act="m-style"]')?.setAttribute('aria-pressed', String((node.style ?? 3) !== 3));
    }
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

  function add(mode) {
    const doc = current();
    if (!doc) return;
    record();
    const entry = active();
    const item = model.insertTopic(doc.outline, entry?.index ?? -1, mode);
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
    const { node } = entry;
    const range = selection();
    const hasSelection = !!range && range.start !== range.end;
    const caret = range?.end ?? node.text.length;
    record();
    if (property === 'style') {
      model.setTopicStyle(node, value);
    } else if (hasSelection) {
      applyInlineFormat(node, range.start, range.end, property, value);
    } else if (property === 'mark' || property === 'color') {
      /* 没选区时整行着色，但要把首尾空白剃掉：不然色带拖到行尾又像整行高亮 */
      let from = 0;
      let till = node.text.length;
      while (from < till && /\s/.test(node.text[from])) from++;
      while (till > from && /\s/.test(node.text[till - 1])) till--;
      if (from < till) applyInlineFormat(node, from, till, property, value);
      else model.setTopicFormat(node, property, value);
    } else {
      model.setTopicFormat(node, property, value);
    }
    touch(current().id);
    /* 格式只改这一行的富文本，别整篇重绘；换档位要重算行高，才走整篇 */
    if (property === 'style' || !paintRow(node)) render();
    restoreAfterFormat(node.id, hasSelection, range?.start ?? caret, caret, caret);
    refreshActive();
    reveal(true);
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
    if (!active() && panel !== 'level') return;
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
      if (old) old.outerHTML = outlineHTML(rows, { cls: 'mi-ol', editable: true, mobile: true, reveal: set });
    }
    paintFind();
  }

  function mount() {
    if (!body()) {
      globalThis.CSS?.highlights?.delete('mubu-find');
      globalThis.CSS?.highlights?.delete('mubu-find-current');
      return;
    }
    if (ui.pendingFocus && !pending) {
      const id = ui.pendingFocus;
      ui.pendingFocus = null;
      const node = current()?.outline.find((row) => row.id === id);
      pending = { id, start: node?.text?.length || 0, end: node?.text?.length || 0 };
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
    /* render() 换掉了整棵 DOM，工具栏的新节点要按当前状态补回 .up */
    const bar = toolbar();
    if (bar) bar.classList.toggle('up', toolbarUp);
    document.documentElement.style.setProperty('--mi-kb-js', `${kb}px`);
    if (toolbarUp) reveal(false);
  }

  function reset() {
    settling = false;
    settleToken++;
    clearInterval(kbPoll);
    toolbarUp = false;
    kb = 0;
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
    pendingSel = null;
  }

  function handle(button) {
    const act = button.dataset.act;
    /* 程序化聚焦或刚渲染完时 focusin 不一定会到，动作前先把焦点所在行记进 ui.mLine */
    const focused = focusId();
    if (focused) ui.mLine = focused === 'title' ? null : focused;
    if (composing && (act.startsWith('m-') || act === 'fold' || act === 'toggle-done')) return true;
    switch (act) {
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
      /* 新建主题：一次点击直接加一条同级，与原型同手感。
         加子主题的入口放在「主题更多操作」面板里。 */
      case 'm-add-topic': add('sibling'); return true;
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
        ui.mEditing = false;
        ui.mPanel = null;
        ui.mFind = { query: '', count: 0, index: 0, matches: [], reveal: new Set() };
        hideToolbar();
        render();
        root.querySelector('#mDocFind')?.focus({ preventScroll: true });
        return true;
      }
      case 'm-find-close': {
        ui.mFind = null;
        render();
        return true;
      }
      case 'm-find-step': updateFind(ui.mFind?.query, Number(button.dataset.d)); return true;
      default: return false;
    }
  }

  /* 工具栏与面板：按下即响应，且不抢走编辑区的焦点 */
  /* 记「最近一次被 pointerup 处理过的动作」，不是记节点：
     面板一开就会 render() 重建 DOM，WeakMap 按节点记的标记会失效，
     随后浏览器派发的 click 落到新节点上，同一动作被处理两次（面板开了又关）。 */
  let lastTap = { act: '', at: 0 };
  function bindTap(container, handler) {
    container.addEventListener('mousedown', (event) => event.preventDefault(), { passive: false });
    let held = null;
    container.addEventListener('pointerdown', (event) => {
      const button = event.target.closest('button, [data-act]');
      if (!button || button.disabled) return;
      const element = activeElement();
      const range = element ? getSelectionOffsets(element) : null;
      if (range && range.start !== range.end) cachedSelection = { id: ui.mLine || 'title', ...range };
      event.preventDefault();
      held = { button, x: event.clientX, y: event.clientY, moved: false };
    }, { passive: false });
    container.addEventListener('pointermove', (event) => {
      if (!held) return;
      if (Math.abs(event.clientX - held.x) > 8 || Math.abs(event.clientY - held.y) > 8) held.moved = true;
    }, { passive: true });
    container.addEventListener('pointerup', () => {
      const hit = held;
      held = null;
      if (!hit || hit.moved) return;
      lastTap = { act: hit.button.dataset.act || '', at: performance.now() };
      handler(hit.button);
    });
    container.addEventListener('pointercancel', () => { held = null; });
  }

  function wire() {
    const bar = toolbar();
    if (bar) bindTap(bar, handle);
    const sheet = panelEl();
    if (sheet) bindTap(sheet, handle);
  }

  function click(e, button) {
    if (!body() || e.target.closest('[data-act]') !== button) return false;
    if (!button) return false;
    const act = button.dataset.act || '';
    /* pointerup 已经处理过同一个动作：这次 click 是它派生的，别重复执行 */
    if (act && act === lastTap.act && performance.now() - lastTap.at < 700) return true;
    return handle(button);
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
      if (e.target.matches('.mi-title')) {
        ui.mLine = lineId(lines()[0]);
        placeCaret(ui.mLine, 0);
      } else if (e.target.matches(lineSelector)) split();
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
    const range = getSelectionOffsets(element);
    if (range) cachedSelection = { id: lineId(element) || 'title', ...range };
    reveal(false);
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
      if (key === 'escape') { e.preventDefault(); ui.mFind = null; render(); }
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
      if (e.target.matches('.mi-title')) {
        ui.mLine = lineId(lines()[0]);
        placeCaret(ui.mLine, 0);
      } else if (e.target.matches(lineSelector)) split();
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
    if (cachedSelection?.id !== (ui.mLine || 'title')) cachedSelection = null;
    refreshActive();
    showToolbar();
  }

  function selectionChanged() {
    const element = document.activeElement;
    if (!body() || !element?.matches(lineSelector)) return;
    const id = lineId(element);
    /* 程序化聚焦（撤销回填、面板回选区）不一定发 focusin，这里兜一层 */
    if (id && id !== ui.mLine) ui.mLine = id;
    const range = getSelectionOffsets(element);
    if (range) cachedSelection = { id, ...range };
    refreshActive();
  }

  function keepFocus(e) {
    if (!body() || !ui.mEditing) return;
    if (e.target.closest('.mi-toolbar button, .mi-doc-panel button, .mi-bar button, .mi-ol .caret, .mi-ol .bul')) e.preventDefault();
  }

  /** 点正文以外就结束编辑：不等人失焦——安卓点空白经常不失焦，键盘却没了 */
  function dismiss(e) {
    if (!toolbarUp && !settling) return;
    /* 顶栏、工具栏、面板都是编辑控件：碰它们不算「离开正文」 */
    if (e.target.closest?.(`${chromeSelector}, .mi-title, .mi-ol .tx, .mi-ol .tx-desc, .mi-ol .caret, .mi-ol .bul`)) return;
    document.activeElement?.blur?.();
    hideToolbar();
  }

  document.addEventListener('pointerdown', dismiss, true);

  return { mount, reset, click, composition, beforeInput, input, keydown, focus, selectionChanged, keepFocus, paste, refreshHistory, wire };
}
