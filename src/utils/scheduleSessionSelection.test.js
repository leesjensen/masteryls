import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextScheduleSessionSelection,
  toggleScheduleSessionSelection,
  clearScheduleSessionSelection,
  getScheduleSessionSelection,
  subscribeScheduleSessionSelection,
  topicIdsFromHrefs,
} from './scheduleSessionSelection.js';

test('nextScheduleSessionSelection selects, switches, and toggles off', () => {
  const a = nextScheduleSessionSelection(null, { courseId: 'c1', rowKey: '10', topicIds: ['t1', 't1', 't2'] });
  assert.deepEqual(a, { courseId: 'c1', rowKey: '10', topicIds: ['t1', 't2'] });
  const b = nextScheduleSessionSelection(a, { courseId: 'c1', rowKey: '12', topicIds: ['t3'] });
  assert.deepEqual(b, { courseId: 'c1', rowKey: '12', topicIds: ['t3'] });
  assert.equal(nextScheduleSessionSelection(b, { courseId: 'c1', rowKey: '12', topicIds: ['t3'] }), null);
  // The same row key in another course is a different session.
  assert.equal(nextScheduleSessionSelection(b, { courseId: 'c2', rowKey: '12', topicIds: [] }).courseId, 'c2');
});

test('the shared store notifies subscribers on toggle and clear', () => {
  let calls = 0;
  const unsubscribe = subscribeScheduleSessionSelection(() => {
    calls += 1;
  });
  toggleScheduleSessionSelection({ courseId: 'c1', rowKey: '5', topicIds: ['t1'] });
  assert.equal(getScheduleSessionSelection().rowKey, '5');
  clearScheduleSessionSelection();
  assert.equal(getScheduleSessionSelection(), null);
  clearScheduleSessionSelection(); // already clear: no notification
  unsubscribe();
  assert.equal(calls, 2);
});

test('topicIdsFromHrefs reads in-app topic links only', () => {
  assert.deepEqual(
    topicIdsFromHrefs(['/course/c1/topic/t1', '/course/c1/topic/t2#part', 'https://example.com', '/course/c1/topic/t1?x=1', null]),
    ['t1', 't2'],
  );
});
