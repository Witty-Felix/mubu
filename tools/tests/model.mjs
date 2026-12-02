/* 大纲结构规则的单元回归：不碰 DOM、不碰存储
   用法：node --test tools/tests/model.mjs */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as model from '../../site/js/model.js';

const rows = (spec) => spec.map(([level, text]) => ({
  id: `t${text}`, level, text, done: false, collapsed: false,
}));
const shape = (ol) => ol.map((n) => `${n.level}:${n.text}`);

test('行尾回车：接在整块之后，不抢原有子树', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [1, 'a2'], [0, 'B']]);
  const added = model.insertTopic(ol, 0, 'sibling');
  added.text = '新';
  assert.deepEqual(shape(ol), ['0:A', '1:a1', '1:a2', '0:新', '0:B']);
});

test('行首回车：插在当前行之前，原有子树仍跟着原行', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [0, 'B']]);
  const added = model.insertBefore(ol, 0, ol[0].level);
  added.text = '新';
  assert.deepEqual(shape(ol), ['0:新', '0:A', '1:a1', '0:B']);
});

test('行中拆分：后半句紧贴原行，子树改挂后半句', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [0, 'B']]);
  const next = model.splitTopic(ol, 0);
  next.text = '后半';
  assert.deepEqual(shape(ol), ['0:A', '0:后半', '1:a1', '0:B']);
});

test('子主题插在块尾并降一级', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [0, 'B']]);
  const added = model.insertTopic(ol, 0, 'child');
  added.text = '子';
  assert.deepEqual(shape(ol), ['0:A', '1:a1', '1:子', '0:B']);
});

test('同级兄弟定位与整块移动', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [1, 'a2'], [0, 'B'], [1, 'b1']]);
  assert.equal(model.previousSiblingIndex(ol, 3), 0);
  assert.equal(model.previousSiblingIndex(ol, 0), -1);
  assert.equal(model.previousSiblingIndex(ol, 2), 1);

  assert.equal(model.canMoveBlock(ol, 0, 1), true);
  assert.equal(model.canMoveBlock(ol, 0, -1), false);
  assert.equal(model.canMoveBlock(ol, 1, -1), false); // a1 是第一个子主题

  assert.equal(model.moveBlock(ol, 3, -1), true);
  assert.deepEqual(shape(ol), ['0:B', '1:b1', '0:A', '1:a1', '1:a2']);
});

test('缩进上限：只能降到上一个同级 + 1', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [1, 'a2']]);
  assert.equal(model.canIndent(ol, 0), false);
  assert.equal(model.canIndent(ol, 1), false); // 已经是 A 的子级，不能再降
  assert.equal(model.canIndent(ol, 2), true); // a2 可以降到 a1 下面
  model.setIndent(ol, 2, 1);
  assert.deepEqual(shape(ol), ['0:A', '1:a1', '2:a2']);

  const flat = rows([[0, 'A'], [0, 'B']]);
  assert.equal(model.canIndent(flat, 1), true);
  model.setIndent(flat, 1, 1);
  assert.deepEqual(shape(flat), ['0:A', '1:B']);
  assert.equal(model.canIndent(flat, 1), false);
});

test('折叠与待办互不串味', () => {
  const node = { level: 0, text: 'A', collapsed: false, todo: false, done: false };
  model.toggleFold(node);
  assert.equal(node.collapsed, true);
  model.toggleTopicTodo(node);
  assert.equal(node.todo, true);
  assert.equal(node.done, false);
  node.done = true;
  model.toggleTopicTodo(node);
  assert.equal(node.todo, false);
  assert.equal(node.done, false, '取消待办要清掉完成态');
});

test('按级折叠只折叠对应层级', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [2, 'a11'], [0, 'B']]);
  model.collapseToLevel(ol, 2);
  assert.deepEqual(ol.map((n) => n.collapsed), [false, true, false, false]);
  model.collapseToLevel(ol, 0);
  assert.deepEqual(ol.map((n) => n.collapsed), [false, false, false, false]);
});

test('粘贴解析：缩进变层级，列表符去掉', () => {
  const parsed = model.parsePastedTopics('第一行\n  第二行\n    - 第三行\n第四行');
  assert.deepEqual(parsed.map((r) => [r.depth, r.text]), [[0, '第一行'], [1, '第二行'], [2, '第三行'], [0, '第四行']]);
  assert.deepEqual(model.parsePastedTopics('只有一行'), []);
});

test('粘贴成主题：插在块尾且保留相对层级', () => {
  const ol = rows([[0, 'A'], [1, 'a1'], [0, 'B']]);
  model.insertPastedTopics(ol, 0, model.parsePastedTopics('X\n  Y'));
  assert.deepEqual(shape(ol), ['0:A', '1:a1', '0:X', '1:Y', '0:B']);
});
