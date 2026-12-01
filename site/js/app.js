import * as model from './model.js';
import * as store from './store.js';
import { state, ui, get, save, touch, addRecent } from './store.js';
import { $, esc, readText } from './util.js';
import { panel, mapIcon, levels, unfold, more } from './icons.js';
import { sidebarHTML } from './views/sidebar.js';
import { gridHTML, recentHTML, quickHTML } from './views/list.js';
import { docHTML, focusRange } from './views/doc.js';
import { mapHTML } from './views/map.js';
import { fixGuides } from './views/outline.js';
import { mobileHTML, tplByKey, tplOutline } from './views/mobile.js';
import { authHTML, splashHTML } from './views/auth.js';
import { cloud } from './cloud.js';
import { BP_MOBILE, BP_DRAWER, QUICK_COLORS, DEFAULT_MARK, STYLE_CYCLE } from './constants.js';
import { session } from './session.js';
import {
  newMenuHTML, sortMenuHTML, levelMenuHTML, nodeMenuHTML,
  lineMenuHTML, dialogHTML, searchHTML, searchHitsHTML, toastHTML,
} from './views/overlays.js';

const root = $('#app');
const MOBILE = window.matchMedia(`(max-width: ${BP_MOBILE}px)`);
let lastDocId = '';
let toastTimer = null;

/* ---------------- 路由 ---------------- */
const currentPath = () => location.pathname.replace(/\/+$/, '') || '/';

function parseHash() {
  const seg = currentPath().split('/').filter(Boolean).map(s => decodeURIComponent(s));
  if (seg[0] === 'doc' && seg[1] && get(seg[1])) return { name: 'doc', id: seg[1], map: seg[2] === 'map' };
  if (seg[0] === 'folder' && seg[1] && get(seg[1])) return { name: 'folder', id: seg[1] };
  if (seg[0] === 'templates') return { name: 'templates' };
  if (seg[0] === 'me') return { name: 'me' };
  if (seg[0] === 'recent') return { name: 'recent' };
  if (seg[0] === 'quick') return { name: 'quick' };
  return { name: 'all' };
}

const go = (path) => {
  ui.newMenu = null;
  ui.sortMenu = null;
  ui.levelMenu = null;
  ui.nodeMenu = null;
  ui.lineMenu = null;
  ui.selLine = null;
  ui.drawer = false;
  ui.mSheet = false;
  ui.mNode = null;
  ui.mPrompt = null;
  const url = path.startsWith('/') ? path : '/' + path;
  if (currentPath() === url) { render(); return; }
  history.pushState(null, '', url);
  render();
};

/* ---------------- 渲染 ---------------- */
function toolbar(route, doc) {
  let crumb = '';
  let right = '';

  if (route.name === 'all') {
    crumb = '<b>我的文档</b>';
  } else if (route.name === 'recent') {
    crumb = '<b>最近编辑</b>';
  } else if (route.name === 'quick') {
    crumb = '<b>快捷访问</b>';
  } else if (route.name === 'folder') {
    const f = get(route.id);
    crumb = `<button data-act="go-all">我的文档</button><span>/</span><b>${esc(f.name)}</b>`;
  } else if (doc) {
    const f = ui.focusId ? focusRange(doc.outline, ui.focusId) : null;
    const parent = doc.parent ? get(doc.parent) : null;
    if (f) {
      crumb = `<button data-act="go-all">我的文档</button><span>/</span>`
        + `<button data-act="exit-focus">${esc(doc.name)}</button><span>/</span><b>${esc(f.node.text || '无标题')}</b>`;
    } else {
      crumb = `<button data-act="go-all">我的文档</button>`
        + (parent ? `<span>/</span><button data-act="open-folder" data-id="${parent.id}">${esc(parent.name)}</button>` : '')
        + `<span>/</span><b>${esc(doc.name)}</b>`;
    }
  }

  if (route.name === 'all' || route.name === 'recent' || route.name === 'folder') {
    right = `<button class="tb-ic${ui.sortMenu ? ' on' : ''}" data-act="sort-menu" title="排序与视图" aria-label="排序与视图">${more}</button>`;
  } else if (doc) {
    right = `<span class="tb-saved" data-saved>已保存</span>`
      + `<button class="tb-map${route.map ? ' on' : ''}" data-act="toggle-map" title="在大纲与思维导图之间切换">`
      + `${mapIcon}<span>${route.map ? '大纲笔记' : '思维导图'}</span></button>`
      + `<button class="tb-ic${ui.levelMenu ? ' on' : ''}" data-act="level-menu" title="主题级别" aria-label="主题级别">${levels}</button>`
      + `<button class="tb-ic" data-act="fold-all" title="展开 / 折叠全部" aria-label="展开或折叠全部">${unfold}</button>`
      + `<button class="tb-ic" data-act="node-menu" data-id="${doc.id}" title="文档操作" aria-label="文档操作">${more}</button>`;
  }

  return `<div class="tb">
    <button class="tb-ic tb-col" data-act="toggle-side" title="收起 / 展开侧栏" aria-label="收起或展开侧栏">${panel}</button>
    <div class="tb-crumb">${crumb}</div>
    <div class="tb-right">${right}</div>
  </div>`;
}

