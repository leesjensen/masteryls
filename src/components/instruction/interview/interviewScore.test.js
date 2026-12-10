import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countRunPastes, summarizeInterviewRun, summarizeRunPastes, selectInterviewRunToRestore, sessionsForEvaluation } from './interviewScore.js';

test('countRunPastes sums user-message pasteCount across all sessions', () => {
  const run = {
    sessions: [
      { messages: [
        { role: 'model', text: 'hi' },
        { role: 'user', text: 'a', pasteCount: 2 },
        { role: 'user', text: 'b' }, // no paste
      ] },
      { messages: [
        { role: 'user', text: 'c', pasteCount: 1 },
        { role: 'model', text: 'ok', pasteCount: 9 }, // model rows never count
      ] },
    ],
  };
  assert.equal(countRunPastes(run), 3);
});

test('countRunPastes tolerates missing/empty sessions and messages', () => {
  assert.equal(countRunPastes(undefined), 0);
  assert.equal(countRunPastes({}), 0);
  assert.equal(countRunPastes({ sessions: [{}, { messages: [] }] }), 0);
});

test('summarizeInterviewRun exposes the run paste total', () => {
  const run = { sessions: [{ messages: [{ role: 'user', text: 'x', pasteCount: 4 }] }] };
  assert.equal(summarizeInterviewRun(run, 3).pasteCount, 4);
});

test('selectInterviewRunToRestore: a learner sees their selected practice run, an observer sees the final', () => {
  const state = {
    practiceRuns: [{ runId: 'p1' }, { runId: 'p2' }],
    selectedPracticeRunId: 'p2',
    finalRun: { runId: 'f1', completedAt: 1 },
  };
  // Learner view: once the final is finished, the explicitly-selected practice run wins.
  assert.equal(selectInterviewRunToRestore(state, { observing: false })?.runId, 'p2');
  // Observer view (the regression: observing must land on the learner's FINAL, not a practice run).
  assert.equal(selectInterviewRunToRestore(state, { observing: true })?.runId, 'f1');
});

test('selectInterviewRunToRestore falls back sensibly and tolerates empty state', () => {
  // Learner with no selected practice run falls back to the final.
  assert.equal(selectInterviewRunToRestore({ practiceRuns: [{ runId: 'p1' }], finalRun: { runId: 'f1' } }, { observing: false })?.runId, 'f1');
  // Observer with no final falls back to the selected practice run.
  assert.equal(selectInterviewRunToRestore({ practiceRuns: [{ runId: 'p1' }], selectedPracticeRunId: 'p1' }, { observing: true })?.runId, 'p1');
  assert.equal(selectInterviewRunToRestore(undefined), null);
  assert.equal(selectInterviewRunToRestore({ practiceRuns: [], finalRun: null }, { observing: true }), null);
});

test('selectInterviewRunToRestore restores an unfinished final over a selected practice run', () => {
  // The regression: a learner with a final in progress and a stale practice selection was shown
  // the completed practice run (with a "Start final interview" button that replaced the final).
  const state = {
    practiceRuns: [{ runId: 'p1', completedAt: 1 }],
    selectedPracticeRunId: 'p1',
    finalRun: { runId: 'f1', completedAt: null },
  };
  assert.equal(selectInterviewRunToRestore(state, { observing: false })?.runId, 'f1');
  assert.equal(selectInterviewRunToRestore(state, { observing: true })?.runId, 'f1');
});

test('sessionsForEvaluation includes an answered in-progress session only when asked', () => {
  const sessions = [
    { sessionId: 'a', state: 'completed', messages: [] },
    { sessionId: 'b', state: 'inProgress', messages: [{ role: 'model', text: 'Hi' }, { role: 'user', text: 'Hello' }] },
    { sessionId: 'c', state: 'pending', messages: [] },
  ];
  assert.deepEqual(sessionsForEvaluation(sessions).map((s) => s.sessionId), ['a']);
  assert.deepEqual(sessionsForEvaluation(sessions, { includeInProgress: true }).map((s) => s.sessionId), ['a', 'b']);
  // An in-progress session the learner never answered is not evaluated.
  const unanswered = [{ sessionId: 'x', state: 'inProgress', messages: [{ role: 'model', text: 'Hi' }] }];
  assert.deepEqual(sessionsForEvaluation(unanswered, { includeInProgress: true }), []);
  assert.deepEqual(sessionsForEvaluation(undefined), []);
});

test('summarizeRunPastes totals pasted words against every word the learner sent', () => {
  const run = {
    sessions: [
      { messages: [{ role: 'user', text: 'one two three four', pasteCount: 1, pastedWords: 3 }, { role: 'model', text: 'ignored words here' }] },
      { messages: [{ role: 'user', text: 'five six' }] },
    ],
  };
  assert.deepEqual(summarizeRunPastes(run), { pasteCount: 1, pastedWords: 3, responseWords: 6 });
  const summary = summarizeInterviewRun(run, 3);
  assert.equal(summary.pastedWords, 3);
  assert.equal(summary.responseWords, 6);
});
