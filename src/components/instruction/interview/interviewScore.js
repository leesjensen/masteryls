// Pure scoring for an interview run, so the same 0-100 score is computed where progress/mastery
// is recorded (no React) as is shown in InterviewEvaluation and sent to Canvas.
//
// Model: two categories — Competency and Disposition — each made of fixed components. A
// component's score comes only from its evidence: every item adds or removes the points on its
// chip (getEvidenceValue: +10/+20/+34, -10/-20/-30), and reaching Exemplary takes
// INTERVIEW_EVIDENCE_REQUIRED[difficulty] net points. Total = 60% Competency + 40% Disposition,
// scaled by completed/total sessions when a final ended early (the `coverage` stamp).

import { getEvidenceValue, scoreToRatingLevel } from '../dra/draScore.js';
import { summarizeMessagePastes } from '../../../utils/pasteStats.js';
import { readCoverage } from '../../../utils/assessmentCoverage.js';

export const INTERVIEW_COMPONENTS = {
  competency: [
    { name: 'Role Knowledge', description: 'Knows the domain and technical material the job needs.' },
    { name: 'Problem Solving', description: 'Reasons through problems out loud and handles ambiguity.' },
    { name: 'Communication', description: 'Gives clear, structured, concise answers (for example, STAR stories).' },
    { name: 'Relevant Experience', description: 'Backs claims with concrete examples of past work and results.' },
  ],
  disposition: [
    { name: 'Curiosity', description: 'Asks thoughtful questions and shows a desire to learn.' },
    { name: 'Collaboration', description: 'Shows how they work with others, credits the team, and handles conflict.' },
    { name: 'Demeanor', description: 'Stays professional, composed, respectful, and positive under pressure.' },
  ],
};

// Net evidence points a component needs to reach 100 (Exemplary), by difficulty.
export const INTERVIEW_EVIDENCE_REQUIRED = { 1: 60, 2: 80, 3: 100, 4: 120, 5: 140 };
export const INTERVIEW_CATEGORY_WEIGHTS = { competency: 0.6, disposition: 0.4 };

export function interviewEvidenceRequired(difficulty) {
  const d = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));
  return INTERVIEW_EVIDENCE_REQUIRED[d];
}

function normalizeEvidence(item) {
  if (typeof item === 'string') return item.trim() ? { detail: item.trim(), polarity: 'positive', impact: 'moderate' } : null;
  const detail = typeof item?.detail === 'string' ? item.detail.trim() : typeof item?.text === 'string' ? item.text.trim() : '';
  if (!detail) return null;
  return {
    detail,
    polarity: item.polarity === 'negative' ? 'negative' : 'positive',
    impact: ['light', 'moderate', 'strong'].includes(item.impact) ? item.impact : 'moderate',
  };
}

const nameKey = (name) => String(name || '').trim().toLowerCase();

/** Scores one component from its evidence alone. */
export function scoreInterviewComponent(component, required) {
  const items = (Array.isArray(component?.evidence) ? component.evidence : []).map(normalizeEvidence).filter(Boolean);
  const positive = items.filter((i) => i.polarity === 'positive').reduce((sum, i) => sum + getEvidenceValue(i), 0);
  const negative = items.filter((i) => i.polarity === 'negative').reduce((sum, i) => sum + Math.abs(getEvidenceValue(i)), 0);
  const net = positive - negative;
  const score = Math.max(0, Math.min(1, net / required)) * 100;
  const tip = typeof component?.tip === 'string' ? component.tip.trim() : '';
  return { name: component?.name || '', summary: component?.summary || '', tip, items, positive, negative, net, score, level: scoreToRatingLevel(score) };
}

// The category's components in the fixed order; a component the evaluator left out counts as no
// evidence. Extra components the evaluator returned (or older evaluations' attributes) are kept.
function scoreCategory(category, key, required) {
  const source = Array.isArray(category?.components) ? category.components : Array.isArray(category?.attributes) ? category.attributes : [];
  const byName = new Map(source.map((c) => [nameKey(c?.name), c]));
  const fixed = INTERVIEW_COMPONENTS[key].map((def) => scoreInterviewComponent({ ...(byName.get(nameKey(def.name)) || {}), name: def.name }, required));
  const fixedNames = new Set(INTERVIEW_COMPONENTS[key].map((def) => nameKey(def.name)));
  const extra = source.filter((c) => c?.name && !fixedNames.has(nameKey(c.name))).map((c) => scoreInterviewComponent(c, required));
  const components = [...fixed, ...extra];
  const score = components.reduce((sum, c) => sum + c.score, 0) / components.length;
  return { summary: category?.summary || '', score, level: scoreToRatingLevel(score), components };
}

/**
 * The "How to improve" list: each component's interview-grounded tip, for the components that are
 * not yet Exemplary, weakest first (so the tips aim at the scores that can still rise). The evaluator
 * writes a tip for every component without knowing the computed levels; choosing here keeps the
 * targeting deterministic. Evaluations written before per-component tips fall back to their
 * `actions` list (no component). Returns [{ component, level, tip }].
 */
