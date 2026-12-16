import test from 'node:test';
import assert from 'node:assert/strict';
import { dropPosition, fieldDropId, itemDragId, moveScheduleItem, moveSession, sessionDragId } from './scheduleDragDrop.js';

const session = (id, week, fields = {}) => ({ id, week, dueItems: [], topicsCovered: [], slides: [], ...fields });
const ids = (rows) => rows.map((row) => `${row.id}@${row.week}`);

test('drag ids are namespaced so repeated parsed item ids never collide', () => {
  assert.notEqual(itemDragId('week-0', 'topicsCovered', 'item-0'), itemDragId('week-1', 'topicsCovered', 'item-0'));
  assert.notEqual(itemDragId('week-0', 'dueItems', 'item-0'), itemDragId('week-0', 'topicsCovered', 'item-0'));
  assert.notEqual(sessionDragId('a'), fieldDropId('a', 'slides'));
});

test('dropPosition splits the target at its midpoint on the given axis', () => {
  const rect = { top: 100, left: 10, width: 40, height: 20 };
  assert.equal(dropPosition({ x: 0, y: 105 }, rect), 'before');
  assert.equal(dropPosition({ x: 0, y: 115 }, rect), 'after');
  assert.equal(dropPosition({ x: 20, y: 0 }, rect, 'x'), 'before');
  assert.equal(dropPosition({ x: 40, y: 0 }, rect, 'x'), 'after');
  assert.equal(dropPosition(null, rect), 'after');
});

test('a session dragged down can be dropped before the first session of a later week', () => {
  const rows = [session('a', 1), session('b', 2), session('c', 2), session('d', 3), session('e', 3)];
  assert.deepEqual(ids(moveSession(rows, 'a', 'd', 'before')), ['b@2', 'c@2', 'a@3', 'd@3', 'e@3']);
  assert.deepEqual(ids(moveSession(rows, 'a', 'd', 'after')), ['b@2', 'c@2', 'd@3', 'a@3', 'e@3']);
});

test('a session dragged up can be dropped after the last session of an earlier week', () => {
  const rows = [session('a', 1), session('b', 1), session('c', 2), session('d', 2)];
  assert.deepEqual(ids(moveSession(rows, 'd', 'b', 'after')), ['a@1', 'b@1', 'd@1', 'c@2']);
  assert.deepEqual(ids(moveSession(rows, 'd', 'a', 'before')), ['d@1', 'a@1', 'b@1', 'c@2']);
});

test('moveSession ignores a drop on itself or an unknown session', () => {
  const rows = [session('a', 1), session('b', 1)];
  assert.equal(moveSession(rows, 'a', 'a', 'before'), rows);
  assert.equal(moveSession(rows, 'a', 'zz', 'before'), rows);
});

test('an item moves to another session before or after a target item, or to the end', () => {
  const rows = [
    session('s1', 1, { topicsCovered: [{ id: 'item-0', text: 'A', href: '/a' }, { id: 'item-1', text: 'B', href: '/b' }] }),
    session('s2', 1, { topicsCovered: [{ id: 'item-0', text: 'C', href: '/c' }] }),
  ];
  const before = moveScheduleItem(rows, { rowId: 's1', field: 'topicsCovered', itemId: 'item-1' }, { rowId: 's2', field: 'topicsCovered', overItemId: 'item-0', position: 'before' });
  assert.deepEqual(before[0].topicsCovered.map((i) => i.text), ['A']);
  assert.deepEqual(before[1].topicsCovered.map((i) => i.text), ['B', 'C']);

  const appended = moveScheduleItem(rows, { rowId: 's1', field: 'topicsCovered', itemId: 'item-0' }, { rowId: 's2', field: 'topicsCovered' });
  assert.deepEqual(appended[1].topicsCovered.map((i) => i.text), ['C', 'A']);
  // The moved item gets a fresh id because `item-0` is already used in the target list.
  const ids2 = appended[1].topicsCovered.map((i) => i.id);
  assert.equal(new Set(ids2).size, 2);
});

test('an item reorders within its own list', () => {
  const rows = [session('s1', 1, { slides: [{ id: 'x', text: 'X' }, { id: 'y', text: 'Y' }, { id: 'z', text: 'Z' }] })];
  const moved = moveScheduleItem(rows, { rowId: 's1', field: 'slides', itemId: 'x' }, { rowId: 's1', field: 'slides', overItemId: 'z', position: 'after' });
  assert.deepEqual(moved[0].slides.map((i) => i.id), ['y', 'z', 'x']);
  const first = moveScheduleItem(rows, { rowId: 's1', field: 'slides', itemId: 'z' }, { rowId: 's1', field: 'slides', overItemId: 'x', position: 'before' });
  assert.deepEqual(first[0].slides.map((i) => i.id), ['z', 'x', 'y']);
});

test('items stay in their column: a move to another field is ignored', () => {
  const rows = [session('s1', 1, { dueItems: [{ id: 'd', text: 'A', href: '/a' }] }), session('s2', 1)];
  for (const field of ['topicsCovered', 'slides']) {
    assert.equal(moveScheduleItem(rows, { rowId: 's1', field: 'dueItems', itemId: 'd' }, { rowId: 's2', field }), rows);
  }
  const moved = moveScheduleItem(rows, { rowId: 's1', field: 'dueItems', itemId: 'd' }, { rowId: 's2', field: 'dueItems' });
  assert.deepEqual(moved[1].dueItems.map((i) => i.text), ['A']);
  assert.deepEqual(moved[0].dueItems, []);
});