function canvas(route, doc) {
  if (route.name === 'all') return gridHTML(null, '我的文档');
  if (route.name === 'recent') return recentHTML();
  if (route.name === 'quick') return quickHTML();
  if (route.name === 'folder') {
    const f = get(route.id);
    return gridHTML(route.id, f.name);
  }
  if (!doc) return gridHTML(null, '我的文档');
  return route.map ? mapHTML(doc) : docHTML(doc, { wide: !ui.sideOpen });
}

function render() {
  if (!session.user) { renderAuth(); return; }
  if (currentPath() === '/all') history.replaceState(null, '', '/');

  let route = parseHash();
  // 「我的 / 捷径」是移动端专属页，桌面宽度下回落到全部文档
  if (!MOBILE.matches && (route.name === 'me' || route.name === 'templates')) route = { name: 'all' };
  if (MOBILE.matches && (route.name === 'recent' || route.name === 'quick')) route = { name: 'all' };

  ui.view = route.name;
  ui.openId = route.name === 'doc' ? route.id : '';
  ui.folderId = route.name === 'folder' ? route.id : null;

  const doc = route.name === 'doc' ? get(route.id) : null;
  if (route.name === 'doc' && !doc) { history.replaceState(null, '', '/'); render(); return; }

  const docId = route.name === 'doc' ? route.id : '';
  if (docId !== lastDocId) {
    ui.docScroll = 0;
    ui.mScroll = 0;
    ui.lineMenu = null;
    ui.selLine = null;
    ui.descEdit = null;
    ui.mLine = null;
    if (docId) ui.focusId = null;
  }
  lastDocId = docId;

  document.title = doc ? `${doc.name} · 幕布` : '幕布 · 知识库';

  if (MOBILE.matches) {
    root.innerHTML = mobileHTML(route) + (ui.search ? searchHTML() : '');
    afterRender(route);
    return;
  }

  root.innerHTML = `<div class="app${ui.drawer ? ' drawer' : ''}${ui.sideOpen ? '' : ' noside'}">
    ${sidebarHTML()}
    <div class="drawer-scrim" data-act="toggle-side"></div>
    <section class="main">
      ${toolbar(route, doc)}
      <div class="canvas">
        ${canvas(route, doc)}
        ${ui.lineMenu ? lineMenuHTML() : ''}
      </div>
    </section>
    ${ui.newMenu ? newMenuHTML() : ''}
    ${ui.sortMenu ? sortMenuHTML() : ''}
    ${ui.levelMenu ? levelMenuHTML() : ''}
    ${ui.nodeMenu ? nodeMenuHTML() : ''}
    ${ui.dialog ? dialogHTML() : ''}
    ${ui.search ? searchHTML() : ''}
    ${ui.toast ? toastHTML() : ''}
  </div>`;

  afterRender(route);
}

function afterRender(route) {
  fixGuides(root);

  const scroller = $('#docScroll');
  if (scroller) scroller.scrollTop = ui.docScroll;

  const mBody = root.querySelector('.mi-doc-body');
  if (mBody) mBody.scrollTop = ui.mScroll || 0;

  if (ui.pendingFocus) {
    const id = ui.pendingFocus;
    ui.pendingFocus = null;
    focusLine(id);
  }
  if (ui.dialog) {
    const input = $('#dlgInput');
    if (input) { input.focus(); input.select(); }
  }
  if (ui.mPrompt) {
    const input = $('#mPromptInput');
    if (input) { input.focus(); input.select(); }
  }
  if (ui.search) {
    const input = $('#searchInput');
    if (input) { input.focus(); const v = input.value; input.setSelectionRange(v.length, v.length); }
  }
  if (route.name === 'doc' && route.map) {
    const z = root.querySelector('.mv-stage');
    if (z) z.parentElement.scrollTop = 0;
    // 手机导图是 1:1 原尺寸，滚到根节点附近，否则长文档进去只见空白
    const box = root.querySelector('.mi-map');
    const svg = box && box.querySelector('svg');
    if (box && svg && svg.dataset.rooty) {
      box.scrollTop = Math.max(0, +svg.dataset.rooty - box.clientHeight * 0.4);
      box.scrollLeft = 0;
    }
  }
}

/* ---------------- 光标与焦点 ---------------- */
function focusLine(id, atEnd = true) {
  const el = root.querySelector(`[data-nid="${id}"] .tx`);
  if (!el) return;
  el.focus();
  if (!atEnd) return;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

function rootTarget() {
  const ae = document.activeElement;
  if (ae && ae.classList && ae.classList.contains('tx')) {
    const line = ae.closest('.ln');
    if (line) return { line, idx: +line.dataset.idx };
  }
  return null;
}

/* ---------------- 弹层定位 ---------------- */
function place(anchor, w, h, align = 'left') {
  const r = anchor.getBoundingClientRect();
  let left = align === 'right' ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
  return { left, top };
}

function closeMenus() {
  ui.newMenu = null;
  ui.sortMenu = null;
  ui.levelMenu = null;
  ui.nodeMenu = null;
}

function toast(msg) {
  ui.toast = msg;
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast = null; render(); }, 1800);
}

