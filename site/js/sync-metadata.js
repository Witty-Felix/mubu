/* 同步元数据的唯一状态机。
   pending/baseRev/conflict/generation 只能由这里的高层操作改变：
   conflict 必须伴随 pending；confirm 只确认提交时的 generation；
   每次替换工作区都会推进 generation，使在途旧请求不能确认新编辑。 */
export function createSyncMetadata(onFacts = () => {}) {
  let owner = null;
  let pending = false;
  let baseRev = null;
  let conflict = false;
  let generation = 0;
  let frozen = false;

  const facts = () => ({ owner, pending, baseRev, conflict, generation, frozen });
  const publish = () => onFacts({ pending, conflict });
  const normalizeRev = rev => Number.isInteger(rev) && rev >= 0 ? rev : null;

  return {
    facts,
    snapshot: () => ({ owner, pending, baseRev, conflict }),
    restore(data = {}) {
      data ||= {};
      generation += 1;
      owner = data.owner || null;
      pending = !!data.pending;
      baseRev = normalizeRev(data.baseRev);
      conflict = pending && !!data.conflict;
      publish();
      return facts();
    },
    changed() {
      if (frozen) return false;
      generation += 1;
      pending = true;
      publish();
      return true;
    },
    adopt(rev, nextPending = false) {
      generation += 1;
      baseRev = rev;
      pending = !!nextPending;
      conflict = false;
      publish();
    },
    confirm(rev, submittedGeneration) {
      baseRev = rev;
      pending = generation !== submittedGeneration;
      conflict = false;
      publish();
    },
    retainConflict() {
      pending = true;
      conflict = true;
      publish();
    },
    switchAccount(id) {
      if (id === owner) return false;
      owner = id;
      return true;
    },
    freeze() { frozen = true; },
    thaw() { frozen = false; },
  };
}
