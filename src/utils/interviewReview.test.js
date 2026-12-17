import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCompletedFinalInterviewRow, latestFinalInterviewEvaluations, practiceInterviewEvaluations, interviewEvaluationsByLearner, sortEvaluationsByLearner } from './interviewReview.js';

function finalRow(overrides = {}) {
  return {
    userId: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    details: { mode: 'final', interviewState: 'completed', evaluation: { competency: {} }, difficulty: 4, masteryScore: 82 },
    ...overrides,
  };
}

test('isCompletedFinalInterviewRow accepts a completed final with an evaluation', () => {
  assert.equal(isCompletedFinalInterviewRow(finalRow()), true);
  // accepts the legacy `state` key as well as `interviewState`
  assert.equal(isCompletedFinalInterviewRow(finalRow({ details: { mode: 'final', state: 'completed', evaluation: {} } })), true);
});

test('isCompletedFinalInterviewRow rejects practice, in-progress, no-evaluation, and roster-less rows', () => {
  assert.equal(isCompletedFinalInterviewRow(finalRow({ details: { mode: 'practice', interviewState: 'completed', evaluation: {} } })), false);
  assert.equal(isCompletedFinalInterviewRow(finalRow({ details: { mode: 'final', interviewState: 'inProgress', evaluation: {} } })), false);
  assert.equal(isCompletedFinalInterviewRow(finalRow({ details: { mode: 'final', interviewState: 'completed' } })), false);
  assert.equal(isCompletedFinalInterviewRow(finalRow({ userId: null })), false);
  assert.equal(isCompletedFinalInterviewRow(null), false);
  assert.equal(isCompletedFinalInterviewRow({}), false);
});

test('latestFinalInterviewEvaluations keeps one newest final per learner and maps fields', () => {
  const rows = [
    finalRow({ userId: 'u1', createdAt: '2026-01-01T00:00:00.000Z', details: { mode: 'final', interviewState: 'completed', evaluation: { tag: 'old' }, difficulty: 3, masteryScore: 50 } }),
    finalRow({ userId: 'u1', createdAt: '2026-02-01T00:00:00.000Z', details: { mode: 'final', interviewState: 'completed', evaluation: { tag: 'new' }, difficulty: 3, masteryScore: 70 } }),
    finalRow({ userId: 'u2', createdAt: '2026-01-15T00:00:00.000Z', details: { mode: 'final', interviewState: 'completed', evaluation: { tag: 'u2' }, difficulty: 5, masteryScore: 90 } }),
    // practice + in-progress rows must be ignored
    finalRow({ userId: 'u3', details: { mode: 'practice', interviewState: 'completed', evaluation: {} } }),
    finalRow({ userId: 'u4', details: { mode: 'final', interviewState: 'inProgress', evaluation: {} } }),
  ];

  const result = latestFinalInterviewEvaluations(rows);
  assert.equal(result.length, 2);
  const u1 = result.find((r) => r.userId === 'u1');
  assert.equal(u1.evaluation.tag, 'new');
  assert.equal(u1.masteryScore, 70);
  const u2 = result.find((r) => r.userId === 'u2');
  assert.equal(u2.difficulty, 5);
});

test('latestFinalInterviewEvaluations yields null difficulty/masteryScore for legacy rows', () => {
  const [entry] = latestFinalInterviewEvaluations([finalRow({ details: { mode: 'final', interviewState: 'completed', evaluation: {} } })]);
  assert.equal(entry.difficulty, null);
  assert.equal(entry.masteryScore, null);
});