/* ---------------- 对话框 / 搜索 ---------------- */
function openDialog(mode, title, placeholder, value, extra = {}) {
  ui.dialog = { mode, title, placeholder, value, ...extra };
  render();
}

function openSearch() {
  ui.search = { q: '', hits: [], active: 0 };
  render();
}

function computeHits(q) {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  return Object.values(state.nodes)
    .filter(n => n.type === 'doc' && n.name.toLowerCase().includes(needle))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 12)
    .map(n => {
      const i = n.name.toLowerCase().indexOf(needle);
      const html = esc(n.name.slice(0, i)) + '<mark>' + esc(n.name.slice(i, i + needle.length)) + '</mark>' + esc(n.name.slice(i + needle.length));
      const path = store.pathOf(n.id).map(p => p.name).join(' / ') || '我的文档';
      return { id: n.id, html, path };
    });
}

/* ---------------- 大纲操作 ---------------- */
const cur = () => get(ui.openId);

function commit(focusId) {
  touch(ui.openId);
  save();
  ui.pendingFocus = focusId || null;
  render();
}

function addLine() {
  const doc = cur();
  if (!doc) return;
  const ol = doc.outline;
  let at = ol.length;
  let lv = 0;
  if (ui.focusId) {
    const f = focusRange(ol, ui.focusId);
    if (f) { at = f.range[1]; lv = f.node.level + 1; }
  } else {
    const last = ol[ol.length - 1];
    lv = last ? Math.min(last.level, 1) : 0;
  }
  const nn = { id: model.nid('t'), text: '', level: lv, done: false, collapsed: false };
  ol.splice(at, 0, nn);
  commit(nn.id);
}

/** 大纲 ↔ 导图；桌面与手机共用 */
function toggleMapRoute() {
  const route = parseHash();
  if (route.name !== 'doc') return;
  go(route.map ? `/doc/${route.id}` : `/doc/${route.id}/map`);
}

/** 删除确认文案；桌面右键菜单与手机卡片菜单共用 */
function deleteConfirmText(node) {
  return node.type === 'folder'
    ? `删除文件夹「${node.name}」及其全部内容？`
    : `删除文档「${node.name}」？`;
}

/* ---------------- 移动端辅助 ---------------- */
function openPrompt(mode, title, value, extra = {}) {
  ui.mSheet = false;
  ui.mNode = null;
  ui.mPrompt = { mode, title, value: value || '', ...extra };
  render();
}

function confirmPrompt() {
  const p = ui.mPrompt;
  if (!p) return;
  const input = $('#mPromptInput');
  const value = input ? input.value.trim() : '';
  if (!value) { if (input) input.focus(); return; }
  ui.mPrompt = null;

  if (p.mode === 'rename') {
    store.renameNode(p.id, value);
    render();
    return;
  }
  const node = store.createNode(p.mode === 'folder' ? 'folder' : 'doc', value, p.parent || null);
  ui.mScroll = 0;
  if (node.type === 'doc') go(`/doc/${node.id}`);
  else { store.expand(node.id); go(`/folder/${node.id}`); }
}

function mobileBack() {
  const route = parseHash();
  if (route.name === 'doc') {
    const doc = get(route.id);
    const parent = doc && doc.parent ? doc.parent : null;
    go(parent ? `/folder/${parent}` : '/all');
    return;
  }
  go('/');
}

function activeLine() {
  const doc = get(ui.openId);
  if (!doc || ui.mLine == null) return null;
  const node = doc.outline[ui.mLine];
  return node ? { i: ui.mLine, node } : null;
}

