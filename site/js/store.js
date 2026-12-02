import { buildSeed } from './seed.js';
import { mkOutline, nid } from './model.js';

const KEY = 'mubu.site.v1';

export const state = {
  ws: '',
  nodes: {},
  roots: [],
  recent: [],
  prefs: { expanded: [], sort: 'custom', listView: false },
};

/** 只存在内存里的界面状态。
    字段按归属分三族（owner 拥有写权限）：
      - shared.*  : 跨壳共享（focusId / search / pendingFocus / toast / dialog）
      - desktop.* : 桌面壳私有（drawer / sideOpen / lineMenu / nodeMenu / newMenu / sortMenu / levelMenu / selLine / descEdit / docScroll / mapZoom / view / openId / folderId）
      - mobile.*  : 手机壳私有（mSheet / mNode / mPrompt / mLine / mScroll / mEditing / mPanel / mFind / mHistory）
    为了兼容现有 ui.xxx 访问，所有字段直接铺在 ui 对象上；
    但每族的「重置」由各自的工厂函数负责，owner 模块只调用 reset 即可。 */

function createSharedUi() {
  return {
    focusId: null,
    pendingFocus: null,
    search: null,
    toast: null,
    dialog: null,
  };
}

function createDesktopUi() {
  return {
    view: 'all',
    openId: '',
    folderId: null,
    drawer: false,
    sideOpen: true,
    lineMenu: null,
    nodeMenu: null,
    levelMenu: false,
    newMenu: false,
    sortMenu: false,
    selLine: null,
    descEdit: null,
    docScroll: 0,
    mapZoom: 1,
  };
}

function createMobileUi() {
  return {
    mSheet: false,
    mNode: null,
    mPrompt: null,
    mLine: null,
    mScroll: 0,
    mEditing: false,
    mPanel: null,
    mFind: null,
    mHistory: { undo: false, redo: false },
  };
}

export const ui = {
  ...createSharedUi(),
  ...createDesktopUi(),
  ...createMobileUi(),
};

/** 把手机族的字段一次性重置（mobile-editor.reset 用） */
export function resetMobileUi() {
  Object.assign(ui, createMobileUi());
}

/* ---------- 读 ---------- */
export const get = (id) => state.nodes[id] || null;

export function kids(parent) {
  return Object.values(state.nodes).filter(n => n.parent === parent);
}

export function sortedBy(items) {
  switch (state.prefs.sort) {
    case 'title': return items.slice().sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    case 'ct': return items.slice().sort((a, b) => b.createdAt - a.createdAt);
    case 'mt': return items.slice().sort((a, b) => b.updatedAt - a.updatedAt);
    default: return items;
  }
}

export function pathOf(id) {
  const out = [];
  let n = get(id);
  let guard = 0;
  while (n && n.parent && guard++ < 40) {
    n = get(n.parent);
    if (!n) break;
    out.unshift(n);
  }
  return out;
}

/* ---------- 写 ---------- */
function nowTs() { return Date.now(); }

export function createNode(type, name, parent) {
  const id = nid(type === 'doc' ? 'd' : 'f');
  const ts = nowTs();
  state.nodes[id] = {
    id, type, name, parent: parent || null,
    createdAt: ts, updatedAt: ts,
    ...(type === 'doc' ? { outline: mkOutline([[0, '第一个主题']]), desc: '' } : {}),
  };
  if (!parent) state.roots.push(id);
  if (parent) expand(parent);
  touch(id);
  if (type === 'doc') addRecent(id);
  return state.nodes[id];
}

export function renameNode(id, name) {
  const n = get(id);
  if (!n) return;
  n.name = name;
  touch(id);
}

export function removeNode(id) {
  const n = get(id);
  if (!n) return;
  const walk = (pid) => {
    kids(pid).forEach(c => { walk(c.id); delete state.nodes[c.id]; });
  };
  walk(id);
  delete state.nodes[id];
  state.roots = state.roots.filter(x => x !== id);
  state.recent = state.recent.filter(x => x !== id);
  save();
}

export function touch(id) {
  const n = get(id);
  if (n) n.updatedAt = nowTs();
  save();
}

export function addRecent(id) {
  state.recent = [id, ...state.recent.filter(x => x !== id)].slice(0, 8);
}

export function expand(id) {
  if (!state.prefs.expanded.includes(id)) state.prefs.expanded.push(id);
}

export function toggleExpanded(id) {
  const i = state.prefs.expanded.indexOf(id);
  if (i >= 0) state.prefs.expanded.splice(i, 1);
  else state.prefs.expanded.push(id);
  save();
}

/* ---------- 持久化 ---------- */
let timer = null;
let status = 'idle';
let statusListener = null;
let flushHook = null;
let owner = null;
let frozen = false;
let pendingSend = false;
let baseRev = null;
let generation = 0;
let conflict = false;

