/* 同步生命周期状态机：把散在 store/sync 里的 ready/sending/pendingSend/conflict/status
   5 个独立布尔收编为 1 个显式状态 + 1 张转移表。
   状态：idle / loading / ready / pushing / conflict / offline
   动作：load / load-ok / load-fail / touched / push / push-ok / push-conflict /
         push-fail / recovered / logout

   这个模块只关心「我现在在哪」，不关心具体怎么 push、怎么 recover。
   实际副作用由调用方根据 transition 返回值决定。 */

export const STATE = {
  IDLE: 'idle',
  LOADING: 'loading',
  READY: 'ready',
  PUSHING: 'pushing',
  CONFLICT: 'conflict',
  OFFLINE: 'offline',
};

export const ACTION = {
  LOAD: 'load',
  LOAD_OK: 'load-ok',
  LOAD_FAIL: 'load-fail',
  TOUCHED: 'touched',          // 用户改过文档
  PUSH: 'push',
  PUSH_OK: 'push-ok',
  PUSH_CONFLICT: 'push-conflict',
  PUSH_FAIL: 'push-fail',
  RECOVERED: 'recovered',
  LOGOUT: 'logout',
};

/** 转移表：<state, action> → <state'>。找不到 = 忽略这个动作。 */
const TABLE = {
  [STATE.IDLE]: {
    [ACTION.LOAD]: STATE.LOADING,
  },
  [STATE.LOADING]: {
    [ACTION.LOAD_OK]: STATE.READY,
    [ACTION.LOAD_FAIL]: STATE.OFFLINE,
    [ACTION.PUSH_CONFLICT]: STATE.CONFLICT,  // 加载期间检测到本地冲突草稿
  },
  [STATE.READY]: {
    [ACTION.LOAD]: STATE.LOADING,
    [ACTION.PUSH]: STATE.PUSHING,
    [ACTION.PUSH_CONFLICT]: STATE.CONFLICT,  // 409 在 pull 阶段检测到
    [ACTION.LOAD_FAIL]: STATE.OFFLINE,
    [ACTION.LOGOUT]: STATE.IDLE,
  },
  [STATE.PUSHING]: {
    [ACTION.PUSH_OK]: STATE.READY,
    [ACTION.PUSH_CONFLICT]: STATE.CONFLICT,
    [ACTION.PUSH_FAIL]: STATE.OFFLINE,
    [ACTION.LOGOUT]: STATE.IDLE,
  },
  [STATE.CONFLICT]: {
    [ACTION.RECOVERED]: STATE.READY,
    [ACTION.LOAD]: STATE.LOADING,
    [ACTION.LOGOUT]: STATE.IDLE,
  },
  [STATE.OFFLINE]: {
    [ACTION.LOAD]: STATE.LOADING,
    [ACTION.LOGOUT]: STATE.IDLE,
  },
};

export function createSyncMachine(initial = STATE.IDLE) {
  let current = initial;
  const listeners = new Set();

  return {
    state: () => current,
    can: (action) => !!TABLE[current]?.[action],
    send(action) {
      const next = TABLE[current]?.[action];
      if (!next) return current;
      const prev = current;
      current = next;
      for (const fn of listeners) fn(current, prev, action);
      return current;
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** 测试用：直接跳到某状态 */
    force(state) { current = state; },
  };
}

/** 导出给 store 的友好标签：状态机状态 → 用户能看懂的状态条文案 */
export function statusLabel(state) {
  switch (state) {
    case STATE.READY: return 'saved';
    case STATE.PUSHING: return 'saving';
    case STATE.CONFLICT: return 'conflict';
    case STATE.OFFLINE: return 'offline';
    case STATE.LOADING: return 'saving';
    default: return 'idle';
  }
}
