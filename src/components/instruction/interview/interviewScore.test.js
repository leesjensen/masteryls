import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countRunPastes, summarizeInterviewRun, summarizeRunPastes, selectInterviewRunToRestore, sessionsForEvaluation, findOpenInterviewRun, computeInterviewScore, withInterviewCoverage, interviewCompletionGap, formatInterviewFeedbackForCanvas } from './interviewScore.js';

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

function strongEvaluation(sessionTitles) {
  const strong = [{ detail: 'a', polarity: 'positive', impact: 'strong' }, { detail: 'b', polarity: 'positive', impact: 'strong' }, { detail: 'c', polarity: 'positive', impact: 'strong' }];
  return {
    sessions: sessionTitles.map((title) => ({ sessionId: title, rating: 'Exemplary', evidence: strong })),
    competency: { rating: 'Exemplary', attributes: [{ name: 'Communication', rating: 'Exemplary', evidence: strong }] },
    disposition: { rating: 'Exemplary', attributes: [{ name: 'Curiosity', rating: 'Exemplary', evidence: strong }] },
  };
}

test('a final ended after one of four sessions scores the unfinished sessions as 0', () => {
  const sessions = [
    { sessionId: 's0', title: 'Screen', state: 'completed', messages: [{ role: 'user', text: 'hi' }] },
    { sessionId: 's1', title: 'Technical', state: 'inProgress', messages: [] },
    { sessionId: 's2', title: 'Team', state: 'pending', messages: [] },
    { sessionId: 's3', title: 'Hiring manager', state: 'pending', messages: [] },
  ];
  const run = { mode: 'final', sessions };
  const evaluated = sessionsForEvaluation(sessions, { includeInProgress: true });
  const evaluation = strongEvaluation(['Screen']);

  assert.equal(computeInterviewScore(evaluation, 3).score, 100, 'unstamped: averages only evaluated sessions');
  const stamped = withInterviewCoverage(evaluation, run, evaluated);
  assert.deepEqual(stamped.coverage, { total: 4, notCompleted: ['Technical', 'Team', 'Hiring manager'] });
  const scored = computeInterviewScore(stamped, 3);
  assert.equal(scored.score, 25);
  assert.equal(scored.sessions.attributes.length, 4);
  assert.match(scored.sessions.summary, /1 of 4 interview sessions completed/);
  assert.equal(summarizeInterviewRun({ ...run, evaluation: stamped }, 3).score, 25, 'mastery uses the penalized score');
  assert.match(formatInterviewFeedbackForCanvas(stamped, 3), /Overall: 25\/100/, 'Canvas feedback uses the penalized score');
  assert.deepEqual(interviewCompletionGap(run), { total: 4, unfinished: 3 });
});

test('withInterviewCoverage leaves practice runs and fully evaluated finals unstamped', () => {
  const sessions = [{ sessionId: 's0', title: 'Screen', state: 'completed' }, { sessionId: 's1', title: 'Team', state: 'pending' }];
  const evaluation = strongEvaluation(['Screen']);
  assert.equal(withInterviewCoverage(evaluation, { mode: 'practice', sessions }, [sessions[0]]), evaluation);
  assert.equal(withInterviewCoverage({ ...evaluation, coverage: { total: 2, notCompleted: ['Team'] } }, { mode: 'final', sessions }, sessions).coverage, undefined);
  assert.equal(withInterviewCoverage(null, { mode: 'final', sessions }, []), null);
});

test('an evaluation that dropped an evaluated session still averages over every session', () => {
  // e.g. the completion re-evaluation failed and the earlier evaluation (1 session) was kept
  const stamped = { ...strongEvaluation(['Screen']), coverage: { total: 4, notCompleted: ['Team', 'Hiring manager'] } };
  assert.equal(computeInterviewScore(stamped, 3).score, 25);
});

test('findOpenInterviewRun returns the one unfinished run, final first', () => {
  assert.equal(findOpenInterviewRun(null), null);
  assert.equal(findOpenInterviewRun({ practiceRuns: [{ runId: 'p1', completedAt: 1 }], finalRun: { runId: 'f1', completedAt: 2 } }), null);
  // An open final wins over an open practice run.
  assert.equal(findOpenInterviewRun({ practiceRuns: [{ runId: 'p1' }], finalRun: { runId: 'f1' } })?.runId, 'f1');
  // Legacy state with several open practice runs (from the removed Cancel): the selected one if
  // it is open, otherwise the most recent.
  const legacy = { practiceRuns: [{ runId: 'p1' }, { runId: 'p2' }, { runId: 'p3', completedAt: 1 }], finalRun: null };
  assert.equal(findOpenInterviewRun({ ...legacy, selectedPracticeRunId: 'p1' })?.runId, 'p1');
  assert.equal(findOpenInterviewRun({ ...legacy, selectedPracticeRunId: 'p3' })?.runId, 'p2');
});

test('selectInterviewRunToRestore restores an open practice run over a selected completed one', () => {
  // The old Cancel cleared the selection and left the run open; on return the learner must land
  // on that unfinished run, which has to be completed before anything else can start.
  const state = { practiceRuns: [{ runId: 'p1' }, { runId: 'p2', completedAt: 1 }], selectedPracticeRunId: 'p2', finalRun: null };
  assert.equal(selectInterviewRunToRestore(state)?.runId, 'p1');
});
