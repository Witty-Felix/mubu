/* 纯内核单测：不起 Chrome，不碰 DOM，直接跑 split/indent/paste/undo。
   跑法：node --test tools/tests/mobile-session.mjs */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionState, dispatch, makeFocus, historyFlags,
} from '../../site/js/mobile-session-core.js';
import { mkOutline } from '../../site/js/model.js';

function fixtureDoc() {
  return {
    id: 'd1',
    name: '测试',
    outline: mkOutline([[0, '甲'], [1, '乙'], [0, '丙']]),
  };
}

test('input-line 把文字写进当前行', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  const { effects } = dispatch(s, doc, makeFocus({ id, start: 2, end: 2 }), { type: 'input-line', text: '甲乙' });
  assert.equal(doc.outline[0].text, '甲乙');
  assert.ok(effects.some((e) => e.kind === 'touch'));
});

test('split 行中回车：光标前留原行，光标后进新行', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  // 把光标放到第 0 位（"甲"前），回车后：原行空，"甲"落到新行
  const id = doc.outline[0].id;
  const { effects } = dispatch(s, doc, makeFocus({ id, start: 0, end: 0 }), { type: 'split' });
  // start=0/end=0 走行首分支：在原行前插空行
  assert.equal(doc.outline.length, 4);
  assert.equal(doc.outline[0].text, '');
  assert.equal(doc.outline[1].text, '甲');
  const focus = effects.find((e) => e.kind === 'focus');
  assert.equal(focus.id, doc.outline[0].id);
  assert.equal(focus.start, 0);
});

test('split 行中（中间位置）：原行保留前半，新行保留后半', () => {
  const doc = { id: 'd1', name: 'x', outline: mkOutline([[0, '甲乙丙']]) };
  const s = createSessionState();
  const id = doc.outline[0].id;
  // 光标放到 1（"甲"和"乙"之间），回车：原行 "甲"，新行 "乙丙"
  const { effects } = dispatch(s, doc, makeFocus({ id, start: 1, end: 1 }), { type: 'split' });
  assert.equal(doc.outline.length, 2);
  assert.equal(doc.outline[0].text, '甲');
  assert.equal(doc.outline[1].text, '乙丙');
  const focus = effects.find((e) => e.kind === 'focus');
  assert.equal(focus.id, doc.outline[1].id);
  assert.equal(focus.start, 0);
});

test('split 行尾回车：接在整块之后', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  // 甲(level 0) 有一个子主题乙(level 1)，行尾回车要跳过子树
  const id = doc.outline[0].id;
  const { effects } = dispatch(s, doc, makeFocus({ id, start: 1, end: 1 }), { type: 'split' });
  assert.equal(doc.outline.length, 4);
  // 新行插到整块之后（下标 2），不是紧跟甲（下标 1）
  assert.equal(doc.outline[2].text, '');
  const focus = effects.find((e) => e.kind === 'focus');
  assert.equal(focus.id, doc.outline[2].id);
});

test('split 行首回车：在当前行之前插空行', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id, start: 0, end: 0 }), { type: 'split' });
  assert.equal(doc.outline.length, 4);
  assert.equal(doc.outline[0].text, '');
  assert.equal(doc.outline[1].text, '甲');
});

test('indent：甲缩进失败（首行无兄弟），乙可降一级', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const idA = doc.outline[0].id;
  // 甲 level 0 → indent 应无效
  dispatch(s, doc, makeFocus({ id: idA }), { type: 'indent' });
  assert.equal(doc.outline[0].level, 0);
  // 丙 level 0 → indent 应有效（前一行乙 level 1，丙可以降到 1）
  const idC = doc.outline[2].id;
  dispatch(s, doc, makeFocus({ id: idC }), { type: 'indent' });
  assert.equal(doc.outline[2].level, 1);
});

test('remove：删除最后一行是 no-op', () => {
  const doc = { id: 'd1', name: 'x', outline: mkOutline([[0, '唯一']]) };
  const s = createSessionState();
  const id = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id }), { type: 'remove' });
  assert.equal(doc.outline.length, 1);
});

test('remove：删除有子主题的行，子主题上提', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const idA = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id: idA }), { type: 'remove' });
  // 原本甲(0)/乙(1)/丙(0)，删甲后乙上提到 0，丙仍 0
  assert.equal(doc.outline.length, 2);
  assert.equal(doc.outline[0].text, '乙');
  assert.equal(doc.outline[0].level, 0);
});

test('undo / redo：撤销回到上一个快照', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id, start: 1, end: 1 }), { type: 'input-line', text: '甲改' });
  // 没有 record 动作时 undo 栈是空的——这是 record 的职责
  assert.equal(historyFlags(s, doc.id).undo, false);

  // 显式 record 之后再改一次，undo 就能回去
  dispatch(s, doc, makeFocus({ id }), { type: 'record' });
  dispatch(s, doc, makeFocus({ id, start: 2, end: 2 }), { type: 'input-line', text: '甲改再改' });
  assert.equal(doc.outline[0].text, '甲改再改');
  dispatch(s, doc, makeFocus({ id }), { type: 'undo' });
  assert.equal(doc.outline[0].text, '甲改');
  dispatch(s, doc, makeFocus({ id }), { type: 'redo' });
  assert.equal(doc.outline[0].text, '甲改再改');
});

test('paste-text：在光标处插入，返回新光标位置', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  const { effects } = dispatch(s, doc, makeFocus({ id, start: 1, end: 1 }), { type: 'paste-text', text: 'XY' });
  assert.equal(doc.outline[0].text, '甲XY');
  const focus = effects.find((e) => e.kind === 'focus');
  assert.equal(focus.start, 3);
});

test('paste-as-topics：解析缩进文本为多主题', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[2].id; // 丙
  const text = 'AAA\n  BBB\n  CCC\nDDD';
  const { effects } = dispatch(s, doc, makeFocus({ id }), { type: 'paste-as-topics', text });
  assert.ok(doc.outline.length >= 6);
  const update = effects.find((e) => e.kind === 'update-ui');
  assert.ok(update?.patch?.mLine);
});

test('apply-line-fmt：toggle bold 没选区时整行加粗', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id, start: 1, end: 1 }), { type: 'apply-line-fmt', key: 'bold' });
  assert.equal(doc.outline[0].fmt?.bold, true);
  dispatch(s, doc, makeFocus({ id, start: 1, end: 1 }), { type: 'apply-line-fmt', key: 'bold' });
  assert.equal(doc.outline[0].fmt?.bold, false);
});

test('composition-end 同行才 flush input', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id }), { type: 'composition-start' });
  const r1 = dispatch(s, doc, makeFocus({ id }), { type: 'composition-end' });
  assert.equal(r1.flushInput, true);

  // 跨行：compositionstart 在 A，end 在 B，不应 flush
  const id2 = doc.outline[1].id;
  dispatch(s, doc, makeFocus({ id }), { type: 'composition-start' });
  const r2 = dispatch(s, doc, makeFocus({ id: id2 }), { type: 'composition-end' });
  assert.equal(r2.flushInput, false);
});

test('reset：清空 session', () => {
  const doc = fixtureDoc();
  const s = createSessionState();
  const id = doc.outline[0].id;
  dispatch(s, doc, makeFocus({ id }), { type: 'composition-start' });
  dispatch(s, doc, makeFocus({ id }), { type: 'record' });
  assert.equal(s.compositionLineId, id);
  dispatch(s, null, makeFocus(), { type: 'reset' });
  assert.equal(s.compositionLineId, null);
  assert.equal(s.pasteText, null);
  assert.equal(s.histories.size, 0);
});
