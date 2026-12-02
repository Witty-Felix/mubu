/* 同步状态机单测：转移表就是测试矩阵 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncMachine, STATE, ACTION } from '../../site/js/sync-machine.js';

test('初始状态 idle', () => {
  const m = createSyncMachine();
  assert.equal(m.state(), STATE.IDLE);
});

test('合法转移 idle → loading → ready', () => {
  const m = createSyncMachine();
  m.send(ACTION.LOAD);
  assert.equal(m.state(), STATE.LOADING);
  m.send(ACTION.LOAD_OK);
  assert.equal(m.state(), STATE.READY);
});

test('push 流程 ready → pushing → ready', () => {
  const m = createSyncMachine(STATE.READY);
  m.send(ACTION.PUSH);
  assert.equal(m.state(), STATE.PUSHING);
  m.send(ACTION.PUSH_OK);
  assert.equal(m.state(), STATE.READY);
});

test('PUSHING 可重新加载，覆盖在途传输期间切号', () => {
  const m = createSyncMachine(STATE.READY);
  m.send(ACTION.PUSH);
  m.send(ACTION.LOAD);
  assert.equal(m.state(), STATE.LOADING);
  m.send(ACTION.LOAD_OK);
  assert.equal(m.state(), STATE.READY);
});

test('409 → conflict → recovered → ready', () => {
  const m = createSyncMachine(STATE.READY);
  m.send(ACTION.PUSH);
  m.send(ACTION.PUSH_CONFLICT);
  assert.equal(m.state(), STATE.CONFLICT);
  m.send(ACTION.RECOVERED);
  assert.equal(m.state(), STATE.READY);
});

test('网络失败 → offline', () => {
  const m = createSyncMachine(STATE.READY);
  m.send(ACTION.PUSH);
  m.send(ACTION.PUSH_FAIL);
  assert.equal(m.state(), STATE.OFFLINE);
  // offline 可以重试
  m.send(ACTION.LOAD);
  assert.equal(m.state(), STATE.LOADING);
});

test('非法转移被忽略', () => {
  const m = createSyncMachine(STATE.IDLE);
  m.send(ACTION.PUSH);   // idle 不能 push
  assert.equal(m.state(), STATE.IDLE);
  m.send(ACTION.PUSH_OK); // idle 也不能收 push-ok
  assert.equal(m.state(), STATE.IDLE);
});

test('logout 从任何进行态都能回 idle', () => {
  for (const from of [STATE.READY, STATE.PUSHING, STATE.CONFLICT, STATE.OFFLINE]) {
    const m = createSyncMachine(from);
    m.send(ACTION.LOGOUT);
    assert.equal(m.state(), STATE.IDLE, `from ${from}`);
  }
});

test('idle 可直接进入离线，覆盖启动时 cloud.me 失败', () => {
  const m = createSyncMachine();
  m.send(ACTION.LOAD_FAIL);
  assert.equal(m.state(), STATE.OFFLINE);
});

test('onChange 监听器收到 (new, old, action)', () => {
  const m = createSyncMachine();
  const calls = [];
  m.onChange((next, prev, action) => calls.push([next, prev, action]));
  m.send(ACTION.LOAD);
  assert.deepEqual(calls, [[STATE.LOADING, STATE.IDLE, ACTION.LOAD]]);
});

test('can() 报告动作是否可用', () => {
  const m = createSyncMachine(STATE.READY);
  assert.equal(m.can(ACTION.PUSH), true);
  assert.equal(m.can(ACTION.RECOVERED), false);
});
