import * as store from './store.js';
import { nid } from './model.js';

export function createSync(cloud, { currentUser, onExpired }) {
  let account = null;
  let ready = false;
  let sending = false;
  let loading = null;
  let timer = null;

  const isCurrent = (user) => !!user && account === user && currentUser() === user;

  function failed(err) {
    if (err.status === 401) {
      ready = false;
      onExpired();
    } else if (!store.hasConflict()) {
      store.setStatus('offline');
    }
  }

  function schedule() {
    if (!ready || !isCurrent(account) || !store.hasPending() || store.hasConflict()) return;
    clearTimeout(timer);
    timer = setTimeout(push, 900);
  }

  async function push() {
    clearTimeout(timer);
    timer = null;
    const user = account;
    if (!ready || !isCurrent(user) || sending || !store.hasPending() || store.hasConflict()) return;
    if (store.getBaseRev() === null) return;

    sending = true;
    const generation = store.getGeneration();
    store.setStatus('saving');
    try {
      const result = await cloud.put(store.workspaceDoc(), store.getBaseRev());
      if (isCurrent(user)) store.confirmPush(result.rev, generation);
    } catch (err) {
      if (!isCurrent(user)) return;
      if (err.status === 409) store.retainConflict();
      else failed(err);
    } finally {
      sending = false;
      if (generation !== store.getGeneration()) schedule();
    }
  }

  function pull(user) {
    if (loading?.user === user) return loading.promise;
    const promise = load(user).finally(() => {
      if (loading?.promise === promise) loading = null;
    });
    loading = { user, promise };
    return promise;
  }

  async function load(user) {
    clearTimeout(timer);
    account = user;
    ready = false;
    store.useAccount(user.id);
    if (store.hasConflict()) store.setStatus('conflict');

    let remote;
    try {
      remote = await cloud.state();
    } catch (err) {
      if (isCurrent(user)) failed(err);
      return;
    }
    if (!isCurrent(user)) return;
    ready = true;

    if (store.hasPending()) {
      const base = store.getBaseRev();
      if (store.hasConflict() || (base !== remote.rev && !(base === null && remote.rev === 0))) {
        store.retainConflict();
        return;
      }
      if (base === null) store.adoptWorkspace(store.workspaceDoc(), 0, true);
      await push();
    } else if (remote.rev > 0) {
      store.adoptWorkspace(remote.doc, remote.rev);
    } else {
      store.adoptWorkspace(store.workspaceDoc(), 0, true);
      await push();
    }
  }

  async function recover() {
    const user = account;
    if (!isCurrent(user) || !store.hasConflict()) return null;
    let remote;
    try {
      remote = await cloud.state();
    } catch (err) {
      if (isCurrent(user)) failed(err);
      throw err;
    }
    if (!isCurrent(user) || !store.hasConflict()) return null;

    // 请求期间仍可编辑，合并时取最新的本机草稿。
    const { doc, count, firstId } = recoverCopies(store.workspaceDoc(), remote.doc);
    ready = true;
    store.adoptWorkspace(doc, remote.rev, count > 0);
    if (count > 0) void push();
    return { count, firstId };
  }

  return { pull, schedule, recover, active: () => isCurrent(account), ready: () => ready && isCurrent(account) };
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function documentContent({ createdAt, updatedAt, ...doc }) {
  return JSON.stringify(canonical(doc));
}

export function recoverCopies(local, remote) {
  const workspace = remote || { v: 1, ws: '我的知识库', nodes: {}, roots: [], recent: [], prefs: {} };
  const nodes = { ...workspace.nodes };
  const ids = [];
  const ts = Date.now();
  for (const draft of Object.values(local.nodes)) {
    if (draft.type !== 'doc') continue;
    const online = Object.hasOwn(nodes, draft.id) && nodes[draft.id];
    if (online && documentContent(draft) === documentContent(online)) continue;
    let id;
    do { id = nid('d'); } while (Object.hasOwn(nodes, id) || Object.hasOwn(local.nodes, id));
    nodes[id] = { ...draft, id, parent: null, name: `${draft.name || '无标题'}（本机草稿）`, createdAt: ts, updatedAt: ts };
    ids.push(id);
  }
  const roots = workspace.roots?.length ? workspace.roots : Object.values(workspace.nodes).filter(node => !node.parent).map(node => node.id);
  const doc = { ...workspace, nodes, roots: [...roots, ...ids] };
  return { doc, count: ids.length, firstId: ids[0] };
}
