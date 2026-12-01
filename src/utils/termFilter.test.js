import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCurrentTermId, buildLearnerTermIndex, matchesTerm } from './termFilter.js';

const TERMS = [
  { id: 'fall', title: 'Fall', startDate: '2026-09-01', endDate: '2026-12-15' },
  { id: 'winter', title: 'Winter', startDate: '2027-01-05', endDate: '2027-04-20' },
];

test('resolveCurrentTermId picks the term whose range contains now', () => {
  assert.equal(resolveCurrentTermId(TERMS, new Date('2026-10-01')), 'fall');
  assert.equal(resolveCurrentTermId(TERMS, new Date('2027-02-01')), 'winter');
});

test('resolveCurrentTermId falls back to the last term when none is current', () => {
  // Between terms (or after all terms) → newest/last term.
  assert.equal(resolveCurrentTermId(TERMS, new Date('2026-12-20')), 'winter');
  assert.equal(resolveCurrentTermId(TERMS, new Date('2030-01-01')), 'winter');
});

test('resolveCurrentTermId ignores terms without a full date range for the "current" test', () => {
  const terms = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', startDate: '2026-01-01', endDate: '2026-06-01' }];
  // No term contains 2026-09; fall back to the last term (b).
  assert.equal(resolveCurrentTermId(terms, new Date('2026-09-01')), 'b');
});

test('resolveCurrentTermId tolerates empty/undefined', () => {
  assert.equal(resolveCurrentTermId([], new Date()), '');
  assert.equal(resolveCurrentTermId(undefined, new Date()), '');
});

test('buildLearnerTermIndex maps learner and enrollment to term via section', () => {
  const sections = [
    { id: 's1', termId: 'fall' },
    { id: 's2', termId: 'winter' },
    { id: 's3', termId: null }, // section without a term
  ];
  const enrollments = [
    { id: 'e1', learnerId: 'u1', sectionId: 's1' },
    { id: 'e2', learnerId: 'u2', sectionId: 's2' },
    { id: 'e3', learnerId: 'u3', sectionId: 's3' }, // section has no term → absent
    { id: 'e4', learnerId: 'u4', sectionId: null }, // no section → absent
  ];
  const { byUserId, byEnrollmentId } = buildLearnerTermIndex(enrollments, sections);
  assert.equal(byUserId.get('u1'), 'fall');
  assert.equal(byUserId.get('u2'), 'winter');
  assert.equal(byUserId.has('u3'), false);
  assert.equal(byUserId.has('u4'), false);
  assert.equal(byEnrollmentId.get('e1'), 'fall');
  assert.equal(byEnrollmentId.get('e2'), 'winter');
});

test('buildLearnerTermIndex tolerates empty input', () => {
  const { byUserId, byEnrollmentId } = buildLearnerTermIndex(undefined, undefined);
  assert.equal(byUserId.size, 0);
  assert.equal(byEnrollmentId.size, 0);
});

test('matchesTerm treats empty termId as "All terms"', () => {
  const idx = new Map([['u1', 'fall'], ['u2', 'winter']]);
  assert.equal(matchesTerm('u1', '', idx), true);
  assert.equal(matchesTerm('u3', '', idx), true);
  assert.equal(matchesTerm('u1', 'fall', idx), true);
  assert.equal(matchesTerm('u2', 'fall', idx), false);
  // a learner absent from the index never matches a specific term
  assert.equal(matchesTerm('u3', 'fall', idx), false);
});
