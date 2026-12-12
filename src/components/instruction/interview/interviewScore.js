// Pure scoring for an interview run. Mirrors draScore.js so the same 0-100 score can be
// computed where progress/mastery is recorded (no React) as is shown in InterviewEvaluation.

import { calculateAttributeScore, calculateDimensionScore, scoreToRatingLevel } from '../dra/draScore.js';
import { summarizeMessagePastes } from '../../../utils/pasteStats.js';
import { applyCoverage, readCoverage } from '../../../utils/assessmentCoverage.js';

/**
 * Computes the overall 0-100 assessment score from an interview evaluation.
 * Sessions are the primary driver; Character (Competency + Disposition) scales how much of
 * the session score counts. When the evaluation carries a `coverage` stamp (a final that ended
 * before every session was done — see withInterviewCoverage), each unfinished session counts as
 * 0 in the session average.
 *
 * @returns {null | { rawScore: number, score: number, level: string, sessions, competency, disposition, characterScore: number, processMultiplier: number }}
 */
export function computeInterviewScore(evaluation, difficulty = 3) {
  if (!evaluation) return null;

  const rawSessions = evaluation.sessions || [];
  const evaluatedAttrs = rawSessions.map((s) => ({
    name: s.title || s.sessionId || 'Session',
    summary: s.summary || '',
    rating: s.rating || 'Beginning',
    evidence: s.evidence || [],
    calculation: calculateAttributeScore(s, 'Beginning', difficulty),
  }));

  const coverage = readCoverage(evaluation);
  const { attributes: sessionAttrs, score: sessionScore } = applyCoverage(evaluatedAttrs, coverage);

  const sessionEvidence = sessionAttrs.reduce(
    (acc, s) => {
      const st = s.calculation.evidenceStats;
      return { count: acc.count + st.count, positiveSupport: acc.positiveSupport + st.positiveSupport, negativeSupport: acc.negativeSupport + st.negativeSupport };
    },
    { count: 0, positiveSupport: 0, negativeSupport: 0 },
  );
  sessionEvidence.netSupport = Math.max(0, sessionEvidence.positiveSupport - sessionEvidence.negativeSupport);

  const sessions = {
    score: sessionScore,
    displayedLevel: scoreToRatingLevel(sessionScore),
    summary: coverage
      ? `${coverage.total - coverage.notCompleted.length} of ${coverage.total} interview sessions completed; unfinished sessions count as 0`
      : `${rawSessions.length} interview session${rawSessions.length !== 1 ? 's' : ''} evaluated`,
    attributes: sessionAttrs,
    evidenceStats: sessionEvidence,
  };

  const competency = calculateDimensionScore(evaluation.competency, difficulty);
  const disposition = calculateDimensionScore(evaluation.disposition, difficulty);
  const characterScore = (competency.score + disposition.score) / 2;
  const processMultiplier = 0.5 + 0.5 * (characterScore / 100);
  const rawScore = sessionScore * processMultiplier;

  return { rawScore, score: Math.round(rawScore), level: scoreToRatingLevel(rawScore), sessions, competency, disposition, characterScore, processMultiplier, coverage };
}

/**
 * Stamps a completing FINAL run's evaluation with the sessions the learner never got to, so
 * computeInterviewScore counts them as 0. `evaluatedSessions` are the sessions sent to the
 * evaluator (sessionsForEvaluation); everything else in the run — pending, skipped after the
 * interviewer ended it, or left before answering — is "not completed". Practice runs and runs
 * with every session evaluated are returned unchanged (no stamp).
 */
export function withInterviewCoverage(evaluation, run, evaluatedSessions) {
  if (!evaluation || run?.mode !== 'final') return evaluation;
  const sessions = Array.isArray(run?.sessions) ? run.sessions : [];
  if (sessions.length === 0) return evaluation;
  const evaluatedIds = new Set((evaluatedSessions || []).map((s) => s?.sessionId));
  const notCompleted = sessions.flatMap((s, i) => (evaluatedIds.has(s?.sessionId) ? [] : [s?.title || `Session ${i + 1}`]));
  const { coverage: _previous, ...rest } = evaluation;
  if (notCompleted.length === 0) return rest;
  return { ...rest, coverage: { total: sessions.length, notCompleted } };
}

/** Before completing a final: how many of its sessions would count, for the confirm dialog. */
export function interviewCompletionGap(run) {
  const sessions = Array.isArray(run?.sessions) ? run.sessions : [];
  const counted = sessionsForEvaluation(sessions, { includeInProgress: true }).length;
  return { total: sessions.length, unfinished: Math.max(0, sessions.length - counted) };
}

/**
 * The learner's unfinished run, if any. Only one interview (practice or final) may be open at a
 * time: no other run can start until this one is completed with "Complete assessment" (there is
 * no Cancel). An unfinished final wins; otherwise the selected practice run if it is open, else
 * the most recent open practice run. Legacy state can hold several open practice runs (from the
 * removed Cancel button); each must be completed before a new run can start.
 */
