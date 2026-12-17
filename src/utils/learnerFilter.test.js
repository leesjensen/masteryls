import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerLabel, learnerMatchesQuery, filterRowsByLearnerQuery } from './learnerFilter.js';

const roster = new Map([
  ['u1', { name: 'John Smith', email: 'js@x.com' }],
  ['u2', { name: 'Amy Wood', email: 'amy.jones@x.com' }],
  ['u3', { name: 'Cody', email: 'cody@x.com' }],
]);

test('learnerLabel prefers name, then email, then id', () => {
  assert.equal(learnerLabel('u1', roster), 'John Smith');
  assert.equal(learnerLabel('u4', roster), 'u4');
  assert.equal(learnerLabel(null, roster), 'Unknown learner');
});

test('learnerMatchesQuery matches a case-insensitive substring of the name or email', () => {
  assert.equal(learnerMatchesQuery('u1', 'jo', roster), true); // name
  assert.equal(learnerMatchesQuery('u2', 'JO', roster), true); // email
  assert.equal(learnerMatchesQuery('u3', 'jo', roster), false);
  assert.equal(learnerMatchesQuery('u3', '  ', roster), true); // empty query matches everyone
  assert.equal(learnerMatchesQuery('u9', 'jo', roster), false); // not on the roster
});

test('filterRowsByLearnerQuery keeps the rows of every matching learner', () => {
  const rows = [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }];
  assert.deepEqual(filterRowsByLearnerQuery(rows, 'jo', roster).map((r) => r.userId), ['u1', 'u2']);
  assert.equal(filterRowsByLearnerQuery(rows, '', roster).length, 3);
  assert.deepEqual(filterRowsByLearnerQuery(null, 'jo', roster), []);
});
