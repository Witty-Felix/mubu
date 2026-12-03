import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWorkspace, hydrateWorkspace, auditWorkspace } from '../../site/js/seed-pipeline.js';
import { assertSeedDefinitions } from '../seed-source.mjs';

function fixture() {
  const listRaw = {
    data: {
      documents: [
        { id: 'doc-1', name: '甲文档', folderId: 'folder-1', createTime: 1, updateTime: 2 },
        { id: 'doc-2', name: '乙文档', folderId: null, createTime: 3, updateTime: 4 },
      ],
      folders: [{ id: 'folder-1', name: '文件夹', folderId: null, createTime: 1, updateTime: 2 }],
      root_relation: JSON.stringify([{ type: 'folder', id: 'folder-1' }, { type: 'doc', id: 'doc-2' }]),
    },
  };
  const definitions = new Map([
    ['doc-1', { nodes: [{ text: '<b>甲</b> &amp; <span class="text-color-red">乙</span>', children: [{ text: '子', heading: 2, taskStatus: 1, note: '<b>备注</b>' }] }] }],
  ]);
  return { listRaw, definitions };
}

test('normalizeWorkspace 统一解析层级、rich、语义色与待办', () => {
  const { listRaw, definitions } = fixture();
  const ws = normalizeWorkspace(listRaw, definitions, { now: 0 });
  const doc = Object.values(ws.nodes).find(n => n.name === '甲文档');
  assert.equal(doc.outline[0].text, '甲 & 乙');
  assert.deepEqual(doc.outline[0].rich, [
    { start: 0, end: 1, fmt: { bold: true } },
    { start: 4, end: 5, fmt: { color: 'c:red' } },
  ]);
  assert.equal(doc.outline[1].level, 1);
  assert.equal(doc.outline[1].style, 1);
  assert.equal(doc.outline[1].todo, true);
  assert.equal(doc.outline[1].desc, '备注');
  assert.deepEqual(ws.roots, ['f1', 'ddoc-2']);
});

test('hydrateWorkspace 解析调色板并返回深拷贝', () => {
  const { listRaw, definitions } = fixture();
  const canonical = normalizeWorkspace(listRaw, definitions, { now: 0 });
  const hydrated = hydrateWorkspace(canonical, { text: { red: '#ff0000' }, mark: {} });
  const doc = Object.values(hydrated.nodes).find(n => n.name === '甲文档');
  assert.equal(doc.outline[0].rich[1].fmt.color, '#ff0000');
  doc.outline[0].text = '改';
  const original = Object.values(canonical.nodes).find(n => n.name === '甲文档');
  assert.equal(original.outline[0].text, '甲 & 乙');
});

test('auditWorkspace 用同一 normalization 核对 rich、层级与颜色', () => {
  const { listRaw, definitions } = fixture();
  const canonical = normalizeWorkspace(listRaw, definitions, { now: 0 });
  assert.equal(auditWorkspace(canonical, listRaw, definitions, { now: 0 }).richBad, 0);

  const doc = Object.values(canonical.nodes).find(n => n.name === '甲文档');
  doc.outline[0].rich[1].fmt.color = 'c:blue';
  doc.outline[0].color = 'c:blue';
  doc.outline[0].id = 'wrong-id';
  doc.outline[0].fmt = { bold: true };
  doc.outline[1].level = 0;
  const report = auditWorkspace(canonical, listRaw, definitions, { now: 0 });
  assert.equal(report.richBad, 1);
  assert.equal(report.levelBad, 1);
  assert.equal(report.colorBad, 1);
  assert.equal(report.idBad, 1);
  assert.equal(report.fmtBad, 1);
});

test('normalizeWorkspace 修剪尾空白后同步收窄 rich 范围', () => {
  const listRaw = {
    data: {
      documents: [{ id: 'doc-1', name: '甲', folderId: null, createTime: 1, updateTime: 1 }],
      folders: [], root_relation: '[]',
    },
  };
  const definitions = new Map([['doc-1', { nodes: [{ text: '<b>甲 </b>' }] }]]);
  const ws = normalizeWorkspace(listRaw, definitions, { now: 0 });
  const row = ws.nodes['ddoc-1'].outline[0];
  assert.equal(row.text, '甲');
  assert.deepEqual(row.rich, [{ start: 0, end: 1, fmt: { bold: true } }]);
});

test('assertSeedDefinitions 拒绝缺失或空 definition，避免 audit 假绿', () => {
  assert.throws(
    () => assertSeedDefinitions([{ id: 'doc-1' }], new Map()),
    /缺少或无效 1 份文档定义/,
  );
  assert.throws(
    () => assertSeedDefinitions([{ id: 'doc-1' }], new Map([['doc-1', { nodes: 'bad' }]])),
    /缺少或无效 1 份文档定义/,
  );
  assert.doesNotThrow(() => assertSeedDefinitions([{ id: 'doc-1' }], new Map([['doc-1', {}]])));
});

test('auditWorkspace 能发现缺失节点与 workspace 元数据偏差', () => {
  const { listRaw, definitions } = fixture();
  const canonical = normalizeWorkspace(listRaw, definitions, { now: 0 });
  const doc = Object.values(canonical.nodes).find(n => n.name === '甲文档');
  delete canonical.nodes[doc.id];
  canonical.ws = '错误空间';
  canonical.roots = [];
  const report = auditWorkspace(canonical, listRaw, definitions, { now: 0 });
  assert.equal(report.missingDocs, 1);
  assert.equal(report.metaBad, 1);
  assert.equal(report.rootsBad, 1);

  const empty = auditWorkspace({ ...canonical, nodes: {} }, listRaw, definitions, { now: 0 });
  assert.equal(empty.missingDocs, 2);
  assert.equal(empty.missingFolders, 1);
});