test('latestFinalInterviewEvaluations carries pasteCount, distinguishing a real 0 from legacy null', () => {
  const [withPastes] = latestFinalInterviewEvaluations([finalRow({ details: { mode: 'final', interviewState: 'completed', evaluation: {}, pasteCount: 3 } })]);
  assert.equal(withPastes.pasteCount, 3);
  const [zeroPastes] = latestFinalInterviewEvaluations([finalRow({ details: { mode: 'final', interviewState: 'completed', evaluation: {}, pasteCount: 0 } })]);
  assert.equal(zeroPastes.pasteCount, 0);
  const [legacy] = latestFinalInterviewEvaluations([finalRow({ details: { mode: 'final', interviewState: 'completed', evaluation: {} } })]);
  assert.equal(legacy.pasteCount, null);
});

test('latestFinalInterviewEvaluations tolerates empty/undefined input', () => {
  assert.deepEqual(latestFinalInterviewEvaluations([]), []);
  assert.deepEqual(latestFinalInterviewEvaluations(undefined), []);
});

test('sortEvaluationsByLearner orders by name, falling back to email then id', () => {
  const learners = new Map([
    ['u1', { name: 'Zoe' }],
    ['u2', { name: 'Alice' }],
    ['u3', { email: 'mike@example.com' }],
  ]);
  const sorted = sortEvaluationsByLearner([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }], learners);
  assert.deepEqual(sorted.map((e) => e.userId), ['u2', 'u3', 'u4', 'u1']);
});

test('latestFinalInterviewEvaluations uses recorded startedAt for total time', () => {
  const [entry] = latestFinalInterviewEvaluations([
    { userId: 'u1', createdAt: '2026-12-01T10:30:00Z', details: { mode: 'final', interviewState: 'completed', evaluation: {}, startedAt: Date.parse('2026-12-01T10:00:00Z') } },
  ]);
  assert.equal(entry.elapsedSeconds, 1800);
});

test('latestFinalInterviewEvaluations derives legacy total time from the earliest in-progress final row', () => {
  const rows = [
    { userId: 'u1', createdAt: '2026-12-01T09:00:00Z', details: { mode: 'practice', interviewState: 'inProgress' } },
    { userId: 'u1', createdAt: '2026-12-01T10:00:00Z', details: { mode: 'final', interviewState: 'inProgress', sessionsCompleted: 0 } },
    { userId: 'u1', createdAt: '2026-12-01T10:20:00Z', details: { mode: 'final', interviewState: 'inProgress', sessionsCompleted: 1 } },
    { userId: 'u1', createdAt: '2026-12-01T10:45:00Z', details: { mode: 'final', interviewState: 'completed', evaluation: {} } },
    { userId: 'u2', createdAt: '2026-12-01T08:00:00Z', details: { mode: 'final', interviewState: 'inProgress' } },
  ];
  const u1 = latestFinalInterviewEvaluations(rows).find((r) => r.userId === 'u1');
  assert.equal(u1.elapsedSeconds, 45 * 60);
});

test('latestFinalInterviewEvaluations ignores in-progress rows from before an earlier completed final', () => {
  const rows = [
    { userId: 'u1', createdAt: '2026-12-01T08:00:00Z', details: { mode: 'final', interviewState: 'inProgress' } },
    { userId: 'u1', createdAt: '2026-12-01T08:30:00Z', details: { mode: 'final', interviewState: 'completed', evaluation: {} } },
    { userId: 'u1', createdAt: '2026-12-02T10:00:00Z', details: { mode: 'final', interviewState: 'inProgress' } },
    { userId: 'u1', createdAt: '2026-12-02T10:10:00Z', details: { mode: 'final', interviewState: 'completed', evaluation: {} } },
  ];
  const [entry] = latestFinalInterviewEvaluations(rows);
  assert.equal(entry.elapsedSeconds, 600);
});

test('latestFinalInterviewEvaluations yields null total time when the start is unknown', () => {
  const [entry] = latestFinalInterviewEvaluations([{ userId: 'u1', createdAt: '2026-12-01T10:00:00Z', details: { mode: 'final', interviewState: 'completed', evaluation: {} } }]);
  assert.equal(entry.elapsedSeconds, null);
});

