import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as store from '../../site/js/store.js';
import { createSync } from '../../site/js/sync.js';

const key = 'mubu.site.v1';
const alice = { id: 'alice' };
const bob = { id: 'bob' };
const cache = new Map();
globalThis.localStorage = {
  getItem: key => cache.get(key) ?? null,
  setItem: (key, value) => cache.set(key, value),
  removeItem: key => cache.delete(key),
};

function workspace(text) {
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

function putCache(text, metadata) {
  cache.set(key, JSON.stringify({ ...workspace(text), owner: alice.id, pending: true, ...metadata }));
  store.load();
}

const settle = async (rounds = 5) => { for (let i = 0; i < rounds; i++) await Promise.resolve(); };

function currentText() { return store.get('original').outline[0].text; }
function editText(text) {
  store.get('original').outline[0].text = text;
  store.touch('original');
}

function fakeCloud(rev, text) {
  let remote = { rev, doc: workspace(text) };
  const writes = [];
  return {
    reads: 0,
    writes,
    advance(rev, text) { remote = { rev, doc: workspace(text) }; },
    inspect: () => remote,
    async state() { this.reads += 1; return structuredClone(remote); },
    async put(doc, base) {
      writes.push({ doc: structuredClone(doc), base });
      if (base !== remote.rev) throw Object.assign(new Error('版本冲突'), { status: 409 });
      remote = { rev: base + 1, doc: structuredClone(doc) };
      return { rev: remote.rev };
    },
  };
}

function attach(cloud, user = alice) {
  const sync = createSync(cloud, {
    currentUser: () => user,
    onExpired: () => { throw new Error('测试会话意外失效'); },
  });
  store.onFlush(sync.schedule);
  return sync;
}

beforeEach(() => {
  cache.clear();
  store.onFlush(null);
  store.load();
});

test('保存冲突保留本机草稿，重载后仍可恢复为独立副本', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const cloud = fakeCloud(1, '初始内容');
  const sync = attach(cloud);
  await sync.pull(alice);
  assert.equal(JSON.parse(cache.get(key)).baseRev, 1);
  store.flush();
  mock.timers.tick(900);
  assert.equal(cloud.writes.length, 0);

  cloud.advance(2, '另一台设备的内容');
  editText('本机草稿');
  store.flush();
  mock.timers.tick(900);
  await settle();
  assert.equal(store.getStatus(), 'conflict');
  assert.equal(currentText(), '本机草稿');
  assert.equal(cloud.reads, 2); // 一次定位 409，一次比对内容
  assert.equal(cloud.writes[0].base, 1);

  store.load();
  const restarted = attach(cloud);
  await restarted.pull(alice);
  assert.equal(cloud.writes.length, 1);
  assert.equal(currentText(), '本机草稿');

  const { count, firstId } = await restarted.recover();
  assert.equal(count, 1);
  assert.equal(currentText(), '另一台设备的内容');
  assert.equal(store.get(firstId).outline[0].text, '本机草稿');
  assert.equal(store.get(firstId).parent, null);
  assert.equal(cloud.writes[1].base, 2);
  assert.equal(cloud.inspect().doc.nodes[firstId].outline[0].text, '本机草稿');
});

test('升级前的老缓存没有基线：按当前 rev 补传，不误报冲突', async () => {
  putCache('上次未同步的草稿', {});
  const cloud = fakeCloud(2, '云端新版本');
  await attach(cloud).pull(alice);
  assert.deepEqual(cloud.writes.map(write => write.base), [2]);
  assert.equal(currentText(), '上次未同步的草稿');
  assert.equal(cloud.inspect().doc.nodes.original.outline[0].text, '上次未同步的草稿');
  assert.equal(store.getStatus(), 'saved');
});

test('基线明确但落后：暂停自动上传，保留草稿', async () => {
  putCache('上次未同步的草稿', { baseRev: 1 });
  const cloud = fakeCloud(2, '云端新版本');
  await attach(cloud).pull(alice);
  assert.equal(cloud.writes.length, 0);
  assert.equal(currentText(), '上次未同步的草稿');
  assert.equal(JSON.parse(cache.get(key)).conflict, true);
  assert.equal(store.getStatus(), 'conflict');
});

test('基线落后但内容相同（只是打开过）：采纳云端，不报冲突', async () => {
  putCache('同样的内容', { baseRev: 1 });
  const cloud = fakeCloud(2, '同样的内容');
  await attach(cloud).pull(alice);
  assert.equal(cloud.writes.length, 0);
  assert.equal(store.getStatus(), 'saved');
  assert.equal(store.hasConflict(), false);
  assert.equal(currentText(), '同样的内容');
});

test('在途请求只确认已提交版本，随后使用新基线同步下一次编辑', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  putCache('第一次编辑', { baseRev: 1 });
  const cloud = fakeCloud(1, '初始内容');
  const put = cloud.put;
  let complete;
  cloud.put = async (doc, base) => {
    const result = await put.call(cloud, doc, base);
    if (base === 1) await new Promise(resolve => { complete = resolve; });
    return result;
  };

  const sync = attach(cloud);
  const loading = sync.pull(alice);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(typeof complete, 'function');
  editText('第二次编辑');
  complete();
  await loading;

  const pending = JSON.parse(cache.get(key));
  assert.equal(pending.baseRev, 2);
  assert.equal(pending.pending, true);
  assert.equal(pending.nodes.original.outline[0].text, '第二次编辑');
  assert.equal(cloud.inspect().doc.nodes.original.outline[0].text, '第一次编辑');

  store.flush();
  mock.timers.tick(900);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(cloud.writes.map(write => write.base), [1, 2]);
  assert.equal(cloud.inspect().doc.nodes.original.outline[0].text, '第二次编辑');
  assert.equal(store.hasPending(), false);
});

test('退出保留待同步草稿，切换账号不会读取其他账号的草稿', async () => {
  putCache('甲的草稿', { baseRev: 1, conflict: true });
  store.clearCache();
  store.load();
  const otherCloud = fakeCloud(1, '乙的内容');
  await attach(otherCloud, bob).pull(bob);
  assert.equal(currentText(), '乙的内容');

  const cloud = fakeCloud(2, '甲的云端内容');
  await attach(cloud).pull(alice);
  assert.equal(currentText(), '甲的草稿');
  assert.equal(store.getStatus(), 'conflict');
  assert.equal(cloud.writes.length, 0);
});
