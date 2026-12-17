import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countRunPastes, summarizeInterviewRun, summarizeRunPastes, selectInterviewRunToRestore, sessionsForEvaluation, findOpenInterviewRun, computeInterviewScore, withInterviewCoverage, interviewCompletionGap, formatInterviewFeedbackForCanvas, interviewEvidenceRequired, readInterviewConcerns, interviewImprovementTips, INTERVIEW_COMPONENTS } from './interviewScore.js';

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

const ev = (impact, polarity = 'positive') => ({ detail: `${polarity} ${impact}`, polarity, impact });

// Every component at the same evidence, so the total equals each component's score.
function uniformEvaluation(evidence) {
  const category = (key) => ({ components: INTERVIEW_COMPONENTS[key].map((c) => ({ name: c.name, evidence })) });
  return { version: 2, competency: category('competency'), disposition: category('disposition') };
}

test('a component score is its net evidence points over the points the difficulty requires', () => {
  const evaluation = uniformEvaluation([ev('strong'), ev('moderate')]); // +54
  assert.equal(computeInterviewScore(evaluation, 3).score, 54); // needs 100
  assert.equal(computeInterviewScore(evaluation, 1).score, 90); // needs 60
  assert.equal(computeInterviewScore(evaluation, 5).score, Math.round((54 / 140) * 100)); // needs 140
  assert.equal(computeInterviewScore(evaluation, 3).competency.components[0].level, 'Developing');
  assert.equal(computeInterviewScore(uniformEvaluation([ev('strong'), ev('strong'), ev('strong')]), 3).competency.components[0].score, 100, 'capped at Exemplary');
  assert.equal(interviewEvidenceRequired(9), 140);
});

test('negative evidence removes points and a component never drops below 0', () => {
  assert.equal(computeInterviewScore(uniformEvaluation([ev('strong'), ev('moderate', 'negative')]), 3).score, 14);
  const floor = computeInterviewScore(uniformEvaluation([ev('strong', 'negative')]), 3);
  assert.equal(floor.score, 0);
  assert.equal(floor.competency.components[0].net, -30);
  assert.equal(floor.competency.components[0].level, 'Beginning');
});

test('missing components count as no evidence and the total is 60% competency + 40% disposition', () => {
  const evaluation = {
    competency: { components: [{ name: 'role knowledge', evidence: [ev('strong'), ev('strong'), ev('strong')] }] }, // 100, then 0, 0, 0
    disposition: { components: [{ name: 'Curiosity', evidence: [ev('strong'), ev('strong'), ev('strong')] }, { name: 'Collaboration', evidence: [ev('strong'), ev('strong'), ev('strong')] }, { name: 'Demeanor', evidence: [ev('strong'), ev('strong'), ev('strong')] }] },
  };
  const scored = computeInterviewScore(evaluation, 3);
  assert.deepEqual(scored.competency.components.map((c) => c.name), ['Role Knowledge', 'Problem Solving', 'Communication', 'Relevant Experience']);
  assert.equal(scored.competency.score, 25);
  assert.equal(scored.disposition.score, 100);
  assert.equal(scored.score, 55);
});

test('an older evaluation (sessions + attributes + AI ratings) is re-scored from evidence alone', () => {
  const legacy = {
    sessions: [{ sessionId: 'Screen', rating: 'Exemplary', evidence: [ev('strong')] }],
    competency: { rating: 'Exemplary', attributes: [{ name: 'Communication', rating: 'Exemplary', evidence: [ev('strong'), ev('strong'), ev('strong')] }, { name: 'Technical Depth', rating: 'Exemplary', evidence: [] }] },
    disposition: { rating: 'Exemplary', attributes: [{ name: 'Curiosity', rating: 'Exemplary', evidence: [ev('strong'), ev('strong'), ev('strong')] }] },
  };
  const scored = computeInterviewScore(legacy, 3);
  // Communication 100 of the four fixed components, plus the extra Technical Depth (0): 100 / 5.
  assert.equal(scored.competency.score, 20);
  assert.equal(Math.round(scored.disposition.score), 33);
  assert.equal(scored.sessions, undefined);
});

test('a final ended after one of four sessions is scaled by the sessions completed', () => {
  const sessions = [
    { sessionId: 's0', title: 'Screen', state: 'completed', messages: [{ role: 'user', text: 'hi' }] },
    { sessionId: 's1', title: 'Technical', state: 'inProgress', messages: [] },
    { sessionId: 's2', title: 'Team', state: 'pending', messages: [] },
    { sessionId: 's3', title: 'Hiring manager', state: 'pending', messages: [] },
  ];
  const run = { mode: 'final', sessions };
  const evaluated = sessionsForEvaluation(sessions, { includeInProgress: true });
  const evaluation = uniformEvaluation([ev('strong'), ev('strong'), ev('strong')]);

  assert.equal(computeInterviewScore(evaluation, 3).score, 100);
  const stamped = withInterviewCoverage(evaluation, run, evaluated);
  assert.deepEqual(stamped.coverage, { total: 4, notCompleted: ['Technical', 'Team', 'Hiring manager'] });
  const scored = computeInterviewScore(stamped, 3);
  assert.equal(scored.coverageFactor, 0.25);
  assert.equal(scored.score, 25);
  assert.equal(summarizeInterviewRun({ ...run, evaluation: stamped }, 3).score, 25, 'mastery uses the scaled score');
  assert.match(formatInterviewFeedbackForCanvas(stamped, 3), /Score: 25\/100/);
  assert.match(formatInterviewFeedbackForCanvas(stamped, 3), /Ended early: 1 of 4 sessions/);
  assert.deepEqual(interviewCompletionGap(run), { total: 4, unfinished: 3 });
});

