/* 选区守护者：保住期望选区不被浏览器事件冲掉。
   手机上重新拖一次选区太贵了——改完格式 / 撤销 / 跨 render 回填都要把光标还回原处，
   但 click / pointerup / mouseup / 浏览器自己的选区迁移会把选区抢走。
   本模块收编「三事件监听 + 一 rAF + 双 setTimeout + 兜底时钟」这套补丁为一个对象。

   用法：
     const g = createSelectionGuardian();
     g.guard(element, { start, end }, { ttl: 600 });   // 开始守护
     // ... 用户可能点 / 拖 / 渲染
     g.release();                                       // 主动结束守护

   守护者会在 pointerup/mouseup/click/rAF/setTimeout 0/setTimeout 90 里反复断言选区；
   如果焦点已经不在被守护的 element 上，自动释放。
   TTL 默认 600ms——够覆盖浏览器一次完整事件派发 + 一帧渲染。 */

import { setSelectionOffsets } from './rich-text.js';

const DEFAULT_TTL = 600;

export function createSelectionGuardian(doc = document) {
  let active = null;          // { element, range, until }
  let rafId = 0;
  let timers = [];

  function assert() {
    if (!active) return;
    if (performance.now() > active.until) { release(); return; }
    if (doc.activeElement !== active.element) { release(); return; }
    setSelectionOffsets(active.element, active.range.start, active.range.end);
  }

  function release() {
    active = null;
    cancelAnimationFrame(rafId);
    for (const t of timers) clearTimeout(t);
    timers = [];
  }

  function guard(element, range, { ttl = DEFAULT_TTL } = {}) {
    if (!element) return;
    release();
    active = { element, range: { start: range.start, end: range.end }, until: performance.now() + ttl };
    // 立刻补一次（同一 tick 内的派发）
    setSelectionOffsets(element, range.start, range.end);
    // 两次 rAF 覆盖「下一帧 + 渲染完成后」
    rafId = requestAnimationFrame(() => {
      assert();
      rafId = requestAnimationFrame(assert);
    });
    // 再补两刀：0ms 抓本次派发，90ms 抓渲染落定
    timers.push(setTimeout(assert, 0));
    timers.push(setTimeout(assert, 90));
  }

  // 监听器：被捕获阶段拦截，保证比业务处理先跑
  const listener = () => assert();
  doc.addEventListener('pointerup', listener, true);
  doc.addEventListener('mouseup', listener, true);
  doc.addEventListener('click', listener, true);

  return {
    guard,
    release,
    isActive: () => !!active,
    /** 测试用：手动触发一次断言，等价于事件回调 */
    assert,
  };
}
