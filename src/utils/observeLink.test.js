import test from 'node:test';
import assert from 'node:assert/strict';
import { observeHref, readObserveParam } from './observeLink.js';

test('observeHref links to the topic with the learner to observe', () => {
  assert.equal(observeHref({ courseId: 'c1', topicId: 't1', learnerId: 'u1' }), '/course/c1/topic/t1?observe=u1');
  assert.equal(observeHref({ courseId: 'c1', learnerId: 'u1' }), '/course/c1?observe=u1');
  assert.equal(observeHref({ courseId: 'c1', topicId: 't1' }), null);
});

test('readObserveParam reads the learner id, or null', () => {
  assert.equal(readObserveParam('?observe=u1&tab=x'), 'u1');
  assert.equal(readObserveParam('?tab=x'), null);
  assert.equal(readObserveParam(''), null);
  assert.equal(readObserveParam('?observe=%20'), null);
});
