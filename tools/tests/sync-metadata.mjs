import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSyncMetadata } from '../../site/js/sync-metadata.js';

test('冲突只能由保留操作进入，且始终伴随 pending', () => {
  const metadata = createSyncMetadata();
  metadata.adopt(3);
  assert.deepEqual(metadata.facts(), {
    owner: null, pending: false, baseRev: 3, conflict: false, generation: 1, frozen: false,
  });
  metadata.retainConflict();
  assert.equal(metadata.facts().pending, true);
  assert.equal(metadata.facts().conflict, true);
  metadata.adopt(4, true);
  assert.equal(metadata.facts().conflict, false);
});

test('confirm 只确认提交版本，在途新编辑仍保持 pending', () => {
  const metadata = createSyncMetadata();
  metadata.adopt(1);
  metadata.changed();
  const submitted = metadata.facts().generation;
  metadata.changed();
  metadata.confirm(2, submitted);
  assert.equal(metadata.facts().baseRev, 2);
  assert.equal(metadata.facts().pending, true);
  metadata.confirm(3, metadata.facts().generation);
  assert.equal(metadata.facts().pending, false);
});

test('冻结后不再接受编辑，恢复缓存会推进 generation', () => {
  const metadata = createSyncMetadata();
  metadata.adopt(1);
  const generation = metadata.facts().generation;
  metadata.freeze();
  assert.equal(metadata.changed(), false);
  assert.equal(metadata.facts().generation, generation);
  metadata.thaw();
  metadata.restore({ pending: true, baseRev: -1, conflict: true });
  assert.equal(metadata.facts().generation, generation + 1);
  assert.equal(metadata.facts().baseRev, null);
  assert.equal(metadata.facts().conflict, true);
});
