import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as store from '../../site/js/store.js';
import { createSync } from '../../site/js/sync.js';
import { syncStatus } from '../../site/js/sync-status.js';
import { createMemoryStorage, createWorkspaceRepository } from '../../site/js/workspace-repository.js';

const alice = { id: 'alice' };
const bob = { id: 'bob' };
let workspace;

function doc(text) {
  return {
    v: 1, ws: '测试工作区', roots: ['original'], recent: [], prefs: {},
    nodes: {
      original: {
        id: 'original', type: 'doc', name: '笔记', parent: null,
        outline: [{ id: 'line', level: 0, text }],
      },
    },
  };
}

function currentText() { return workspace.readDoc().nodes.original.outline[0].text; }
function editText(text) {
  workspace.readDoc().nodes.original.outline[0].text = text;
  workspace.save();
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fakeCloud(rev, text) {
  let remote = { rev, doc: doc(text) };
  const writes = [];
  return {
    reads: 0,
    writes,
    advance(rev, text) { remote = { rev, doc: doc(text) }; },
    inspect: () => remote,
    async state() { this.reads += 1; return structuredClone(remote); },
    async put(snapshot, base) {
      writes.push({ doc: structuredClone(snapshot), base });
      if (base !== remote.rev) throw Object.assign(new Error('版本冲突'), { status: 409 });
      remote = { rev: base + 1, doc: structuredClone(snapshot) };
      return { rev: remote.rev };
    },
  };
}

function attach(cloud, user = alice, repo = workspace) {
  const sync = createSync(cloud, {
    currentUser: () => user,
    onExpired: () => { throw new Error('测试会话意外失效'); },
    workspace: repo,
  });
  repo.onFlush(sync.schedule);
  return sync;
}

async function pushNow(sync, { mock }) {
  workspace.flush();
  mock.timers.tick(900);
  await sync.whenIdle();
}

beforeEach(() => {
  workspace = createWorkspaceRepository({
    storage: createMemoryStorage(),
    readDoc: store.workspaceDoc,
    applyDoc: store.applyDoc,
  });
  workspace.replace(doc('初始内容'), { owner: alice.id, baseRev: 1 });
  syncStatus.reset();
  workspace.onFlush(null);
});

test('保存冲突保留本机草稿，重载后仍可恢复为独立副本', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const cloud = fakeCloud(1, '初始内容');
  const sync = attach(cloud);
  await sync.pull(alice);
  assert.equal(workspace.getBaseRev(), 1);
  await pushNow(sync, { mock });
  assert.equal(cloud.writes.length, 0);

  cloud.advance(2, '另一台设备的内容');
  editText('本机草稿');
  await pushNow(sync, { mock });
  assert.equal(syncStatus.get(), 'conflict');
  assert.equal(currentText(), '本机草稿');
  assert.equal(cloud.reads, 2);
  assert.equal(cloud.writes[0].base, 1);

  workspace.load();
  const restarted = attach(cloud);
  await restarted.pull(alice);
  assert.equal(cloud.writes.length, 1);
  assert.equal(currentText(), '本机草稿');

  const { count, firstId } = await restarted.recover();
  await restarted.whenIdle();
  assert.equal(count, 1);
  assert.equal(currentText(), '另一台设备的内容');
  assert.equal(workspace.readDoc().nodes[firstId].outline[0].text, '本机草稿');
  assert.equal(workspace.readDoc().nodes[firstId].parent, null);
  assert.equal(cloud.writes[1].base, 2);
  assert.equal(cloud.inspect().doc.nodes[firstId].outline[0].text, '本机草稿');
});

test('升级前的老缓存没有基线：按当前 rev 补传，不误报冲突', async () => {
  workspace.replace(doc('上次未同步的草稿'), { owner: alice.id, pending: true });
  const cloud = fakeCloud(2, '云端新版本');
  await attach(cloud).pull(alice);
  assert.deepEqual(cloud.writes.map(write => write.base), [2]);
  assert.equal(currentText(), '上次未同步的草稿');
  assert.equal(cloud.inspect().doc.nodes.original.outline[0].text, '上次未同步的草稿');
  assert.equal(syncStatus.get(), 'saved');
});

test('基线明确但落后：暂停自动上传，保留草稿', async () => {
  workspace.replace(doc('上次未同步的草稿'), { owner: alice.id, pending: true, baseRev: 1 });
  const cloud = fakeCloud(2, '云端新版本');
  await attach(cloud).pull(alice);
  assert.equal(cloud.writes.length, 0);
  assert.equal(currentText(), '上次未同步的草稿');
  assert.equal(workspace.hasConflict(), true);
  assert.equal(syncStatus.get(), 'conflict');
});

