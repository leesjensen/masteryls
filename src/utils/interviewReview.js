// Pure helpers for the staff "All evaluations" review of a job-interview topic.
//
// Final interview completions are recorded as `interviewUpdate` progress rows whose
// `details` carry the full `evaluation` object (the same one rendered on a learner's own
// Evaluation tab). A staff member reviewing a topic reads every such row for the topic, so
// these helpers distill that append-only log down to one latest final evaluation per
// learner for navigation. Kept pure/React-free so it is unit-tested directly.

function rowTime(row) {
  const time = new Date(row?.createdAt || 0).getTime();
  return Number.isNaN(time) ? 0 : time;
}

// True when a progress row is a completed FINAL interview that carries an evaluation.
// Practice runs (`mode: 'practice'`), in-progress rows, and legacy rows without an
// evaluation are excluded — practice evaluations are listed separately
// (practiceInterviewEvaluations); interviewEvaluationsByLearner combines both.
export function isCompletedFinalInterviewRow(row) {
  const details = row?.details;
  if (!details || !row?.userId) return false;
  if (details.mode !== 'final') return false;
  const state = details.interviewState || details.state;
  if (state !== 'completed') return false;
  return Boolean(details.evaluation);
}

// Reduces interviewUpdate progress rows to one entry per learner (their latest completed
// final evaluation), newest completion kept when a learner somehow has more than one.
// Returns plain data (no roster join); the caller attaches learner names and sorts.
// True for a non-completed FINAL interview row (the start-of-run row and the per-session
// in-progress updates). The earliest one before a completion marks when that final began.
function isInProgressFinalInterviewRow(row) {
  const details = row?.details;
  if (!details || !row?.userId || details.mode !== 'final') return false;
  return (details.interviewState || details.state) !== 'completed';
}

// When the learner started the final run that ended in `completedRow`: the row's own
// `startedAt` (recorded on completions going forward), else — for legacy rows — the
// earliest in-progress final row for that learner after any earlier completed final.
// Returns epoch ms or null when it cannot be determined.
function finalRunStartTime(completedRow, userRows) {
  const recorded = new Date(completedRow?.details?.startedAt ?? NaN).getTime();
  if (Number.isFinite(recorded) && recorded > 0) return recorded;
  const completedAt = rowTime(completedRow);
  let floor = 0;
  for (const row of userRows) {
    const t = rowTime(row);
    if (row !== completedRow && isCompletedFinalInterviewRow(row) && t < completedAt && t > floor) floor = t;
  }
  let start = null;
  for (const row of userRows) {
    if (!isInProgressFinalInterviewRow(row)) continue;
    const t = rowTime(row);
    if (t > floor && t <= completedAt && (start === null || t < start)) start = t;
  }
  return start;
}

// Total wall-clock seconds from the start of the final run to its completion, or null.
export function finalRunElapsedSeconds(completedRow, userRows) {
  const start = finalRunStartTime(completedRow, userRows || []);
  const end = rowTime(completedRow);
  if (start === null || !end || end < start) return null;
  return Math.round((end - start) / 1000);
}

export function latestFinalInterviewEvaluations(progressRows) {
  const latestByUser = new Map();
  const rowsByUser = new Map();
  for (const row of progressRows || []) {
    if (row?.userId) {
      if (!rowsByUser.has(row.userId)) rowsByUser.set(row.userId, []);
      rowsByUser.get(row.userId).push(row);
    }
    if (!isCompletedFinalInterviewRow(row)) continue;
    const current = latestByUser.get(row.userId);
    if (!current || rowTime(row) > rowTime(current.row)) {
      latestByUser.set(row.userId, { row });
    }
  }

  return [...latestByUser.values()].map(({ row }) => toEvaluationEntry(row, finalRunElapsedSeconds(row, rowsByUser.get(row.userId))));
}

// One reviewable evaluation from a completed interviewUpdate row (final or practice).
function toEvaluationEntry(row, elapsedSeconds) {
  const details = row.details || {};
  const difficulty = Number(details.difficulty);
  const masteryScore = Number(details.masteryScore);
  const pasteCount = Number(details.pasteCount);
  const pastedWords = Number(details.pastedWords);
  const responseWords = Number(details.responseWords);
  return {
    userId: row.userId,
    mode: details.mode === 'practice' ? 'practice' : 'final',
    createdAt: row.createdAt,
    evaluation: details.evaluation,
    difficulty: Number.isFinite(difficulty) ? difficulty : null,
    masteryScore: Number.isFinite(masteryScore) ? masteryScore : null,
    // Staff-only: how many times the learner pasted into the chat during the run.
    // Legacy rows predate the field → null (unknown), rendered distinctly from a real 0.
    pasteCount: Number.isFinite(pasteCount) ? pasteCount : null,
    // Words pasted vs. every word the learner sent in the run (rows before word tracking → null).
    pastedWords: Number.isFinite(pastedWords) ? pastedWords : null,
    responseWords: Number.isFinite(responseWords) ? responseWords : null,
    // Wall-clock time from starting the run to completing it (includes breaks).
    elapsedSeconds,
  };
}

// True for a completed PRACTICE interview row that carries an evaluation.
export function isCompletedPracticeInterviewRow(row) {
  const details = row?.details;
  if (!details || !row?.userId || details.mode !== 'practice') return false;
  if ((details.interviewState || details.state) !== 'completed') return false;
  return Boolean(details.evaluation);
}

// Every completed practice evaluation for one learner, newest first. A practice run that was
// resumed and completed again writes another row with the same `startedAt`; only its latest
// completion is kept. Total time comes from the recorded `startedAt` (null for older rows).
export function practiceInterviewEvaluations(progressRows, userId) {
  const byRun = new Map();
  for (const row of progressRows || []) {
    if (row?.userId !== userId || !isCompletedPracticeInterviewRow(row)) continue;
    const key = row.details.startedAt ?? row.id ?? row.createdAt;
    const current = byRun.get(key);
    if (!current || rowTime(row) > rowTime(current)) byRun.set(key, row);
  }
  return [...byRun.values()]
    .sort((a, b) => rowTime(b) - rowTime(a))
    .map((row) => {
      const start = new Date(row.details.startedAt ?? NaN).getTime();
      const end = rowTime(row);
      const elapsedSeconds = Number.isFinite(start) && start > 0 && end >= start ? Math.round((end - start) / 1000) : null;
      return toEvaluationEntry(row, elapsedSeconds);
    });
}

// Every learner with at least one completed evaluation (final or practice), for the staff
// review: `{ userId, final, practices }` where `final` is their latest final (or null — the
// topic may have no final, or the learner never took it) and `practices` is newest first.
export function interviewEvaluationsByLearner(progressRows) {
  const finals = new Map(latestFinalInterviewEvaluations(progressRows).map((entry) => [entry.userId, entry]));
  const userIds = new Set(finals.keys());
  for (const row of progressRows || []) {
    if (isCompletedPracticeInterviewRow(row)) userIds.add(row.userId);
  }
  return [...userIds].map((userId) => ({ userId, final: finals.get(userId) || null, practices: practiceInterviewEvaluations(progressRows, userId) }));
}

// Attaches a learner label (name → email → id) and sorts the evaluations alphabetically by
// that label, so the staff member pages through learners in a stable, readable order.
export function sortEvaluationsByLearner(evaluations, learnersById) {
  const label = (userId) => {
    const learner = learnersById?.get?.(userId);
    return learner?.name || learner?.email || userId || '';
  };
  return [...(evaluations || [])].sort((a, b) => String(label(a.userId)).localeCompare(String(label(b.userId))));
}
