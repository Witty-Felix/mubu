import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncStatus } from '../../site/js/sync-status.js';

function reset() {
  syncStatus.reset();
}

test('READY 且无 pending 才显示已保存', () => {
  reset();
  syncStatus.setLifecycle('ready');
  assert.equal(syncStatus.get(), 'saved');
});

test('READY+pending 仍显示保存中，不能把 READY 当作已保存', () => {
  reset();
  syncStatus.setLifecycle('ready');
  syncStatus.setFacts({ pending: true });
  assert.equal(syncStatus.get(), 'saving');
});

test('conflict 优先于 offline 与 pending', () => {
  reset();
  syncStatus.setLifecycle('offline');
  syncStatus.setFacts({ pending: true, conflict: true });
  assert.equal(syncStatus.get(), 'conflict');
});

test('离线启动通过 lifecycle 投影为未同步', () => {
  reset();
  syncStatus.setLifecycle('offline');
  assert.equal(syncStatus.get(), 'offline');
});

test('onChange 只在展示状态变化时通知', () => {
  reset();
  const calls = [];
  const off = syncStatus.onChange((next, previous) => calls.push([next, previous]));
  syncStatus.setLifecycle('loading');
  syncStatus.setLifecycle('pushing');
  syncStatus.setLifecycle('ready');
  assert.deepEqual(calls, [['saving', 'idle'], ['saved', 'saving']]);
  off();
});
