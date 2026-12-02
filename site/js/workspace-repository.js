import { buildSeed } from './seed.js';
import { createSyncMetadata } from './sync-metadata.js';
import { syncStatus } from './sync-status.js';

export const WORKSPACE_CACHE_KEY = 'mubu.site.v1';

/** 工作区仓库：同步器只通过这个窄接口读写文档与元数据。
    storage 仅负责字符串持久化；pending/baseRev/conflict/generation 的
    不变式仍由 sync-metadata 唯一持有，文档编辑函数不进入此接口。 */
export function createWorkspaceRepository({
  storage,
  key = WORKSPACE_CACHE_KEY,
  readDoc,
  applyDoc,
  seed = buildSeed,
  status = syncStatus,
}) {
  const cache = storage || {
    getItem: cacheKey => globalThis.localStorage.getItem(cacheKey),
    setItem: (cacheKey, value) => globalThis.localStorage.setItem(cacheKey, value),
    removeItem: cacheKey => globalThis.localStorage.removeItem(cacheKey),
  };
  const metadata = createSyncMetadata(facts => status.setFacts(facts));
  let timer = null;
  let flushHook = null;

  const draftKey = id => `${key}.draft.${id}`;
  const serialize = () => ({ ...readDoc(), ...metadata.snapshot(), savedAt: Date.now() });
  const writeCache = (cacheKey = key) => {
    try {
      cache.setItem(cacheKey, JSON.stringify(serialize()));
      return true;
    } catch (err) {
      console.warn('本地缓存写入失败', err);
      return false;
    }
  };
  const readCache = cacheKey => {
    try {
      const data = JSON.parse(cache.getItem(cacheKey));
      if (data?.v === 1 && data.nodes) return data;
    } catch (err) {
      console.warn('本地缓存读取失败', err);
    }
    return null;
  };
  const removeDraft = owner => {
    if (!owner) return;
    try { cache.removeItem(draftKey(owner)); } catch {}
  };
  const cancelTimer = () => {
    clearTimeout(timer);
    timer = null;
  };
  const restore = (data, doc = data || seed()) => {
    cancelTimer();
    metadata.restore(data);
    applyDoc(doc);
  };

  function flush() {
    cancelTimer();
    if (metadata.facts().frozen || !metadata.facts().pending) return;
    writeCache();
    flushHook?.();
  }

  return {
    readDoc,
    workspaceDoc: readDoc,
    hasPending: () => metadata.facts().pending,
    hasConflict: () => metadata.facts().conflict,
    getBaseRev: () => metadata.facts().baseRev,
    getGeneration: () => metadata.facts().generation,
    getOwner: () => metadata.facts().owner,
    save() {
      if (!metadata.changed()) return;
      clearTimeout(timer);
      timer = setTimeout(flush, 320);
    },
    flush,
    load() {
      metadata.thaw();
      status.setLifecycle('idle');
      restore(readCache(key));
    },
    /** 测试/导入入口：直接替换工作区和元数据，不要求调用方了解缓存格式。 */
    replace(doc, initial = {}) {
      cancelTimer();
      metadata.restore({ ...initial, owner: initial.owner || null });
      applyDoc(doc);
    },
    useAccount(id) {
      const before = metadata.facts();
      if (id === before.owner) return;
      if (before.owner && before.pending) writeCache(draftKey(before.owner));
      const parked = readCache(draftKey(id));
      if (parked || before.owner) restore(parked);
      metadata.switchAccount(id);
    },
    adoptWorkspace(doc, rev, pending = false) {
      cancelTimer();
      metadata.adopt(rev, pending);
      applyDoc(doc);
      if (writeCache()) removeDraft(metadata.facts().owner);
    },
    confirmPush(rev, submittedGeneration) {
      metadata.confirm(rev, submittedGeneration);
      if (writeCache()) removeDraft(metadata.facts().owner);
    },
    retainConflict() {
      metadata.retainConflict();
      writeCache();
    },
    clearCache() {
      metadata.freeze();
      cancelTimer();
      const { owner, pending } = metadata.facts();
      if (pending && !writeCache(owner ? draftKey(owner) : key)) return;
      if (pending && !owner) return;
      try { cache.removeItem(key); } catch {}
      metadata.switchAccount(null);
    },
    onFlush(fn) { flushHook = fn; },
    onSaveStatus: fn => status.onChange(fn),
  };
}

/** 本地存储 adapter：测试可注入 Map，生产无需改同步调用路径。 */
export function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: cacheKey => values.get(cacheKey) ?? null,
    setItem: (cacheKey, value) => values.set(cacheKey, value),
    removeItem: cacheKey => values.delete(cacheKey),
  };
}
