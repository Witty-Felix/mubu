/* 同步器：状态机驱动。
   业务规则：
     - 只在状态 = READY 且 store 有 pending 时才能 push
     - 409 时比对内容：内容一致采纳云端，否则进 CONFLICT
     - 加载期间检测到本地冲突草稿直接进 CONFLICT（保留 draft）
     - 老缓存 baseRev=null 用当前 rev 补传，不算冲突（commit 04cad9c 的修复）
   这个模块对外只暴露 4 个函数：pull / schedule / recover / active。
   所有"我现在能不能 push"的推断都在状态机里，不再散落在 push/load/recover 里。 */

import * as store from './store.js';
import { nid } from './model.js';
import { createSyncMachine, STATE, ACTION } from './sync-machine.js';

export function createSync(cloud, { currentUser, onExpired }) {
  let account = null;
  let loading = null;
  let timer = null;
  const machine = createSyncMachine();

  const isCurrent = (user) => !!user && account === user && currentUser() === user;

  function failed(err) {
    if (err.status === 401) {
      onExpired();
      machine.send(ACTION.LOGOUT);
    } else if (!store.hasConflict()) {
      machine.send(ACTION.LOAD_FAIL);
      store.setStatus('offline');
    }
  }

  function schedule() {
    if (machine.state() !== STATE.READY) return;
    if (!isCurrent(account) || !store.hasPending() || store.hasConflict()) return;
    clearTimeout(timer);
    timer = setTimeout(push, 900);
  }

  async function push() {
    clearTimeout(timer);
    timer = null;
    const user = account;
    if (machine.state() !== STATE.READY) return;
    if (!isCurrent(user) || !store.hasPending() || store.hasConflict()) return;
    if (store.getBaseRev() === null) return;

    machine.send(ACTION.PUSH);
    store.setStatus('saving');
    const generation = store.getGeneration();
    try {
      const result = await cloud.put(store.workspaceDoc(), store.getBaseRev());
      if (isCurrent(user)) {
        store.confirmPush(result.rev, generation);
        machine.send(ACTION.PUSH_OK);
      }
    } catch (err) {
      if (!isCurrent(user)) return;
      if (err.status === 409) {
        // 只是「打开过」也会把 updatedAt 推上去。内容一致就别拿它当冲突打扰用户。
        const remote = await cloud.state().catch(() => null);
        if (isCurrent(user) && remote && workspaceContent(store.workspaceDoc()) === workspaceContent(remote.doc)) {
          store.adoptWorkspace(remote.doc, remote.rev);
          machine.send(ACTION.PUSH_OK);
          return;
        }
        if (isCurrent(user)) {
          store.retainConflict();
          machine.send(ACTION.PUSH_CONFLICT);
        }
      } else {
        machine.send(ACTION.PUSH_FAIL);
        failed(err);
      }
    } finally {
      if (generation !== store.getGeneration()) schedule();
    }
  }

  function pull(user) {
    if (loading && user && loading.user === user) return loading.promise;
    const promise = load(user).finally(() => {
      if (loading?.promise === promise) loading = null;
    });
    loading = { user, promise };
    return promise;
  }

  async function load(user) {
    clearTimeout(timer);
    account = user;
    machine.send(ACTION.LOAD);
    store.useAccount(user.id);
    if (store.hasConflict()) {
      store.setStatus('conflict');
      machine.send(ACTION.PUSH_CONFLICT);
    }

    let remote;
    try {
      remote = await cloud.state();
    } catch (err) {
      if (isCurrent(user)) failed(err);
      return;
    }
    if (!isCurrent(user)) return;

    if (store.hasPending()) {
      const base = store.getBaseRev();
      if (store.hasConflict()) {
        store.retainConflict();
        machine.send(ACTION.PUSH_CONFLICT);  // 从 LOADING 进 CONFLICT
        return;
      }
      if (base !== null && base !== remote.rev) {
        // 基线落后但内容一致（多半只是「打开过」推了新时间戳）：直接采纳云端，别报冲突
        if (workspaceContent(store.workspaceDoc()) === workspaceContent(remote.doc)) {
          store.adoptWorkspace(remote.doc, remote.rev);
          machine.send(ACTION.LOAD_OK);
          return;
        }
        store.retainConflict();
        machine.send(ACTION.PUSH_CONFLICT);
        return;
      }
      if (base === null) store.adoptWorkspace(store.workspaceDoc(), remote.rev, true);
      machine.send(ACTION.LOAD_OK);
      await push();
    } else if (remote.rev > 0) {
      store.adoptWorkspace(remote.doc, remote.rev);
      machine.send(ACTION.LOAD_OK);
    } else {
      store.adoptWorkspace(store.workspaceDoc(), 0, true);
      machine.send(ACTION.LOAD_OK);
      await push();
    }
  }

  async function recover() {
    const user = account;
    if (!isCurrent(user) || machine.state() !== STATE.CONFLICT) return null;
    let remote;
    try {
      remote = await cloud.state();
    } catch (err) {
      if (isCurrent(user)) failed(err);
      throw err;
    }
    if (!isCurrent(user) || machine.state() !== STATE.CONFLICT) return null;

    // 请求期间仍可编辑，合并时取最新的本机草稿。
    const { doc, count, firstId } = recoverCopies(store.workspaceDoc(), remote.doc);
    store.adoptWorkspace(doc, remote.rev, count > 0);
    machine.send(ACTION.RECOVERED);
    if (count > 0) void push();
    return { count, firstId };
  }

  return {
    pull, schedule, recover,
    active: () => isCurrent(account),
    ready: () => machine.state() === STATE.READY && isCurrent(account),
    /** 调试/测试用 */
    _machine: machine,
  };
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

/** 整份工作区的内容指纹：忽略文档创建/更新时间、最近列表与展开态排序差异 */
function workspaceContent(doc) {
  const nodes = Object.fromEntries(Object.entries(doc.nodes || {}).map(([id, node]) => [id, documentContent(node)]));
  const prefs = {
    expanded: [...(doc.prefs?.expanded || [])].sort(),
    sort: doc.prefs?.sort || 'custom',
    listView: !!doc.prefs?.listView,
  };
  return JSON.stringify(canonical({ ws: doc.ws, nodes, roots: doc.roots || [], prefs }));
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
