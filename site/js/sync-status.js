/* 同步展示状态的唯一投影：lifecycle 来自 sync-machine，pending/conflict 来自 store。
   这里只负责派生，不持久化，也不决定能否转移。 */
let lifecycle = 'idle';
let facts = { pending: false, conflict: false };
let current = 'idle';
const listeners = new Set();

function derive() {
  if (facts.conflict) return 'conflict';
  if (lifecycle === 'offline') return 'offline';
  if (lifecycle === 'loading' || lifecycle === 'pushing' || facts.pending) return 'saving';
  if (lifecycle === 'ready' && !facts.pending) return 'saved';
  return 'idle';
}

function publish() {
  const next = derive();
  if (next === current) return;
  const previous = current;
  current = next;
  for (const fn of listeners) fn(current, previous);
}

export const syncStatus = {
  get: () => current,
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  setLifecycle(next) {
    if (next === lifecycle) return;
    lifecycle = next;
    publish();
  },
  setFacts(patch) {
    const next = { ...facts, ...patch };
    if (next.pending === facts.pending && next.conflict === facts.conflict) return;
    facts = next;
    publish();
  },
  reset() {
    lifecycle = 'idle';
    facts = { pending: false, conflict: false };
    publish();
  },
};