test('withInterviewCoverage leaves practice runs and fully evaluated finals unstamped', () => {
  const sessions = [{ sessionId: 's0', title: 'Screen', state: 'completed' }, { sessionId: 's1', title: 'Team', state: 'pending' }];
  const evaluation = uniformEvaluation([ev('strong')]);
  assert.equal(withInterviewCoverage(evaluation, { mode: 'practice', sessions }, [sessions[0]]), evaluation);
  assert.equal(withInterviewCoverage({ ...evaluation, coverage: { total: 2, notCompleted: ['Team'] } }, { mode: 'final', sessions }, sessions).coverage, undefined);
  assert.equal(withInterviewCoverage(null, { mode: 'final', sessions }, []), null);
});

test('How to improve: tips for components below Exemplary, weakest first, with their component and level', () => {
  const comp = (name, evidence, tip) => ({ name, evidence, tip });
  const evaluation = {
    competency: { components: [
      comp('Role Knowledge', [ev('strong'), ev('strong'), ev('strong')], 'Exemplary tip.'), // 100 → excluded
      comp('Problem Solving', [ev('strong'), ev('moderate')], 'Talk through trade-offs.'), // 54
      comp('Communication', [ev('strong'), ev('strong')], 'Lead with the answer.'), // 68
      comp('Relevant Experience', [ev('light')], '  '), // blank tip → skipped
    ] },
    disposition: { components: [
      comp('Curiosity', [ev('strong'), ev('strong'), ev('strong')], 'Keep asking.'), // 100 → excluded
      comp('Collaboration', [ev('moderate')], 'Name who you worked with.'), // 20
      comp('Demeanor', [], 'When challenged on the outage, you got defensive; pause and acknowledge the point first.'), // 0
    ] },
    actions: ['Legacy action that should be ignored.'],
  };
  const tips = interviewImprovementTips(evaluation, computeInterviewScore(evaluation, 3));
  assert.deepEqual(tips.map((t) => t.component), ['Demeanor', 'Collaboration', 'Problem Solving', 'Communication']);
  assert.equal(tips[0].level, 'Beginning');
  assert.equal(interviewImprovementTips(evaluation, computeInterviewScore(evaluation, 3), 2).length, 2);
  // Older evaluations without per-component tips fall back to their action list.
  const legacy = { ...uniformEvaluation([ev('strong')]), actions: ['Prepare two STAR stories.', ' '] };
  assert.deepEqual(interviewImprovementTips(legacy, computeInterviewScore(legacy, 3)), [{ component: null, level: null, tip: 'Prepare two STAR stories.' }]);
  assert.deepEqual(interviewImprovementTips(null, null), []);
});

test('the Canvas comment carries exactly one score — the grade — plus summary, tips, levels, and concerns', () => {
  const evaluation = {
    ...uniformEvaluation([ev('strong')]),
    summary: 'You explained your projects clearly.',
    actions: ['Prepare two STAR stories.', ' ', 'Ask one question about the team.'],
    concerns: [{ name: 'Asked to end the interview', severity: 'Major', description: 'Wanted to stop early.' }, { name: 'Odd', severity: 'Severe' }],
  };
  // The grade sent to Canvas wins over a recomputation (which once used the wrong difficulty).
  const comment = formatInterviewFeedbackForCanvas(evaluation, 5, 71);
  assert.equal(comment.match(/\/100/g).length, 1);
  assert.match(comment, /\*\*Score: 71\/100 \(Proficient\)\*\*/);
  assert.match(comment, /You explained your projects clearly\./);
  assert.match(comment, /- Prepare two STAR stories\.\n- Ask one question about the team\./);
  assert.match(comment, /\*\*Competency:\*\* Role Knowledge \(Emerging\), Problem Solving \(Emerging\)/);
  assert.match(comment, /\*\*Disposition:\*\* Curiosity/);
  assert.match(comment, /- Asked to end the interview \(Major\): Wanted to stop early\./);
  assert.match(comment, /- Odd \(Minor\)/, 'unknown severities are normalized');
  // Without a grade it computes the score at the given difficulty.
  assert.match(formatInterviewFeedbackForCanvas(evaluation, 3), /Score: 34\/100/);
  assert.equal(formatInterviewFeedbackForCanvas(null), '');
});

test('concerns never change the score', () => {
  const evaluation = uniformEvaluation([ev('strong')]);
  const withConcern = { ...evaluation, concerns: [{ name: 'Rude', severity: 'Major', description: 'x' }] };
  assert.equal(computeInterviewScore(withConcern, 3).score, computeInterviewScore(evaluation, 3).score);
  assert.deepEqual(readInterviewConcerns({ concerns: [null, { description: 'd' }] }), [{ name: 'Concern', severity: 'Minor', description: 'd' }]);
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