export function interviewImprovementTips(evaluation, scored, max = 4) {
  if (!evaluation || !scored) return [];
  const components = [...scored.competency.components, ...scored.disposition.components];
  if (components.some((c) => c.tip)) {
    return components
      .filter((c) => c.tip && c.level !== 'Exemplary')
      .sort((a, b) => a.score - b.score)
      .slice(0, max)
      .map((c) => ({ component: c.name, level: c.level, tip: c.tip }));
  }
  return (Array.isArray(evaluation.actions) ? evaluation.actions : [])
    .map((a) => String(a || '').trim())
    .filter(Boolean)
    .map((tip) => ({ component: null, level: null, tip }));
}

/** Normalized concerns: [{ name, severity: Minor|Moderate|Major, description }]. Never scored. */
export function readInterviewConcerns(evaluation) {
  return (Array.isArray(evaluation?.concerns) ? evaluation.concerns : [])
    .filter((c) => c && (c.name || c.description))
    .map((c) => ({ name: String(c.name || 'Concern'), severity: ['Minor', 'Moderate', 'Major'].includes(c.severity) ? c.severity : 'Minor', description: String(c.description || '') }));
}

/**
 * Computes the overall 0-100 interview score.
 *
 * @returns {null | { score, rawScore, level, competency, disposition, coverage, coverageFactor, required }}
 */
export function computeInterviewScore(evaluation, difficulty = 3) {
  if (!evaluation) return null;
  const required = interviewEvidenceRequired(difficulty);
  const competency = scoreCategory(evaluation.competency, 'competency', required);
  const disposition = scoreCategory(evaluation.disposition, 'disposition', required);
  const coverage = readCoverage(evaluation);
  const coverageFactor = coverage ? Math.max(0, coverage.total - coverage.notCompleted.length) / coverage.total : 1;
  const rawScore = (INTERVIEW_CATEGORY_WEIGHTS.competency * competency.score + INTERVIEW_CATEGORY_WEIGHTS.disposition * disposition.score) * coverageFactor;
  return { rawScore, score: Math.round(rawScore), level: scoreToRatingLevel(rawScore), competency, disposition, coverage, coverageFactor, required };
}

/**
 * Stamps a completing FINAL run's evaluation with the sessions the learner never got to, so
 * computeInterviewScore scales the total by completed/total sessions. `evaluatedSessions` are the sessions sent to the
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
 * falling back to the final. A staff member who is *observing* arrived from that learner's final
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
 * session of a run (summing each user message's `pasteCount`). Surfaced only to staff
 * (the "All evaluations" review and observe-mode transcript highlight); never shown to the
 * learner.
 */
export function countRunPastes(run) {
  return summarizeRunPastes(run).pasteCount;
}

/**
 * Paste totals for a whole run: `{ pasteCount, pastedWords, responseWords }` (pasted words vs. every
 * word the learner sent), via the shared `summarizeMessagePastes`. Staff-only, like countRunPastes.
 */
export function summarizeRunPastes(run) {
  const sessions = Array.isArray(run?.sessions) ? run.sessions : [];
  return summarizeMessagePastes(sessions.flatMap((session) => (Array.isArray(session?.messages) ? session.messages : [])));
}

/**
 * Builds the markdown Canvas submission comment. It carries exactly one score: pass the
 * `score` that was submitted as the grade (details.masteryScore) so the two always match; without
 * it the score is computed at `difficulty`. Components show levels only, never numbers.
 */
export function formatInterviewFeedbackForCanvas(evaluation, difficulty = 3, score = null) {
  if (!evaluation) return '';
  const scored = computeInterviewScore(evaluation, difficulty);
  const total = Number.isFinite(Number(score)) && score !== null ? Math.round(Number(score)) : scored.score;
  const lines = [`**Score: ${total}/100 (${scoreToRatingLevel(total)})**`];
  if (scored.coverage) {
    const done = scored.coverage.total - scored.coverage.notCompleted.length;
    lines.push(`\nEnded early: ${done} of ${scored.coverage.total} sessions completed, so the score was scaled to ${done}/${scored.coverage.total}.`);
  }
  if (evaluation.summary) lines.push(`\n${String(evaluation.summary).trim()}`);

  const tips = interviewImprovementTips(evaluation, scored);
  if (tips.length > 0) {
    lines.push('\n**How to improve:**');
    tips.forEach((t) => lines.push(`- ${t.component ? `**${t.component}** (${t.level}): ` : ''}${t.tip}`));
  }

  lines.push(`\n**Competency:** ${scored.competency.components.map((c) => `${c.name} (${c.level})`).join(', ')}`);
  lines.push(`\n**Disposition:** ${scored.disposition.components.map((c) => `${c.name} (${c.level})`).join(', ')}`);

  const concerns = readInterviewConcerns(evaluation);
  if (concerns.length > 0) {
    lines.push('\n**Concerns:**');
    concerns.forEach((c) => lines.push(`- ${c.name} (${c.severity}): ${c.description}`));
  }

  return lines.join('\n');
}
