/* 输入会话协奏器：手机端「键盘 / 工具栏 / IME」是一组耦合状态，统一在这里裁决。
   当前 mobile-editor 里这 5 个变量（composing / kb / toolbarUp / settling / settleToken）
   拼出一个笛卡尔空间，每次事件都要在大脑里跑一遍组合。协奏器把这个空间收敛成 4 个枚举：

     idle       — 没在编辑，键盘和工具栏都不在
     settling   — 已聚焦但键盘还在动，等它落定才抬工具栏
     active     — 键盘和工具栏都就位，用户正常打字
     composing  — IME 组字中，键盘可见但部分动作要拦

   用法：
     const c = createInputConcerto({ kbMin, imeGuardMs });
     c.handle({ type: 'focus' });           // → settling
     c.handle({ type: 'kb-stable' });       // → active
     c.handle({ type: 'composition-start' });// → composing
     c.handle({ type: 'composition-end' }); // → active（如果键盘还在）
     c.handle({ type: 'blur' });            // → idle

     // 守卫：动作是否被 IME 拦住
     if (c.shouldBlock('enter')) return;

     // 副作用由调用方执行：
     c.on('enter-active', () => showToolbar());
     c.on('leave-active', () => hideToolbar());
*/

export const CONCERTO = {
  IDLE: 'idle',
  SETTLING: 'settling',
  ACTIVE: 'active',
  COMPOSING: 'composing',
};

const DEFAULTS = {
  kbMin: 120,         // 小于这个数不算键盘（地址栏残差）
  imeGuardMs: 120,    // IME 确认候选后浏览器的回车突入窗口
  settleStableMs: 240,// 键盘静止多久算落定
  settleMinMs: 100,   // 至少等多久，避免地址栏残差造成闪烁
  settleMaxMs: 1200,  // 最多等键盘多久
};

export function createInputConcerto(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  let state = CONCERTO.IDLE;
  let stateBeforeComposing = CONCERTO.ACTIVE;  // composition-end 回到这里
  let lastComposedAt = 0;
  const listeners = new Map();  // event → Set<fn>

  function emit(event) {
    const set = listeners.get(event);
    if (set) for (const fn of set) fn(state);
  }

  function transition(next) {
    if (state === next) return;
    const prev = state;
    state = next;
    if (next === CONCERTO.ACTIVE) emit('enter-active');
    if (prev === CONCERTO.ACTIVE && next !== CONCERTO.ACTIVE) emit('leave-active');
    if (next === CONCERTO.SETTLING) emit('enter-settling');
    if (next === CONCERTO.IDLE) emit('enter-idle');
    emit('change');
  }

  return {
    state: () => state,
    keyboardFloor: () => cfg.kbMin,
    settlingDecision({ value, stable, waited }) {
      if (state !== CONCERTO.SETTLING) return 'ignore';
      const settled = value > 0 ? stable >= 2 : waited >= cfg.settleStableMs;
      if ((waited >= cfg.settleMinMs && settled) || waited > cfg.settleMaxMs) return 'activate';
      return 'wait';
    },

    /** 事件入口 */
    handle(event) {
      switch (event.type) {
        case 'focus':
          if (state === CONCERTO.IDLE) {
            transition(CONCERTO.SETTLING);
          }
          return;
        case 'kb-stable':
          if (state === CONCERTO.SETTLING) transition(CONCERTO.ACTIVE);
          return;
        case 'kb-zero':
          // 键盘没了（安卓返回键收键盘但输入框不失焦）
          if (state === CONCERTO.ACTIVE || state === CONCERTO.SETTLING) transition(CONCERTO.IDLE);
          return;
        case 'composition-start':
          lastComposedAt = 0;
          if (state !== CONCERTO.COMPOSING) stateBeforeComposing = state;
          transition(CONCERTO.COMPOSING);
          return;
        case 'composition-end':
          lastComposedAt = Date.now();
          // IME 结束回到进入 composing 之前的状态：可能是 ACTIVE，也可能是键盘已收的 SETTLING/IDLE
          transition(stateBeforeComposing === CONCERTO.COMPOSING ? CONCERTO.ACTIVE : stateBeforeComposing);
          return;
        case 'blur':
          transition(CONCERTO.IDLE);
          return;
        case 'reset':
          lastComposedAt = 0;
          transition(CONCERTO.IDLE);
          return;
        default:
          return;
      }
    },

    /** 守卫：当前状态下要不要拦下动作 */
    shouldBlock(kind) {
      if (state === CONCERTO.COMPOSING) return true;
      if (kind === 'enter' && Date.now() - lastComposedAt < cfg.imeGuardMs) return true;
      return false;
    },

    /** 事件订阅：'enter-active' / 'leave-active' / 'enter-settling' / 'enter-idle' / 'change' */
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
  };
}