function exportJSON() {
  const payload = {
    v: 1, ws: state.ws, nodes: state.nodes, roots: state.roots,
    recent: state.recent, prefs: state.prefs, exportedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mubu-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('已导出 JSON');
}

/* ---------------- 点击 ---------------- */
document.addEventListener('click', (e) => {
  const actEl = e.target.closest('[data-act]');

  // 点空白处收起弹层
  if (!e.target.closest('.pm') && !e.target.closest('.menu') && !e.target.closest('.lm')
    && !e.target.closest('#mask') && !e.target.closest('#searchMask')) {
    const had = ui.newMenu || ui.sortMenu || ui.levelMenu || ui.nodeMenu || ui.lineMenu;
    if (had) { closeMenus(); ui.lineMenu = null; render(); }
    if (ui.drawer && !e.target.closest('.sb') && !(actEl && actEl.dataset.act === 'toggle-side')) {
      ui.drawer = false;
      render();
    }
  }

  if (!actEl) return;
  const act = actEl.dataset.act;
  const id = actEl.dataset.id;

  switch (act) {
    /* 导航 */
    case 'go-all': go('/'); return;
    case 'go-recent': go('/recent'); return;
    case 'go-quick': go('/quick'); return;
    case 'open-doc': {
      ui.focusId = null;
      addRecent(id);
      touch(id);
      go(`/doc/${id}`);
      return;
    }
    case 'open-folder': store.expand(id); go(`/folder/${id}`); return;
    case 'toggle-tree': store.toggleExpanded(id); render(); return;
    case 'toggle-side':
      if (window.innerWidth <= BP_DRAWER) ui.drawer = !ui.drawer;
      else ui.sideOpen = !ui.sideOpen;
      render();
      return;
    case 'exit-focus': ui.focusId = null; render(); return;
    case 'soon': toast(actEl.dataset.msg || '这个入口还没做'); return;
    case 'ws-menu': toast('工作区设置还没做'); return;

    /* 新建 / 排序 */
    case 'new-menu': {
      const next = ui.newMenu ? null : place(actEl, 190, 96, 'right');
      closeMenus();
      ui.newMenu = next;
      render();
      return;
    }
    case 'sort-menu': {
      const next = ui.sortMenu ? null : place(actEl, 196, 190, 'right');
      closeMenus();
      ui.sortMenu = next;
      render();
      return;
    }
    case 'new-doc':
      closeMenus();
      openDialog('doc', '新建文档', '文档标题', '', { parent: actEl.dataset.where === 'here' ? ui.folderId : null });
      return;
    case 'new-folder':
      closeMenus();
      openDialog('folder', '新建文件夹', '文件夹名称', '', { parent: actEl.dataset.where === 'here' ? ui.folderId : null });
      return;
    case 'set-sort':
      state.prefs.sort = actEl.dataset.v;
      save();
      ui.sortMenu = null;
      render();
      return;
    case 'toggle-view':
      state.prefs.listView = !state.prefs.listView;
      save();
      render();
      return;

    /* 文档工具条 */
    case 'toggle-map': toggleMapRoute(); return;
    case 'level-menu': {
      const next = ui.levelMenu ? null : place(actEl, 212, 170, 'right');
      closeMenus();
      ui.levelMenu = next;
      render();
      return;
    }
    case 'fold-all':
      model.collapseAll(cur().outline);
      ui.levelMenu = null;
      commit();
      return;
    case 'level':
      model.collapseToLevel(cur().outline, +actEl.dataset.n);
      ui.levelMenu = null;
      commit();
      return;
    case 'node-menu': {
      if (ui.nodeMenu) { ui.nodeMenu = null; render(); return; }
      closeMenus();
      ui.nodeMenu = { id, ...place(actEl, 190, 130, 'right') };
      render();
      return;
    }
    case 'node-rename':
      openDialog('rename', '重命名', '名称', get(ui.nodeMenu.id).name, { id: ui.nodeMenu.id });
      ui.nodeMenu = null;
      return;
    case 'node-new-doc': {
      const fid = ui.nodeMenu.id;
      ui.nodeMenu = null;
      openDialog('doc', '新建文档', '文档标题', '', { parent: fid });
      return;
    }
    case 'node-link': {
      const url = location.href;
      ui.nodeMenu = null;
      if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
      toast('链接已复制');
      return;
    }
    case 'node-del': {
      const target = get(ui.nodeMenu.id);
      ui.nodeMenu = null;
      if (!target) return;
      if (!window.confirm(deleteConfirmText(target))) return;
      store.removeNode(target.id);
      if (ui.openId === target.id) go('/'); else render();
      return;
    }

    /* 大纲行 */
    case 'add-line': addLine(); return;
    case 'fold': {
      const ol = cur().outline;
      ol[+actEl.dataset.i].collapsed = !ol[+actEl.dataset.i].collapsed;
      commit();
      return;
    }
    case 'toggle-done': {
      const n = cur().outline[+actEl.dataset.i];
      n.done = !n.done;
      commit();
      return;
    }
    case 'line-menu': {
      const i = +actEl.dataset.i;
      if (ui.lineMenu && ui.lineMenu.i === i) { ui.lineMenu = null; ui.selLine = null; render(); return; }
      closeMenus();
      const r = actEl.getBoundingClientRect();
      const left = Math.min(r.right + 6, window.innerWidth - 186);
      const top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 452));
      ui.lineMenu = { i, left: Math.max(8, left), top, sub: null };
      ui.selLine = cur().outline[i].id;
      render();
      return;
    }
    case 'l-back': ui.lineMenu.sub = null; render(); return;
    case 'l-sub': ui.lineMenu.sub = actEl.dataset.s; render(); return;
    case 'l-level':
      cur().outline[ui.lineMenu.i].style = +actEl.dataset.n;
      closeLineMenu();
      return;
    case 'l-fmt': {
      const n = cur().outline[ui.lineMenu.i];
      n.fmt = n.fmt || {};
      n.fmt[actEl.dataset.f] = !n.fmt[actEl.dataset.f];
      closeLineMenu();
      return;
    }
    case 'l-color': setLineProp('color', actEl.dataset.v); return;
    case 'l-mark': setLineProp('mark', actEl.dataset.v); return;
    case 'l-icon': setLineProp('icon', actEl.dataset.v); return;
    case 'l-todo': {
      const n = cur().outline[ui.lineMenu.i];
      n.todo = !n.todo;
      if (!n.todo) n.done = false;
      closeLineMenu();
      return;
    }
    case 'l-desc': {
      const i = ui.lineMenu.i;
      ui.descEdit = i;
      ui.lineMenu = null;
      ui.selLine = null;
      render();
      const box = root.querySelector(`[data-idx="${i}"] .tx-desc`);
      if (box) { box.focus(); const r = document.createRange(); r.selectNodeContents(box); r.collapse(false); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
      return;
    }
    case 'l-copy': {
      const n = cur().outline[ui.lineMenu.i];
      if (navigator.clipboard) navigator.clipboard.writeText(n.text || '').catch(() => {});
      closeLineMenu();
      toast('主题已复制');
      return;
    }
    case 'l-move': {
      const i = ui.lineMenu.i;
      const ok = model.moveBlock(cur().outline, i, +actEl.dataset.d);
      ui.lineMenu = null;
      ui.selLine = null;
      if (!ok) { render(); return; }
      commit(cur().outline[i].id);
      return;
    }
    case 'l-focus': {
      const n = cur().outline[ui.lineMenu.i];
      n.collapsed = false;
      ui.focusId = n.id;
      ui.selLine = null;
      closeLineMenu();
      return;
    }
    case 'l-del': {
      const i = ui.lineMenu.i;
      ui.lineMenu = null;
      ui.selLine = null;
      const next = model.removeAt(cur().outline, i);
      commit(next);
      return;
    }

    /* 对话框 */
    case 'dlg-cancel': ui.dialog = null; render(); return;
    case 'dlg-ok': confirmDialog(); return;

    /* 搜索 */
    case 'search-open': openSearch(); return;
    case 'search-go': closeSearch(id); return;

    /* 导图 */
    case 'map-zoom': {
      const dir = +actEl.dataset.d;
      if (dir === 0) ui.mapZoom = 1;
      else ui.mapZoom = Math.min(3, Math.max(0.5, Math.round((ui.mapZoom + dir * 0.25) * 100) / 100));
      render();
      return;
    }
    /* ---------- 移动端 ---------- */
    case 'm-tab': {
      const t = actEl.dataset.t;
      go(t === 'flow' ? '/templates' : t === 'me' ? '/me' : '/');
      return;
    }
    case 'm-back': mobileBack(); return;
    case 'm-map': toggleMapRoute(); return;
    case 'm-more': toast('还没有别的入口'); return;
    case 'm-new-open': ui.mSheet = true; render(); return;
    case 'm-new-close': ui.mSheet = false; render(); return;
    case 'm-new-doc': openPrompt('doc', '新建文档', '', { parent: ui.folderId || null }); return;
    case 'm-new-folder': openPrompt('folder', '新建文件夹', '', { parent: ui.folderId || null }); return;
    case 'm-new-doc-here': {
      const fid = actEl.dataset.id || ui.folderId || null;
      openPrompt('doc', '新建文档', '', { parent: fid });
      return;
    }
    case 'm-tpl-go': ui.mSheet = false; go('/templates'); return;
    case 'm-tpl': {
      const tpl = tplByKey(actEl.dataset.k);
      if (!tpl) return;
      const doc = store.createNode('doc', tpl.t, null);
      doc.outline = tplOutline(tpl);
      store.save();
      ui.mSheet = false;
      ui.mScroll = 0;
      go(`/doc/${doc.id}`);
      return;
    }
    case 'm-item-menu': ui.mNode = id; render(); return;
    case 'm-menu-close': ui.mNode = null; render(); return;
    case 'm-rename': {
      const n = get(id);
      openPrompt('rename', '重命名', n ? n.name : '', { id });
      return;
    }
    case 'm-del-node': {
      const target = get(id);
      ui.mNode = null;
      if (!target) return;
      if (!window.confirm(deleteConfirmText(target))) { render(); return; }
      store.removeNode(target.id);
      if (ui.openId === target.id || ui.folderId === target.id) mobileBack();
      else render();
      return;
    }
    case 'm-prompt-cancel': ui.mPrompt = null; render(); return;
    case 'm-prompt-ok': confirmPrompt(); return;

    case 'm-fmt': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      a.node.fmt = a.node.fmt || {};
      a.node.fmt[actEl.dataset.f] = !a.node.fmt[actEl.dataset.f];
      commit(a.node.id);
      return;
    }
    case 'm-mark': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      if (a.node.mark) delete a.node.mark;
      else a.node.mark = DEFAULT_MARK;
      commit(a.node.id);
      return;
    }
    case 'm-color': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      const pos = QUICK_COLORS.indexOf(a.node.color);
      if (pos === -1 || pos === QUICK_COLORS.length - 1) delete a.node.color;
      else a.node.color = QUICK_COLORS[pos + 1];
      commit(a.node.id);
      return;
    }
    case 'm-style': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      const cur0 = a.node.style == null ? 3 : a.node.style;
      a.node.style = STYLE_CYCLE[cur0];
      commit(a.node.id);
      return;
    }
    case 'm-indent':
    case 'm-outdent': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      model.setIndent(get(ui.openId).outline, a.i, act === 'm-indent' ? 1 : -1);
      commit(a.node.id);
      return;
    }
    case 'm-todo': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      a.node.todo = !a.node.todo;
      if (!a.node.todo) a.node.done = false;
      commit(a.node.id);
      return;
    }
    case 'm-del': {
      const a = activeLine();
      if (!a) { toast('先点一行主题'); return; }
      const next = model.removeAt(get(ui.openId).outline, a.i);
      ui.mLine = null;
      commit(next);
      return;
    }
    case 'm-blur':
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      return;
    case 'm-add-node': {
      const doc = get(ui.openId);
      if (!doc) return;
      const nn = { id: model.nid('t'), text: '', level: 0, done: false, collapsed: false };
      doc.outline.push(nn);
      touch(doc.id);
      save();
      ui.pendingFocus = nn.id;
      ui.mScroll = 0;
      go(`/doc/${doc.id}`);
      return;
    }
    case 'm-export': exportJSON(); return;
    case 'm-about': toast('幕布 · 网站版 v0.1 · 数据存在服务器'); return;
    case 'm-soon': toast(actEl.dataset.msg || '还没做'); return;

    /* 账号 */
    case 'auth-mode':
      session.mode = session.mode === 'login' ? 'register' : 'login';
      session.error = '';
      renderAuth();
      return;
    case 'logout':
      session.user = null;
      store.clearCache();
      cloud.logout().catch(() => {});
      location.replace(location.pathname);
      return;

    default: return;
  }
});

