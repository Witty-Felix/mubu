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

function harness(initialKb = 320) {
  let kb = initialKb;
  let focused = true;
  let now = 0;
  let frameId = 0;
  let intervalId = 0;
  let timeoutId = 0;
  const frames = new Map();
  const intervals = new Map();
  const timeouts = new Map();
  const c = createInputConcerto({
    sampleKeyboard: () => kb,
    isFocused: () => focused,
    now: () => now,
    requestFrame: (cb) => { frames.set(++frameId, cb); return frameId; },
    cancelFrame: (id) => frames.delete(id),
    setInterval: (cb) => { intervals.set(++intervalId, cb); return intervalId; },
    clearInterval: (id) => intervals.delete(id),
    setTimeout: (cb) => { timeouts.set(++timeoutId, cb); return timeoutId; },
    clearTimeout: (id) => timeouts.delete(id),
  });
  return {
    c, frames, intervals, timeouts,
    setKb: (value) => { kb = value; },
    setFocused: (value) => { focused = value; },
    advance: (ms) => { now += ms; },
    flushFrame() {
      const entry = frames.entries().next().value;
      if (!entry) return false;
      frames.delete(entry[0]);
      entry[1]();
      return true;
    },
    runInterval() {
      const cb = intervals.values().next().value;
      if (cb) cb();
    },
    runTimeout() {
      const entry = timeouts.entries().next().value;
      if (!entry) return false;
      timeouts.delete(entry[0]);
      entry[1]();
      return true;
    },
  };
}

test('协奏器自己完成 settling 采样、稳定判定与激活', () => {
  const h = harness();
  const events = [];
  h.c.on('enter-active', () => events.push('active'));
  h.c.on('reveal', () => events.push('reveal'));
  h.c.handle({ type: 'focus' });
  assert.equal(h.frames.size, 1);
  h.advance(50); h.flushFrame();
  h.advance(50); h.flushFrame();
  assert.equal(h.c.state(), CONCERTO.SETTLING);
  h.advance(50); h.flushFrame();
  assert.equal(h.c.state(), CONCERTO.ACTIVE);
  assert.equal(h.intervals.size, 1);
  assert.equal(h.runTimeout(), true);
  assert.deepEqual(events, ['active', 'reveal']);
});

test('blur 取消 settling、active 轮询与 reveal timeout', () => {
  const h = harness();
  h.c.handle({ type: 'focus' });
  assert.equal(h.frames.size, 1);
  h.c.handle({ type: 'blur' });
  assert.equal(h.frames.size, 0);
  h.c.handle({ type: 'focus' });
  h.c.handle({ type: 'kb-stable' });
  assert.equal(h.intervals.size, 1);
  assert.equal(h.timeouts.size, 1);
  h.c.handle({ type: 'blur' });
  assert.equal(h.intervals.size, 0);
  assert.equal(h.timeouts.size, 0);
});

test('composition 打断 settling 后能重新开始采样', () => {
  const h = harness();
  h.c.handle({ type: 'focus' });
  h.c.handle({ type: 'composition-start' });
  assert.equal(h.frames.size, 0);
  h.c.handle({ type: 'composition-end' });
  assert.equal(h.c.state(), CONCERTO.SETTLING);
  assert.equal(h.frames.size, 1);
});

test('active 轮询检测键盘归零并发出 adapter effect', () => {
  const h = harness();
  let zero = 0;
  h.c.on('keyboard-zero', () => zero++);
  h.c.handle({ type: 'focus' });
  h.c.handle({ type: 'kb-stable' });
  h.setKb(0);
  h.runInterval();
  assert.equal(zero, 1);
  assert.equal(h.c.state(), CONCERTO.IDLE);
  assert.equal(h.intervals.size, 0);
});