export const getStatus = () => status;
export const getBaseRev = () => baseRev;
export const getGeneration = () => generation;
export const getOwner = () => owner;
export const hasPending = () => pendingSend;
export const hasConflict = () => conflict;

export function onSaveStatus(fn) { statusListener = fn; }
export function onFlush(fn) { flushHook = fn; }

export function setStatus(next) {
  if (next === status) return;
  status = next;
  statusListener?.(status);
}

export function workspaceDoc() {
  const { ws, nodes, roots, recent, prefs } = state;
  return { v: 1, ws, nodes, roots, recent, prefs };
}

function serialize() {
  return { ...workspaceDoc(), owner, savedAt: Date.now(), pending: pendingSend, baseRev, conflict };
}

function draftKey(id) { return `${KEY}.draft.${id}`; }

function writeCache(key = KEY) {
  try {
    localStorage.setItem(key, JSON.stringify(serialize()));
    return true;
  } catch (err) {
    console.warn('本地缓存写入失败', err);
    return false;
  }
}

function readCache(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (data?.v === 1 && data.nodes) return data;
  } catch (err) {
    console.warn('本地缓存读取失败', err);
  }
  return null;
}

export function save() {
  if (frozen) return;
  generation += 1;
  pendingSend = true;
  if (!conflict && status !== 'offline') setStatus('saving');
  clearTimeout(timer);
  timer = setTimeout(flush, 320);
}

export function flush() {
  clearTimeout(timer);
  timer = null;
  if (frozen || !pendingSend) return;
  writeCache();
  flushHook?.();
}

function useCache(data) {
  clearTimeout(timer);
  timer = null;
  generation += 1;
  owner = data?.owner || null;
  pendingSend = !!data?.pending;
  baseRev = Number.isInteger(data?.baseRev) && data.baseRev >= 0 ? data.baseRev : null;
  conflict = pendingSend && !!data?.conflict;
  applyDoc(data || buildSeed());
}

export function load() {
  frozen = false;
  useCache(readCache(KEY));
}

export function useAccount(id) {
  if (id === owner) return;
  if (owner && pendingSend) writeCache(draftKey(owner));
  const parked = readCache(draftKey(id));
  if (parked || owner) useCache(parked);
  owner = id;
}

export function adoptWorkspace(doc, rev, pending = false) {
  clearTimeout(timer);
  timer = null;
  generation += 1;
  applyDoc(doc);
  baseRev = rev;
  pendingSend = pending;
  conflict = false;
  if (writeCache() && owner) {
    try { localStorage.removeItem(draftKey(owner)); } catch {}
  }
  setStatus(pending ? 'saving' : 'saved');
}

export function confirmPush(rev, submittedGeneration) {
  baseRev = rev;
  pendingSend = generation !== submittedGeneration;
  if (writeCache() && owner) {
    try { localStorage.removeItem(draftKey(owner)); } catch {}
  }
  setStatus(pendingSend ? 'saving' : 'saved');
}

export function retainConflict() {
  pendingSend = true;
  conflict = true;
  writeCache();
  setStatus('conflict');
}

/** 用一份完整文档替换当前状态（来自服务器或缓存） */
export function applyDoc(doc) {
  if (!doc || !doc.nodes) return;
  state.ws = doc.ws || '我的知识库';
  state.nodes = doc.nodes;
  state.roots = Array.isArray(doc.roots) && doc.roots.length
    ? doc.roots.filter(id => state.nodes[id])
    : Object.values(state.nodes).filter(n => !n.parent).map(n => n.id);
  state.recent = (doc.recent || []).filter(id => state.nodes[id]);
  state.prefs = {
    expanded: ((doc.prefs && doc.prefs.expanded) || []).filter(id => state.nodes[id]),
    sort: (doc.prefs && doc.prefs.sort) || 'custom',
    listView: !!(doc.prefs && doc.prefs.listView),
  };
}

export function clearCache() {
  frozen = true;
  clearTimeout(timer);
  if (pendingSend && !writeCache(owner ? draftKey(owner) : KEY)) return;
  if (pendingSend && !owner) return;
  try { localStorage.removeItem(KEY); } catch {}
  owner = null;
}

/* ---------- 展示用 ---------- */
export function relTime(ts) {
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.round(h / 24);
  if (d === 1) return '昨天';
  if (d < 30) return `${d} 天前`;
  const mo = Math.round(d / 30);
  return mo < 12 ? `${mo} 个月前` : `${Math.round(mo / 12)} 年前`;
}

/** 绝对时间：2026/12/01 19:29（移动端卡片底部时间） */
export function fmtTime(ts) {
  const d = new Date(ts);
  const p = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 本机已用字节数，移动端「我的」页展示用 */
export function storageBytes() {
  try {
    const raw = localStorage.getItem(KEY) || '';
    return new Blob([raw]).size;
  } catch { return 0; }
}