function closeLineMenu() {
  ui.lineMenu = null;
  ui.selLine = null;
  touch(ui.openId);
  save();
  render();
}

function setLineProp(key, value) {
  const n = cur().outline[ui.lineMenu.i];
  if (!n) { ui.lineMenu = null; return; }
  if (value) n[key] = value; else delete n[key];
  closeLineMenu();
}

function confirmDialog() {
  const input = $('#dlgInput');
  const value = input ? input.value.trim() : '';
  const d = ui.dialog;
  if (!d) return;
  if (!value) { if (input) input.focus(); return; }

  if (d.mode === 'rename') {
    store.renameNode(d.id, value);
    ui.dialog = null;
    render();
    return;
  }
  const node = store.createNode(d.mode === 'folder' ? 'folder' : 'doc', value, d.parent || null);
  ui.dialog = null;
  if (node.type === 'doc') {
    ui.focusId = null;
    ui.docScroll = 0;
    go(`/doc/${node.id}`);
  } else {
    store.expand(node.id);
    render();
  }
}

/* 搜索 */
function closeSearch(id) {
  ui.search = null;
  if (id) {
    ui.focusId = null;
    addRecent(id);
    touch(id);
    ui.docScroll = 0;
    go(`/doc/${id}`);
  } else {
    render();
  }
}

