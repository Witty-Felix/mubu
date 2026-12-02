/* 输入协奏器单测 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputConcerto, CONCERTO } from '../../site/js/input-concerto.js';

test('初始 idle', () => {
  const c = createInputConcerto();
  assert.equal(c.state(), CONCERTO.IDLE);
});

test('focus → settling → kb-stable → active', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  assert.equal(c.state(), CONCERTO.SETTLING);
  c.handle({ type: 'kb-stable' });
  assert.equal(c.state(), CONCERTO.ACTIVE);
});

test('composition-start 进 composing', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  c.handle({ type: 'kb-stable' });
  c.handle({ type: 'composition-start' });
  assert.equal(c.state(), CONCERTO.COMPOSING);
  c.handle({ type: 'composition-end' });
  assert.equal(c.state(), CONCERTO.ACTIVE);
});

test('composing 拦下所有动作', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  c.handle({ type: 'composition-start' });
  assert.equal(c.shouldBlock('enter'), true);
  assert.equal(c.shouldBlock('tap'), true);
});

test('IME 确认后 120ms 内的回车被拦', () => {
  const c = createInputConcerto({ imeGuardMs: 200 });
  c.handle({ type: 'focus' });
  c.handle({ type: 'composition-start' });
  c.handle({ type: 'composition-end' });
  assert.equal(c.shouldBlock('enter'), true);
});

test('IME 窗口过后 enter 通过', async () => {
  const c = createInputConcerto({ imeGuardMs: 10 });
  c.handle({ type: 'focus' });
  c.handle({ type: 'composition-start' });
  c.handle({ type: 'composition-end' });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(c.shouldBlock('enter'), false);
});

test('kb-zero 退出 active', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  c.handle({ type: 'kb-stable' });
  c.handle({ type: 'kb-zero' });
  assert.equal(c.state(), CONCERTO.IDLE);
});

test('blur 任何状态都回 idle', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  c.handle({ type: 'composition-start' });
  c.handle({ type: 'blur' });
  assert.equal(c.state(), CONCERTO.IDLE);
});

test('enter-active / leave-active 事件触发', () => {
  const c = createInputConcerto();
  const events = [];
  c.on('enter-active', () => events.push('enter-active'));
  c.on('leave-active', () => events.push('leave-active'));
  c.handle({ type: 'focus' });
  c.handle({ type: 'kb-stable' });
  c.handle({ type: 'blur' });
  assert.deepEqual(events, ['enter-active', 'leave-active']);
});

test('reset 清空一切', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  c.handle({ type: 'composition-start' });
  c.handle({ type: 'reset' });
  assert.equal(c.state(), CONCERTO.IDLE);
  assert.equal(c.shouldBlock('enter'), false);
});

test('settlingDecision 统一等待与激活阈值', () => {
  const c = createInputConcerto();
  c.handle({ type: 'focus' });
  assert.equal(c.settlingDecision({ value: 320, stable: 1, waited: 120 }), 'wait');
  assert.equal(c.settlingDecision({ value: 320, stable: 2, waited: 120 }), 'activate');
  assert.equal(c.settlingDecision({ value: 0, stable: 0, waited: 300 }), 'activate');
  assert.equal(c.settlingDecision({ value: 0, stable: 0, waited: 1300 }), 'activate');
});

test('keyboardFloor 由协奏器提供唯一阈值', () => {
  const c = createInputConcerto({ kbMin: 160 });
  assert.equal(c.keyboardFloor(), 160);
});