test('基线落后但内容相同（只是打开过）：采纳云端，不报冲突', async () => {
  workspace.replace(doc('同样的内容'), { owner: alice.id, pending: true, baseRev: 1 });
  const cloud = fakeCloud(2, '同样的内容');
  await attach(cloud).pull(alice);
  assert.equal(cloud.writes.length, 0);
  assert.equal(syncStatus.get(), 'saved');
  assert.equal(workspace.hasConflict(), false);
  assert.equal(currentText(), '同样的内容');
});

test('在途请求只确认已提交版本，随后使用新基线同步下一次编辑', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  workspace.replace(doc('第一次编辑'), { owner: alice.id, pending: true, baseRev: 1 });
  const cloud = fakeCloud(1, '初始内容');
  const started = deferred();
  const complete = deferred();
  const put = cloud.put;
  cloud.put = async (snapshot, base) => {
    const result = await put.call(cloud, snapshot, base);
    if (base === 1) {
      started.resolve();
      await complete.promise;
    }
    return result;
  };

  const sync = attach(cloud);
  const loading = sync.pull(alice);
  await started.promise;
  editText('第二次编辑');
  complete.resolve();
  await loading;

  assert.equal(workspace.getBaseRev(), 2);
  assert.equal(workspace.hasPending(), true);
  assert.equal(currentText(), '第二次编辑');
  assert.equal(cloud.inspect().doc.nodes.original.outline[0].text, '第一次编辑');

  await pushNow(sync, { mock });
  assert.deepEqual(cloud.writes.map(write => write.base), [1, 2]);
  assert.equal(cloud.inspect().doc.nodes.original.outline[0].text, '第二次编辑');
  assert.equal(workspace.hasPending(), false);
});

test('退出保留待同步草稿，切换账号不会读取其他账号的草稿', async () => {
  workspace.replace(doc('甲的草稿'), { owner: alice.id, pending: true, baseRev: 1, conflict: true });
  workspace.clearCache();
  workspace.load();
  const otherCloud = fakeCloud(1, '乙的内容');
  await attach(otherCloud, bob).pull(bob);
  assert.equal(currentText(), '乙的内容');

  const cloud = fakeCloud(2, '甲的云端内容');
  await attach(cloud).pull(alice);
  assert.equal(currentText(), '甲的草稿');
  assert.equal(syncStatus.get(), 'conflict');
  assert.equal(cloud.writes.length, 0);
});

test('Alice PUT 在途切到 Bob：等待旧传输后完成加载并继续推送 Bob 草稿', async () => {
  workspace.replace(doc('Alice 草稿'), { owner: alice.id, pending: true, baseRev: 1 });
  workspace.clearCache();
  workspace.replace(doc('Bob 草稿'), { owner: bob.id, pending: true, baseRev: 1 });
  workspace.clearCache();
  workspace.replace(doc('Alice 草稿'), { owner: alice.id, pending: true, baseRev: 1 });

  const aliceCloud = fakeCloud(1, 'Alice 云端');
  const bobCloud = fakeCloud(1, 'Bob 云端');
  const started = deferred();
  const complete = deferred();
  const put = aliceCloud.put;
  aliceCloud.put = async (snapshot, base) => {
    const result = await put.call(aliceCloud, snapshot, base);
    started.resolve();
    await complete.promise;
    return result;
  };

  let activeUser = alice;
  const cloud = {
    state: () => activeUser === alice ? aliceCloud.state() : bobCloud.state(),
    put: (snapshot, base) => activeUser === alice ? aliceCloud.put(snapshot, base) : bobCloud.put(snapshot, base),
  };
  const sync = createSync(cloud, {
    currentUser: () => activeUser,
    onExpired: () => { throw new Error('测试会话意外失效'); },
    workspace,
  });
  workspace.onFlush(sync.schedule);

  const aliceLoading = sync.pull(alice);
  await started.promise;
  activeUser = bob;
  const bobLoading = sync.pull(bob);
  complete.resolve();
  await Promise.all([aliceLoading, bobLoading]);
  await sync.whenIdle();

  assert.equal(sync.ready(), true);
  assert.equal(currentText(), 'Bob 草稿');
  assert.equal(bobCloud.writes.length, 1);
  assert.equal(bobCloud.inspect().doc.nodes.original.outline[0].text, 'Bob 草稿');
});

test('持久化兼容：默认 store 仍可写入并读回既有缓存', async ({ mock }) => {
  const cache = new Map();
  globalThis.localStorage = {
    getItem: key => cache.get(key) ?? null,
    setItem: (key, value) => cache.set(key, value),
    removeItem: key => cache.delete(key),
  };
  store.workspace.replace(doc('默认仓库草稿'), { owner: alice.id, pending: true, baseRev: 1 });
  store.clearCache();
  store.load();
  const cloud = fakeCloud(1, '初始内容');
  const sync = attach(cloud, alice, store.workspace);
  await sync.pull(alice);
  await sync.whenIdle();
  assert.equal(currentText(), '默认仓库草稿');
  assert.equal(cache.has('mubu.site.v1'), true);
});