/* ---------------- 输入 ---------------- */
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t.dataset && !t.classList) return;

  if (t.dataset.title) {
    const doc = cur();
    if (!doc) return;
    if (t.dataset.title === 'theme' && ui.focusId) {
      const f = focusRange(doc.outline, ui.focusId);
      if (f) f.node.text = readText(t);
    } else {
      doc.name = readText(t) || '无标题';
      const nm = root.querySelector('.tr.on .nm');
      if (nm) nm.textContent = doc.name;
    }
    touch(doc.id);
    return;
  }

  if (t.dataset.docdesc) {
    const doc = cur();
    if (!doc) return;
    if (ui.focusId) {
      const f = focusRange(doc.outline, ui.focusId);
      if (f) f.node.desc = readText(t);
    } else {
      doc.desc = readText(t);
    }
    touch(doc.id);
    return;
  }

  if (t.dataset.desc !== undefined && t.dataset.desc !== '') {
    const n = cur().outline[+t.dataset.desc];
    if (n) { n.desc = readText(t); touch(ui.openId); }
    return;
  }

  if (t.classList.contains('tx')) {
    const line = t.closest('.ln');
    const n = cur().outline[+line.dataset.idx];
    if (n) { n.text = readText(t); touch(ui.openId); }
  }
});

/* ---------------- 键盘 ---------------- */
document.addEventListener('keydown', (e) => {
  const meta = e.ctrlKey || e.metaKey;

  if (meta && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openSearch();
    return;
  }
  if (meta && e.altKey && e.shiftKey && e.key === '.') {
    e.preventDefault();
    if (cur()) { model.collapseAll(cur().outline); commit(); }
    return;
  }

  if (ui.search) {
    const s = ui.search;
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); s.active = Math.min(s.active + 1, s.hits.length - 1); render(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); s.active = Math.max(s.active - 1, 0); render(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const hit = s.hits[s.active];
      if (hit) closeSearch(hit.id);
      return;
    }
    return;
  }

  if (ui.dialog) {
    if (e.key === 'Escape') { e.preventDefault(); ui.dialog = null; render(); return; }
    if (e.key === 'Enter') { e.preventDefault(); confirmDialog(); return; }
    return;
  }

  if (ui.mPrompt) {
    if (e.key === 'Escape') { e.preventDefault(); ui.mPrompt = null; render(); return; }
    if (e.key === 'Enter') { e.preventDefault(); confirmPrompt(); return; }
    return;
  }

  if (e.key === 'Escape') {
    if (ui.mSheet || ui.mNode) {
      ui.mSheet = false;
      ui.mNode = null;
      render();
      return;
    }
    if (ui.lineMenu || ui.newMenu || ui.sortMenu || ui.levelMenu || ui.nodeMenu) {
      closeMenus();
      ui.lineMenu = null;
      render();
    }
    return;
  }

  const t = e.target;
  // 卡片这类 role=button 的元素，回车 / 空格等同点击
  if ((e.key === 'Enter' || e.key === ' ') && t.dataset && t.dataset.act && t.getAttribute('role') === 'button') {
    e.preventDefault();
    t.click();
    return;
  }
  // 移动端标题是单行，回车直接收键盘
  if (t.classList && t.classList.contains('mi-title') && e.key === 'Enter') {
    e.preventDefault();
    t.blur();
    return;
  }
  if (!t.classList || !t.classList.contains('tx')) return;
  const line = t.closest('.ln');
  if (!line) return;
  const idx = +line.dataset.idx;
  const ol = cur().outline;

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const nn = model.insertSibling(ol, idx);
    commit(nn.id);
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    model.setIndent(ol, idx, e.shiftKey ? -1 : 1);
    commit(ol[idx].id);
    return;
  }
  if (e.key === 'Backspace' && readText(t) === '') {
    e.preventDefault();
    const next = model.removeAt(ol, idx);
    if (next) commit(next);
    return;
  }
  if (e.key === 'ArrowUp' && !e.shiftKey) {
    const prev = line.previousElementSibling;
    if (prev && prev.classList.contains('ln')) { e.preventDefault(); focusLine(prev.dataset.nid); }
    return;
  }
  if (e.key === 'ArrowDown' && !e.shiftKey) {
    const next = line.nextElementSibling;
    if (next && next.classList.contains('ln')) { e.preventDefault(); focusLine(next.dataset.nid, false); }
    return;
  }
});