export function findOpenInterviewRun(state) {
  const finalRun = state?.finalRun || null;
  if (finalRun && !finalRun.completedAt) return finalRun;
  const openPractice = (Array.isArray(state?.practiceRuns) ? state.practiceRuns : []).filter((run) => run && !run.completedAt);
  return openPractice.find((run) => run.runId === state?.selectedPracticeRunId) || openPractice[openPractice.length - 1] || null;
}

/**
 * Picks which stored run to restore when an interview topic loads. A learner's **unfinished
 * run** always wins (see findOpenInterviewRun): it must be completed before anything else can
 * start, and restoring a different run hid it — an unfinished final once got overwritten from
 * behind an old practice run (fixed bug). Otherwise a learner sees their selected practice run,
 * falling back to the final. An overseer who is *observing* arrived from that learner's final
 * evaluation (the "All evaluations" Observe handoff), so they see the final first, falling back
 * to a practice run only if there is no final. Returns null when the state holds no runs. Pure
 * so the selection is unit-tested.
 */
export function selectInterviewRunToRestore(state, { observing = false } = {}) {
  const practiceRuns = Array.isArray(state?.practiceRuns) ? state.practiceRuns : [];
  const selectedPractice = practiceRuns.find((run) => run?.runId === state?.selectedPracticeRunId) || null;
  const finalRun = state?.finalRun || null;
  if (observing) return finalRun || selectedPractice || null;
  return findOpenInterviewRun(state) || selectedPractice || finalRun || null;
}

/**
 * Sessions to send to the evaluator. Normally only completed sessions, but when the learner
 * completes the run mid-session, the in-progress session's conversation is evaluated too as
 * long as the learner answered in it — otherwise an early "Complete assessment" threw that
 * transcript away and scored the run 0 with "no sessions conducted".
 */
export function sessionsForEvaluation(sessions, { includeInProgress = false } = {}) {
  return (Array.isArray(sessions) ? sessions : []).filter(
    (s) => s?.state === 'completed' || (includeInProgress && s?.state === 'inProgress' && (s.messages || []).some((m) => m?.role === 'user')),
  );
}

/**
 * Rolls a single interview run's details into the compact summary stored in
 * enrollment.progress[topicId] and used by the learner MasteryView.
 */
export function summarizeInterviewRun(run, difficulty) {
  const sessions = Array.isArray(run?.sessions) ? run.sessions : [];
  const totalSessions = sessions.length;
  const sessionsCompleted = sessions.filter((s) => s?.state === 'completed').length;
  const scored = run?.evaluation ? computeInterviewScore(run.evaluation, difficulty ?? run?.difficulty) : null;

  return {
    score: scored ? scored.score : null,
    level: scored ? scored.level : null,
    sessionsCompleted,
    totalSessions,
    ...summarizeRunPastes(run),
  };
}

/**
 * Totals how many times the learner pasted content into the interview chat across every
 * session of a run (summing each user message's `pasteCount`). Surfaced only to overseers
 * (the "All evaluations" review and observe-mode transcript highlight); never shown to the
 * learner.
 */
export function countRunPastes(run) {
  return summarizeRunPastes(run).pasteCount;
}

/**
 * Paste totals for a whole run: `{ pasteCount, pastedWords, responseWords }` (pasted words vs. every
 * word the learner sent), via the shared `summarizeMessagePastes`. Overseer-only, like countRunPastes.
 */
export function summarizeRunPastes(run) {
  const sessions = Array.isArray(run?.sessions) ? run.sessions : [];
  return summarizeMessagePastes(sessions.flatMap((session) => (Array.isArray(session?.messages) ? session.messages : [])));
}

/**
 * Builds a compact markdown summary of an interview evaluation, suitable for posting as
 * Canvas submission feedback (see courseOps.addProgress's interview Canvas-sync branch).
 */
export function formatInterviewFeedbackForCanvas(evaluation, difficulty = 3) {
  if (!evaluation) return '';
  const scored = computeInterviewScore(evaluation, difficulty);
  const lines = [];
  if (scored) lines.push(`**Overall: ${scored.score}/100 (${scored.level})**`);
  if (scored?.sessions?.summary) lines.push(`\n**Sessions:** ${scored.sessions.summary}`);
  if (scored?.competency?.summary) lines.push(`\n**Competency:** ${scored.competency.summary}`);
  if (scored?.disposition?.summary) lines.push(`\n**Disposition:** ${scored.disposition.summary}`);

  const concerns = Array.isArray(evaluation.concerns) ? evaluation.concerns : [];
  if (concerns.length > 0) {
    lines.push('\n**Concerns:**');
    concerns.forEach((c) => lines.push(`- ${c.name} (${c.severity}): ${c.description}`));
  }

  return lines.join('\n');
}
