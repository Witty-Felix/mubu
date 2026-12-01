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

/** 只存在内存里的界面状态 */
export const ui = {
  view: 'all',
  openId: '',
  folderId: null,
  drawer: false,
  sideOpen: true,
  dialog: null,
  search: null,
  toast: null,
  lineMenu: null,
  nodeMenu: null,
  levelMenu: false,
  newMenu: false,
  sortMenu: false,
  selLine: null,
  descEdit: null,
  focusId: null,
  docScroll: 0,
  mapZoom: 1,
  pendingFocus: null,
  /* 移动端 */
  mSheet: false,
  mNode: null,
  mPrompt: null,
  mLine: null,
  mScroll: 0,
};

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
/* 本地只当缓存：真正的事实放在服务器，owner 用来区分是谁的缓存 */
let timer = null;
let status = 'idle';
let statusListener = null;
let flushHook = null;
let owner = null;
let frozen = false;
/* 有改动还没确认送到服务器：退出前没推完时，下次启动要以本机为准 */
let pendingSend = false;

export function onSaveStatus(fn) { statusListener = fn; }
export function onFlush(fn) { flushHook = fn; }

function emit() { if (statusListener) statusListener(status); }

export function setStatus(next) {
  status = next;
  emit();
}

export function getOwner() { return owner; }

export function serialize() {
  return {
    v: 1, owner, ws: state.ws, nodes: state.nodes, roots: state.roots,
    recent: state.recent, prefs: state.prefs, savedAt: Date.now(),
    pending: pendingSend,
  };
}

export const hasPending = () => pendingSend;

/** 记录「待送出」并把这份状态落到缓存，供下次启动判断谁更新 */
export function markPending(value) {
  pendingSend = !!value;
  try { localStorage.setItem(KEY, JSON.stringify(serialize())); } catch {}
}

export function save() {
  if (frozen) return;
  status = 'saving';
  emit();
  clearTimeout(timer);
  timer = setTimeout(flush, 320);
}

export function flush() {
  clearTimeout(timer);
  timer = null;
  if (frozen) return;
  pendingSend = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(serialize()));
  } catch (err) {
    console.warn('本地缓存写入失败', err);
  }
  emit();
  if (flushHook) flushHook();
}

/** 读缓存；返回缓存里的 owner（没有缓存返回 null） */
export function load() {
  let data = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) data = JSON.parse(raw);
  } catch (err) {
    console.warn('本地缓存损坏，已丢弃', err);
  }
  if (!data || data.v !== 1 || !data.nodes) {
    data = buildSeed();
    owner = null;
    pendingSend = false;
  } else {
    owner = data.owner || null;
    pendingSend = !!data.pending;
  }
  applyDoc(data);
  return owner;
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
  if (doc.owner !== undefined) owner = doc.owner;
}

export function setOwner(id) { owner = id; }

export function clearCache() {
  // 退出登录：先冻住，避免 beforeunload 的 flush 又把缓存写回去
  frozen = true;
  clearTimeout(timer);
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