/* 搜索框输入 */
document.addEventListener('input', (e) => {
  if (e.target.id !== 'searchInput' || !ui.search) return;
  ui.search.q = e.target.value;
  ui.search.hits = computeHits(e.target.value);
  ui.search.active = 0;
  const list = root.querySelector('.search-list');
  if (list) list.innerHTML = searchHitsHTML(ui.search.hits, 0, ui.search.q);
});

/* 记录滚动位置，重渲染后还原 */
document.addEventListener('scroll', (e) => {
  if (e.target.id === 'docScroll') ui.docScroll = e.target.scrollTop;
  if (e.target.classList && e.target.classList.contains('mi-doc-body')) ui.mScroll = e.target.scrollTop;
}, true);

/* 记下正在编辑的主题，移动端底部工具栏作用于它 */
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!t.classList || !t.classList.contains('tx')) return;
  const line = t.closest('.ln');
  if (line) ui.mLine = +line.dataset.idx;
});

/* 右键：侧栏与列表里的节点直接出菜单 */
document.addEventListener('contextmenu', (e) => {
  const holder = e.target.closest('[data-node]');
  if (!holder) return;
  e.preventDefault();
  const id = holder.dataset.node;
  if (!get(id)) return;
  const box = place({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }, 190, 130);
  closeMenus();
  ui.nodeMenu = { id, ...box };
  render();
});

function closeAllPopovers() {
  closeMenus();
  ui.lineMenu = null;
  ui.selLine = null;
  ui.search = null;
  ui.dialog = null;
  ui.mSheet = false;
  ui.mNode = null;
  ui.mPrompt = null;
}

/* 登录 / 注册提交 */
document.addEventListener('submit', async (e) => {
  if (!e.target || e.target.id !== 'authForm') return;
  e.preventDefault();

  const email = ($('#authEmail') || {}).value || '';
  const password = ($('#authPass') || {}).value || '';
  session.email = email.trim();
  session.error = '';

  if (!session.email || !password) {
    session.error = '邮箱和密码都要填';
    renderAuth();
    return;
  }
  if (session.mode === 'register' && password.length < 8) {
    session.error = '密码至少 8 位';
    renderAuth();
    return;
  }

  session.busy = true;
  renderAuth();
  try {
    const { user } = session.mode === 'register'
      ? await cloud.register(session.email, password)
      : await cloud.login(session.email, password);
    session.user = user;
    session.busy = false;
    session.error = '';
    await pullInto(user);
    startApp();
  } catch (err) {
    session.busy = false;
    session.error = err.message || '登录失败';
    renderAuth();
  }
});

