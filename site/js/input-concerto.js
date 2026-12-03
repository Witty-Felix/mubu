/* 输入会话协奏器：手机端「键盘 / 工具栏 / IME」是一组耦合状态。
   本 module 拥有 settling 的采样、计时、取消、超时，以及 active 阶段的键盘轮询。
   DOM adapter 只提供 keyboard sample / focus 事实，并执行 toolbar、reveal、blur 等 effects。 */

export const CONCERTO = {
  IDLE: 'idle',
  SETTLING: 'settling',
  ACTIVE: 'active',
  COMPOSING: 'composing',
};

const DEFAULTS = {
  kbMin: 120,
  imeGuardMs: 120,
  settleStableMs: 240,
  settleMinMs: 100,
  settleMaxMs: 1200,
  pollMs: 150,
  revealMs: 40,
};

export function createInputConcerto(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const now = opts.now || (() => performance.now());
  const requestFrame = opts.requestFrame || ((cb) => requestAnimationFrame(cb));
  const cancelFrame = opts.cancelFrame || ((id) => cancelAnimationFrame(id));
  const setIntervalFn = opts.setInterval || ((cb) => setInterval(cb, cfg.pollMs));
  const clearIntervalFn = opts.clearInterval || ((id) => clearInterval(id));
  const setTimeoutFn = opts.setTimeout || ((cb) => setTimeout(cb, cfg.revealMs));
  const clearTimeoutFn = opts.clearTimeout || ((id) => clearTimeout(id));

  let state = CONCERTO.IDLE;
  let stateBeforeComposing = CONCERTO.ACTIVE;
  let lastComposedAt = null;
  const listeners = new Map();
  let settleFrame = 0;
  let pollId = 0;
  let revealTimer = 0;
  let settleStart = 0;
  let lastSample = -1;
  let stable = 0;
  let activeKb = 0;

  function emit(event, value) {
    const set = listeners.get(event);
    if (set) for (const fn of set) fn(value, state);
  }

  function clearSettling() {
    if (settleFrame) cancelFrame(settleFrame);
    settleFrame = 0;
  }

  function clearPoll() {
    if (pollId) clearIntervalFn(pollId);
    pollId = 0;
  }

  function clearReveal() {
    if (revealTimer) clearTimeoutFn(revealTimer);
    revealTimer = 0;
  }

  function stopLoops() {
    clearSettling();
    clearPoll();
    clearReveal();
  }

  function sampleValue() {
    const raw = cfg.sampleKeyboard ? Number(cfg.sampleKeyboard()) || 0 : 0;
    return raw < cfg.kbMin ? 0 : raw;
  }

  function settlingDecision({ value, stable, waited }) {
    if (state !== CONCERTO.SETTLING) return 'ignore';
    const settled = value > 0 ? stable >= 2 : waited >= cfg.settleStableMs;
    if ((waited >= cfg.settleMinMs && settled) || waited > cfg.settleMaxMs) return 'activate';
    return 'wait';
  }

  function tickSettling() {
    settleFrame = 0;
    if (state !== CONCERTO.SETTLING) return;
    if (cfg.isFocused && !cfg.isFocused()) {
      handle({ type: 'blur' });
      return;
    }
    const value = sampleValue();
    if (value === lastSample) stable++;
    else { stable = 0; lastSample = value; }
    const waited = now() - settleStart;
    if (settlingDecision({ value, stable, waited }) === 'activate') {
      handle({ type: 'kb-stable' });
      return;
    }
    settleFrame = requestFrame(tickSettling);
  }

  function startSettling() {
    clearSettling();
    if (!cfg.sampleKeyboard) return;
    settleStart = now();
    lastSample = -1;
    stable = 0;
    settleFrame = requestFrame(tickSettling);
  }

  function pollActive() {
    if (state !== CONCERTO.ACTIVE) return 0;
    if (cfg.isFocused && !cfg.isFocused()) {
      handle({ type: 'blur' });
      return 0;
    }
    const value = sampleValue();
    if (value === 0 && activeKb >= cfg.kbMin) {
      emit('keyboard-zero');
      handle({ type: 'kb-zero' });
      return 0;
    }
    activeKb = value;
    emit('keyboard', value);
    return value;
  }

  function startActive() {
    clearPoll();
    clearReveal();
    activeKb = sampleValue();
    if (cfg.sampleKeyboard) pollId = setIntervalFn(pollActive);
    revealTimer = setTimeoutFn(() => {
      revealTimer = 0;
      if (state === CONCERTO.ACTIVE) emit('reveal');
    });
  }

  function transition(next) {
    if (state === next) return;
    const prev = state;
    state = next;
    if (prev === CONCERTO.SETTLING && next !== CONCERTO.SETTLING) clearSettling();
    if (prev === CONCERTO.ACTIVE && next !== CONCERTO.ACTIVE) {
      clearPoll();
      clearReveal();
      emit('leave-active');
    }
    if (next === CONCERTO.ACTIVE) {
      emit('enter-active');
      startActive();
    }
    if (next === CONCERTO.SETTLING) {
      emit('enter-settling');
      startSettling();
    }
    if (next === CONCERTO.IDLE) {
      stopLoops();
      emit('enter-idle');
    }
    emit('change');
  }

  function handle(event) {
    switch (event.type) {
      case 'focus':
        if (state === CONCERTO.IDLE) transition(CONCERTO.SETTLING);
        return;
      case 'kb-stable':
        if (state === CONCERTO.SETTLING) transition(CONCERTO.ACTIVE);
        return;
      case 'kb-zero':
        if (state === CONCERTO.ACTIVE || state === CONCERTO.SETTLING) transition(CONCERTO.IDLE);
        return;
      case 'composition-start':
        lastComposedAt = null;
        if (state !== CONCERTO.COMPOSING) stateBeforeComposing = state;
        transition(CONCERTO.COMPOSING);
        return;
      case 'composition-end':
        lastComposedAt = now();
        transition(stateBeforeComposing === CONCERTO.COMPOSING ? CONCERTO.ACTIVE : stateBeforeComposing);
        return;
      case 'blur':
        transition(CONCERTO.IDLE);
        return;
      case 'reset':
        lastComposedAt = null;
        transition(CONCERTO.IDLE);
        return;
      default:
        return;
    }
  }

  function shouldBlock(kind) {
    if (state === CONCERTO.COMPOSING) return true;
    if (kind === 'enter' && lastComposedAt !== null && now() - lastComposedAt < cfg.imeGuardMs) return true;
    return false;
  }

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }

  return {
    state: () => state,
    keyboardFloor: () => cfg.kbMin,
    settlingDecision,
    handle,
    shouldBlock,
    on,
    sampleKeyboard: pollActive,
  };
}
