/* 手机编辑器的 DOM 适配器：把浏览器事件翻译成 session-core 的动作，
   再把 session-core 返回的副作用描述符画回 DOM。
   业务逻辑（拆行/缩进/粘贴/撤销/格式）全在 mobile-session-core.js，
   本文件只负责：
     - 监听 12 类 DOM 事件
     - 从 DOM 读出当前焦点与选区
     - 把动作丢给 dispatch()
     - 执行返回的 effects（focus/render/paint-row/touch/update-ui/title）
   键盘高度、工具栏浮起、IME 时序仍在本层——它们是 DOM 现象，纯内核不关心。 */

import * as model from './model.js';
import { readText } from './util.js';
import { outlineHTML } from './views/outline.js';
import { DEFAULT_COLOR_SWATCH, DEFAULT_MARK_SWATCH } from './constants.js';
import {
  TOGGLE_KEYS, getSelectionOffsets, setSelectionOffsets, inlineFormatValue,
  renderRichText,
} from './rich-text.js';
import { createSessionState, dispatch, makeFocus, historyFlags } from './mobile-session-core.js';
import { resetMobileUi } from './store.js';
import { createInputConcerto, CONCERTO } from './input-concerto.js';

const lineSelector = '.mi-ol .tx';
const editorSelector = '.mi-title, .mi-ol .tx, .mi-ol .tx-desc';
/* 顶栏 / 工具栏 / 面板里的控件：点它们不算「离开正文」 */
const chromeSelector = '.mi-bar, .mi-toolbar, .mi-doc-panel';
const toolbarHeight = 46;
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
  const session = createSessionState();
  const concerto = createInputConcerto();

  let pending = null;            // 跨 render 的待回填选区
  let cachedSelection = null;    // 失焦期间暂存的选区（供 selection() 兜底）
  let kbPoll = 0;
  let kb = 0;
  let scrollFrame = 0;
  let lastTap = { act: '', at: 0 };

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

  function activeEntry() {
    const doc = current();
    if (!doc) return null;
    const id = focusId();
    const index = doc.outline.findIndex((n) => n.id === id);
    return index < 0 ? null : { rows: doc.outline, index, node: doc.outline[index] };
  }

  const activeElement = () => (focusId() === 'title' ? root.querySelector('.mi-title') : byId(focusId()));

  function selection() {
    const id = focusId();
    const element = id === 'title' ? root.querySelector('.mi-title') : byId(id);
    const range = element && getSelectionOffsets(element);
    return range ? { id: id || 'title', ...range } : cachedSelection?.id === (id || 'title') ? cachedSelection : null;
  }

  /** 当前 DOM 焦点 + 选区 → 内核可用的 focus 上下文 */
  function snapshotFocus() {
    const id = focusId();
    const range = selection();
    return makeFocus({ id, start: range?.start, end: range?.end });
  }

  function refreshHistory() {
    ui.mHistory = historyFlags(session, current()?.id);
    root.querySelectorAll('[data-act="m-history"]').forEach((button) => {
      button.disabled = !ui.mHistory[button.dataset.dir];
    });
  }

  /* ---------- 软键盘与工具栏 ---------- */
  function measureKb() {
    if (virtualKb) return Math.max(0, Math.round(virtualKb.boundingRect.height));
    const vv = window.visualViewport;
    if (!vv) return 0;
    return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  }

  function applyKb(next) {
    kb = next;
    document.documentElement.style.setProperty('--mi-kb-js', `${kb}px`);
  }

  const kbValue = () => (measureKb() < concerto.keyboardFloor() ? 0 : measureKb());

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

  function reveal(animate = true) {
    const element = activeElement();
    const scroller = body();
    if (!element || !scroller) return;
    const panelHeight = panelEl()?.offsetHeight || 0;
    const toolbarUp = concerto.state() === CONCERTO.ACTIVE;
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

  /* 工具栏浮起/收起挂到协奏器的状态转换上 */
  concerto.on('enter-active', () => {
    const bar = toolbar();
    if (!bar) return;
    applyKb(kbValue());
    ui.mEditing = true;
    bar.classList.add('up');
    setTimeout(() => { if (concerto.state() === CONCERTO.ACTIVE) reveal(true); }, 40);
    clearInterval(kbPoll);
    kbPoll = setInterval(syncKb, 150);
  });

  concerto.on('leave-active', () => {
    clearInterval(kbPoll);
    ui.mEditing = false;
    toolbar()?.classList.remove('up');
    applyKb(0);
    if (ui.mPanel) {
      ui.mPanel = null;
      render();
    }
  });

  function showToolbar() {
    concerto.handle({ type: 'focus' });
    const t0 = performance.now();
    let last = -1;
    let stable = 0;
    const tick = () => {
      if (concerto.state() !== CONCERTO.SETTLING) return;
      const focused = document.activeElement;
      if (!focused?.matches?.(editorSelector) && !ui.mPanel) {
        concerto.handle({ type: 'blur' });
        return;
      }
      const value = kbValue();
      if (value === last) stable++;
      else { stable = 0; last = value; }
      const waited = performance.now() - t0;
      if (concerto.settlingDecision({ value, stable, waited }) === 'activate') {
        concerto.handle({ type: 'kb-stable' });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function hideToolbar() {
    concerto.handle({ type: 'blur' });
  }

  function syncKb() {
    if (concerto.state() !== CONCERTO.ACTIVE) return;
    const focused = document.activeElement;
    if (!focused?.matches?.(editorSelector)) { hideToolbar(); return; }
    const next = kbValue();
    /* 安卓按返回键收键盘时输入框不会失焦：键盘没了工具栏就必须跟着收 */
    if (next === 0 && kb >= concerto.keyboardFloor()) {
      focused.blur?.();
      concerto.handle({ type: 'kb-zero' });
      return;
    }
    const changed = next !== kb;
    if (changed) applyKb(next);
    reveal(changed || kb > 0);
  }

  window.visualViewport?.addEventListener('resize', syncKb);
  window.visualViewport?.addEventListener('scroll', syncKb);
  window.addEventListener('resize', syncKb);
  virtualKb?.addEventListener('geometrychange', syncKb);

  /* ---------- 选区回填（preserved across render） ---------- */
  function placeCaret(id, start, end = start) {
    const element = id === 'title' ? root.querySelector('.mi-title') : byId(id);
    if (!element) return;
    element.focus({ preventScroll: true });
    setSelectionOffsets(element, start, end);
  }

  /* ---------- 副作用执行：把 dispatch 返回的 effects 画到 DOM ---------- */
  function paintRowDom(node) {
    const element = byId(node.id);
    if (!element) return false;
    element.innerHTML = renderRichText(node);
    const line = element.closest('.ln');
    line?.classList.toggle('done', !!node.done);
    if (line) line.dataset.style = String(node.style ?? 3);
    return true;
  }

  function run({ effects }) {
    const doc = current();
    let needsRender = false;
    let pendingFocus = null;
    const touchIds = new Set();

    for (const eff of effects) {
      switch (eff.kind) {
        case 'touch':
          if (doc) touchIds.add(doc.id);
          break;
        case 'render':
          needsRender = true;
          break;
        case 'paint-row': {
          if (!needsRender) {
            const node = doc?.outline.find((n) => n.id === eff.id);
            if (node && !paintRowDom(node)) needsRender = true;
          }
          break;
        }
        case 'update-ui':
          Object.assign(ui, eff.patch);
          break;
        case 'title':
          document.title = `${eff.name} · 幕布`;
          break;
        case 'focus':
          pendingFocus = { id: eff.id, start: eff.start, end: eff.end };
          break;
        default:
          break;
      }
    }

    for (const id of touchIds) touch(id);
    if (pendingFocus) {
      pending = pendingFocus;
      cachedSelection = pendingFocus.id === 'title' ? null : { id: pendingFocus.id, start: pendingFocus.start, end: pendingFocus.end };
    }
    if (needsRender) {
      const focused = document.activeElement;
      const editing = concerto.state() === CONCERTO.ACTIVE || focused?.matches?.(editorSelector);
      if (!editing) pending = null;
      render();
    } else if (pendingFocus) {
      placeCaret(pendingFocus.id, pendingFocus.start, pendingFocus.end);
      pending = null;
    }
    refreshHistory();
    refreshActive();
  }

  /* ---------- 工具栏与面板回显 ---------- */
  function refreshActive() {
    const entry = activeEntry();
    const range = selection();
    const node = entry?.node;
    for (const button of root.querySelectorAll('[data-act="m-fmt"]')) {
      const key = button.dataset.f;
      const on = !!node && !!inlineValueAt(node, range, key);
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

  function inlineValueAt(node, range, key) {
    if (!range || range.start === range.end) return node.fmt?.[key] ?? node[key];
    return inlineFormatValue(node, range.start, range.end, key);
  }

  function syncToolbarColors(node, range) {
    const bar = toolbar();
    if (!bar) return;
    const mark = node ? inlineValueAt(node, range, 'mark') : '';
    const color = node ? inlineValueAt(node, range, 'color') : '';
    bar.querySelector('.hl')?.style.setProperty('--hl', mark || DEFAULT_MARK_SWATCH);
    bar.querySelector('.co')?.style.setProperty('--c', color || DEFAULT_COLOR_SWATCH);
    if (node) {
      bar.querySelector('[data-act="m-style"]')?.setAttribute('aria-pressed', String((node.style ?? 3) !== 3));
    }
  }

  function syncPanel(node, range) {
    if (!ui.mPanel) return;
    if (ui.mPanel === 'color' || ui.mPanel === 'mark') {
      const key = ui.mPanel;
      const value = node ? inlineValueAt(node, range, key) || '' : '';
      for (const button of root.querySelectorAll(`[data-act="m-select-${key}"]`)) {
        button.setAttribute('aria-pressed', String((button.dataset.v || '') === value));
      }
    }
    if (ui.mPanel === 'style') {
      const value = node?.style ?? 3;
      for (const button of root.querySelectorAll('[data-act="m-select-style"]')) {
        button.setAttribute('aria-pressed', String(Number(button.dataset.v) === value));
      }
    }
  }

  function openPanel(panel) {
    if (!activeEntry() && panel !== 'level') return;
    cachedSelection = selection();
    ui.mPanel = ui.mPanel === panel ? null : panel;
    if (ui.mEditing && cachedSelection) pending = cachedSelection;
    render();
  }

  /* ---------- 阅读态查找 ---------- */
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
        const win = scroller.getBoundingClientRect();
        if (box.top < win.top || box.bottom > win.bottom) {
          scroller.scrollTop += box.top - win.top - win.height / 3;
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
      const old = outline();
      if (old) old.outerHTML = outlineHTML(rows, { cls: 'mi-ol', editable: true, mobile: true, reveal: set });
    }
    paintFind();
  }

  /* ---------- 生命周期 ---------- */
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
    const bar = toolbar();
    const isActive = concerto.state() === CONCERTO.ACTIVE;
    if (bar) bar.classList.toggle('up', isActive);
    document.documentElement.style.setProperty('--mi-kb-js', `${kb}px`);
    if (isActive) reveal(false);
  }

  function reset() {
    clearInterval(kbPoll);
    kb = 0;
    resetMobileUi();           // 一行替代 5 行枚举
    pending = null;
    cachedSelection = null;
    concerto.handle({ type: 'reset' });
    dispatch(session, null, makeFocus(), { type: 'reset' });
  }

  /* ---------- 按钮分发 ---------- */
  function handle(button) {
    const act = button.dataset.act;
    const focused = focusId();
    if (focused) ui.mLine = focused === 'title' ? null : focused;
    if (concerto.shouldBlock('tap')) return true;

    const doc = current();
    const focus = snapshotFocus();

    switch (act) {
      case 'm-history':
        run(dispatch(session, doc, focus, { type: button.dataset.dir === 'undo' ? 'undo' : 'redo' }));
        return true;
      case 'm-fmt': {
        const key = button.dataset.f;
        if (TOGGLE_KEYS.includes(key) && activeEntry()) {
          run(dispatch(session, doc, focus, { type: 'apply-line-fmt', key }));
        }
        return true;
      }
      case 'm-color': case 'm-mark': case 'm-style': openPanel(act.slice(2)); return true;
      case 'm-select-color': case 'm-select-mark':
        run(dispatch(session, doc, focus, { type: 'apply-line-fmt', key: act.slice(9), value: button.dataset.v || '' }));
        return true;
      case 'm-select-style':
        run(dispatch(session, doc, focus, { type: 'apply-style', value: Number(button.dataset.v) }));
        return true;
      case 'm-indent':
        run(dispatch(session, doc, focus, { type: 'indent' }));
        return true;
      case 'm-outdent':
        run(dispatch(session, doc, focus, { type: 'outdent' }));
        return true;
      case 'm-todo':
        run(dispatch(session, doc, focus, { type: 'toggle-todo' }));
        return true;
      case 'm-desc': {
        // 注释按钮：开/关当前行的注释编辑框。有内容时点了 = 重新聚焦，不清空
        const entry = activeEntry();
        if (!entry) return true;
        ui.mDescEdit = (ui.mDescEdit === entry.index) ? null : entry.index;
        render();
        if (ui.mDescEdit === entry.index) {
          const box = root.querySelector(`[data-idx="${entry.index}"] .tx-desc`);
          if (box) {
            box.focus({ preventScroll: true });
            const r = document.createRange();
            r.selectNodeContents(box); r.collapse(false);
            const s = window.getSelection();
            s.removeAllRanges(); s.addRange(r);
          }
        }
        return true;
      }
      case 'm-del':
        run(dispatch(session, doc, focus, { type: 'remove' }));
        return true;
      case 'm-add-topic':
        run(dispatch(session, doc, focus, { type: 'add', mode: 'sibling' }));
        return true;
      case 'm-add-menu': openPanel('add'); return true;
      case 'm-node-tools': openPanel('node'); return true;
      case 'm-levels': openPanel('level'); return true;
      case 'm-panel-close': {
        if (ui.mPanel === 'paste') session.pasteText = null;
        openPanel(ui.mPanel);
        return true;
      }
      case 'm-insert':
        run(dispatch(session, doc, focus, { type: 'add', mode: button.dataset.mode }));
        return true;
      case 'm-paste-choice': {
        const text = session.pasteText;
        session.pasteText = null;
        if (text) {
          const asTopics = button.dataset.mode === 'topics';
          run(dispatch(session, doc, focus, asTopics
            ? { type: 'paste-as-topics', text }
            : { type: 'paste-text', text }));
        }
        return true;
      }
      case 'm-move':
        run(dispatch(session, doc, focus, { type: 'move', direction: Number(button.dataset.d) }));
        return true;
      case 'm-level-set':
        run(dispatch(session, doc, focus, { type: 'collapse-to-level', level: Number(button.dataset.v) }));
        return true;
      case 'fold': case 'toggle-done': {
        const index = Number(button.dataset.i);
        run(dispatch(session, doc, focus, { type: act === 'fold' ? 'fold' : 'toggle-done', index }));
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
      case 'm-find-step':
        updateFind(ui.mFind?.query, Number(button.dataset.d));
        return true;
      default: return false;
    }
  }

  /* 工具栏与面板：按下即响应，且不抢走编辑区的焦点 */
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
    if (act && act === lastTap.act && performance.now() - lastTap.at < 700) return true;
    return handle(button);
  }

  /* ---------- 事件入口：翻译 → dispatch → run ---------- */
  function composition(e) {
    if (!e.target.matches?.(editorSelector) || !body()) return false;
    const doc = current();
    const focus = snapshotFocus();
    if (e.type === 'compositionstart') {
      concerto.handle({ type: 'composition-start' });
      dispatch(session, doc, focus, { type: 'composition-start' });
    } else {
      concerto.handle({ type: 'composition-end' });
      const result = dispatch(session, doc, focus, { type: 'composition-end' });
      if (result.flushInput) input(e);
    }
    return true;
  }

  function beforeInput(e) {
    if (!body() || !e.target.matches?.(editorSelector)) return;
    if (e.isComposing || concerto.shouldBlock('beforeinput')) return;
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      run(dispatch(session, current(), snapshotFocus(), { type: e.inputType === 'historyUndo' ? 'undo' : 'redo' }));
      return;
    }
    if (e.inputType === 'insertParagraph' || (e.target.matches('.mi-title') && e.inputType === 'insertLineBreak')) {
      e.preventDefault();
      if (e.target.matches('.mi-title')) {
        ui.mLine = lineId(lines()[0]);
        placeCaret(ui.mLine, 0);
      } else if (e.target.matches(lineSelector)) {
        run(dispatch(session, current(), snapshotFocus(), { type: 'split' }));
      }
      return;
    }
    dispatch(session, current(), snapshotFocus(), { type: 'record', group: `${lineId(e.target) || 'title'}:${e.inputType || 'input'}` });
    refreshHistory();
  }

  function input(e) {
    if (!body()) return false;
    const element = e.target;
    if (element.id === 'mDocFind') {
      if (!e.isComposing) updateFind(element.value);
      return true;
    }
    if (!element.matches?.(editorSelector)) return false;
    if (e.isComposing || concerto.shouldBlock('input')) return true;
    const doc = current();
    if (!doc) return true;
    const text = readText(element);
    if (element.matches('.mi-title')) {
      run(dispatch(session, doc, snapshotFocus(), { type: 'input-title', text }));
    } else {
      const id = lineId(element);
      if (element.matches('.tx-desc')) {
        const f = makeFocus({ id, start: 0, end: 0 });
        run(dispatch(session, doc, f, { type: 'input-desc', text }));
      } else {
        const range = getSelectionOffsets(element);
        const focus = makeFocus({ id, start: range?.start, end: range?.end });
        run(dispatch(session, doc, focus, { type: 'input-line', text }));
        if (range) cachedSelection = { id, ...range };
      }
    }
    reveal(false);
    return true;
  }

  function keydown(e) {
    if (!body()) return false;
    if (e.isComposing || e.keyCode === 229 || concerto.shouldBlock('keydown')) return true;
    if (e.key === 'Enter' && concerto.shouldBlock('enter')) { e.preventDefault(); return true; }
    const key = e.key.toLowerCase();
    if (e.target.id === 'mDocFind') {
      if (key === 'enter') { e.preventDefault(); updateFind(ui.mFind?.query, e.shiftKey ? -1 : 1); }
      if (key === 'escape') { e.preventDefault(); ui.mFind = null; render(); }
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      run(dispatch(session, current(), snapshotFocus(), { type: e.shiftKey ? 'redo' : 'undo' }));
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'y') {
      e.preventDefault();
      run(dispatch(session, current(), snapshotFocus(), { type: 'redo' }));
      return true;
    }
    if (key === 'escape' && ui.mPanel) { e.preventDefault(); openPanel(ui.mPanel); return true; }
    if (!e.target.matches?.(editorSelector)) return false;
    if (key === 'enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.target.matches('.mi-title')) {
        ui.mLine = lineId(lines()[0]);
        placeCaret(ui.mLine, 0);
      } else if (e.target.matches(lineSelector)) {
        run(dispatch(session, current(), snapshotFocus(), { type: 'split' }));
      }
      return true;
    }
    if (key === 'tab' && e.target.matches(lineSelector)) {
      e.preventDefault();
      run(dispatch(session, current(), snapshotFocus(), { type: e.shiftKey ? 'outdent' : 'indent' }));
      return true;
    }
    if (key === 'backspace' && e.target.matches(lineSelector) && !readText(e.target)) {
      e.preventDefault();
      run(dispatch(session, current(), snapshotFocus(), { type: 'remove' }));
      return true;
    }
    return true;
  }

  function paste(e) {
    if (!body() || !e.target.matches?.(editorSelector) || concerto.shouldBlock('paste')) return;
    const text = e.clipboardData?.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    if (!e.target.matches(lineSelector)) {
      document.execCommand('insertText', false, e.target.matches('.mi-title') ? text.replace(/[\r\n]+/g, ' ') : text);
      return;
    }
    if (model.parsePastedTopics(text).length > 1) {
      session.pasteText = text.replace(/\r\n?/g, '\n');
      openPanel('paste');
    } else {
      run(dispatch(session, current(), snapshotFocus(), { type: 'paste-text', text }));
    }
  }

  function focus(e) {
    if (!body() || !e.target.matches?.(editorSelector)) return;
    // 焦点从注释框移走且注释为空 → 关掉编辑态
    if (ui.mDescEdit != null) {
      const n = current()?.outline[ui.mDescEdit];
      const stillDesc = e.target.matches?.(`[data-idx="${ui.mDescEdit}"] .tx-desc`);
      if (!stillDesc && (!n || !(n.desc || '').trim())) {
        ui.mDescEdit = null;
        render();
      }
    }
    ui.mLine = lineId(e.target) || null;
    if (cachedSelection?.id !== (ui.mLine || 'title')) cachedSelection = null;
    refreshActive();
    showToolbar();
  }

  function selectionChanged() {
    const element = document.activeElement;
    if (!body() || !element?.matches(lineSelector)) return;
    const id = lineId(element);
    if (id && id !== ui.mLine) ui.mLine = id;
    const range = getSelectionOffsets(element);
    if (range) cachedSelection = { id, ...range };
    refreshActive();
  }

  function keepFocus(e) {
    if (!body() || !ui.mEditing) return;
    if (e.target.closest('.mi-toolbar button, .mi-doc-panel button, .mi-bar button, .mi-ol .caret, .mi-ol .bul')) e.preventDefault();
  }

  function dismiss(e) {
    if (concerto.state() === CONCERTO.IDLE) return;
    if (e.target.closest?.(`${chromeSelector}, .mi-title, .mi-ol .tx, .mi-ol .tx-desc, .mi-ol .caret, .mi-ol .bul`)) return;
    document.activeElement?.blur?.();
    hideToolbar();
  }

  document.addEventListener('pointerdown', dismiss, true);

  return { mount, reset, click, composition, beforeInput, input, keydown, focus, selectionChanged, keepFocus, paste, refreshHistory, wire };
}