window.addEventListener('popstate', () => {
  closeAllPopovers();
  render();
});
/* 页面已打开时点老链接（只改 hash）也要迁移过来 */
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/')) return;
  history.replaceState(null, '', location.hash.slice(1) || '/');
  closeAllPopovers();
  render();
});
window.addEventListener('beforeunload', store.flush);
window.addEventListener('online', () => { if (session.user) schedulePush(); });
window.addEventListener('resize', () => {
  const had = ui.drawer || ui.lineMenu || ui.newMenu || ui.sortMenu || ui.levelMenu || ui.nodeMenu;
  closeAllPopovers();
  ui.drawer = false;
  if (had) render();
});
// 跨过断点要换整套外壳：手机是 dock + 卡片，桌面是侧栏 + 大纲
MOBILE.addEventListener('change', () => {
  closeAllPopovers();
  render();
});

store.onSaveStatus((status) => {
  const el = root.querySelector('[data-saved]');
  const label = status === 'saving' ? '保存中…'
    : status === 'offline' ? '未同步'
    : status === 'error' ? '未保存'
    : '已保存';
  if (el) {
    el.textContent = label;
    el.classList.toggle('busy', status === 'saving');
  }
  const mMeta = root.querySelector('[data-sync]');
  if (mMeta) mMeta.textContent = status === 'saving' ? '同步中' : status === 'offline' ? '未同步' : '';
});

/* ---------------- 登录页 ---------------- */
function renderAuth(mode) {
  if (mode) session.mode = mode;
  root.innerHTML = authHTML();
  const input = $('#authEmail');
  if (input && !session.busy) input.focus();
}

/* ---------------- 与服务器同步 ---------------- */
let syncing = false;
let dirty = false;
let syncTimer = null;

function schedulePush() {
  if (!session.user) return;
  dirty = true;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => pushNow(), 900);
}

async function pushNow() {
  if (!session.user) return;
  if (syncing) { dirty = true; return; }
  syncing = true;
  const doc = store.serialize();
  try {
    const res = await cloud.put(doc, session.rev);
    session.rev = res.rev;
    session.offline = false;
    store.markPending(false);
    store.setStatus('saved');
  } catch (err) {
    if (err.status === 409) {
      // 另一处先写了：拉最新覆盖，宁可丢这次改动也不制造分叉
      const remote = await cloud.state().catch(() => null);
      if (remote && remote.rev > 0) {
        session.rev = remote.rev;
        store.applyDoc({ ...remote.doc, owner: session.user.id });
        store.markPending(false);
        store.setStatus('saved');
        render();
        toast('另一处改过，已同步到最新');
      } else {
        session.offline = true;
        store.setStatus('offline');
      }
    } else if (err.status === 401) {
      session.user = null;
      renderAuth('login');
      toast('登录过期，请重新登录');
    } else {
      session.offline = true;
      store.setStatus('offline');
    }
  } finally {
    syncing = false;
    if (dirty) { dirty = false; schedulePush(); }
  }
}

/** 登录后取服务器上的数据；服务器为空时把本机这份当初始内容推上去 */
async function pullInto(user) {
  const remote = await cloud.state();
  const cachedOwner = store.getOwner();
  const localPending = store.hasPending();

  if (remote.rev > 0) {
    session.rev = remote.rev;
    store.setOwner(user.id);
    // 上次关页前有改动没推出去：先把本机这份补传，再继续
    if (localPending && cachedOwner === user.id) {
      await pushNow();
      if (session.rev > remote.rev) toast('上次未同步的改动已补传');
      return;
    }
    store.applyDoc({ ...remote.doc, owner: user.id });
    return;
  }

  if (!cachedOwner || cachedOwner === user.id) {
    store.setOwner(user.id);
    session.rev = 0;
    await pushNow();
    return;
  }

  // 本机缓存属于别的账号：丢掉，用空白示例起步
  store.clearCache();
  const { buildSeed } = await import('./seed.js');
  store.applyDoc({ ...buildSeed(), owner: user.id });
  store.setOwner(user.id);
  session.rev = 0;
  await pushNow();
}

function startApp() {
  store.onFlush(schedulePush);
  render();
}

/* 老链接 /#/doc/d7 → /doc/d7 */
function migrateHashLink() {
  const h = location.hash || '';
  if (h.startsWith('#/')) {
    const path = h.slice(1) || '/';
    history.replaceState(null, '', path);
  }
}

async function boot() {
  store.load();
  root.innerHTML = splashHTML();

  let me;
  try {
    me = await cloud.me();
  } catch (err) {
    // 服务器连不上：先按离线模式用本地缓存，改动会显示「未同步」
    session.offline = true;
    session.user = { id: store.getOwner() || 'local', email: '离线模式' };
    startApp();
    toast('连不上服务器，改动只存本机');
    return;
  }

  if (!me.user) { session.user = null; renderAuth('login'); return; }

  session.user = me.user;
  try {
    await pullInto(me.user);
  } catch (err) {
    session.offline = true;
  }
  startApp();
}

migrateHashLink();
boot();