test('latestFinalInterviewEvaluations carries pasted/response word counts, null for older rows', () => {
  const [withWords] = latestFinalInterviewEvaluations([finalRow({ details: { mode: 'final', interviewState: 'completed', evaluation: {}, pasteCount: 2, pastedWords: 120, responseWords: 400 } })]);
  assert.equal(withWords.pastedWords, 120);
  assert.equal(withWords.responseWords, 400);
  const [older] = latestFinalInterviewEvaluations([finalRow({ details: { mode: 'final', interviewState: 'completed', evaluation: {}, pasteCount: 2 } })]);
  assert.equal(older.pastedWords, null);
  assert.equal(older.responseWords, null);
});

test('practiceInterviewEvaluations lists one learner\'s completed practice runs, newest first', () => {
  const evaluation = { version: 2 };
  const rows = [
    { id: 'a', userId: 'u1', createdAt: '2026-01-01T01:00:00Z', details: { mode: 'practice', interviewState: 'completed', startedAt: 1767225600000, difficulty: 2, masteryScore: 40, evaluation } },
    // The same run resumed and completed again: only the later completion is kept.
    { id: 'b', userId: 'u1', createdAt: '2026-01-01T02:00:00Z', details: { mode: 'practice', interviewState: 'completed', startedAt: 1767225600000, difficulty: 2, masteryScore: 55, evaluation } },
    { id: 'c', userId: 'u1', createdAt: '2026-01-03T00:00:00Z', details: { mode: 'practice', interviewState: 'completed', evaluation } },
    { id: 'd', userId: 'u1', createdAt: '2026-01-04T00:00:00Z', details: { mode: 'practice', interviewState: 'inProgress' } },
    { id: 'e', userId: 'u1', createdAt: '2026-01-05T00:00:00Z', details: { mode: 'final', interviewState: 'completed', evaluation } },
    { id: 'f', userId: 'u2', createdAt: '2026-01-05T00:00:00Z', details: { mode: 'practice', interviewState: 'completed', evaluation } },
  ];
  const list = practiceInterviewEvaluations(rows, 'u1');
  assert.deepEqual(list.map((e) => e.createdAt), ['2026-01-03T00:00:00Z', '2026-01-01T02:00:00Z']);
  assert.equal(list[1].mode, 'practice');
  assert.equal(list[1].masteryScore, 55);
  assert.equal(list[1].elapsedSeconds, 7200); // from the recorded startedAt
  assert.equal(list[0].elapsedSeconds, null); // no startedAt recorded
  assert.deepEqual(practiceInterviewEvaluations(null, 'u1'), []);
});

test('interviewEvaluationsByLearner includes learners with only practice runs', () => {
  const evaluation = { version: 2 };
  const rows = [
    { id: 'a', userId: 'u1', createdAt: '2026-01-02T00:00:00Z', details: { mode: 'final', interviewState: 'completed', evaluation } },
    { id: 'b', userId: 'u1', createdAt: '2026-01-01T00:00:00Z', details: { mode: 'practice', interviewState: 'completed', evaluation } },
    { id: 'c', userId: 'u2', createdAt: '2026-01-03T00:00:00Z', details: { mode: 'practice', interviewState: 'completed', evaluation } },
    { id: 'd', userId: 'u3', createdAt: '2026-01-03T00:00:00Z', details: { mode: 'practice', interviewState: 'inProgress' } },
  ];
  const byUser = Object.fromEntries(interviewEvaluationsByLearner(rows).map((entry) => [entry.userId, entry]));
  assert.deepEqual(Object.keys(byUser).sort(), ['u1', 'u2']);
  assert.equal(byUser.u1.final.createdAt, '2026-01-02T00:00:00Z');
  assert.equal(byUser.u1.practices.length, 1);
  assert.equal(byUser.u2.final, null);
  assert.equal(byUser.u2.practices[0].createdAt, '2026-01-03T00:00:00Z');
});
