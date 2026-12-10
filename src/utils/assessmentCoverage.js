// Completion coverage for FINAL chat-based assessments (interview + DRA). A final that the learner
// ends early (or that the interviewer terminates) used to be scored only on the parts that were
// done — the interview averaged just the evaluated sessions — so finishing one strong session and
// exiting scored like a full interview (a real bug). When a final completes, the work the learner
// never did is stamped onto the evaluation as `coverage = { total, notCompleted: [names] }`, and
// the scorers count each unfinished part as 0 in the primary dimension's average (Sessions for the
// interview, Process for DRA). Stamping onto the evaluation (rather than recomputing from the run)
// keeps every consumer — learner view, overseer review, Canvas feedback, mastery — on one number,
// and leaves finals completed before this change scored as they were.

/** A zero-score attribute for a part of the assessment the learner never completed. */
export function notCompletedAttribute(name) {
  return {
    name,
    summary: 'Not completed — counts as 0.',
    rating: 'Beginning',
    evidence: [],
    notCompleted: true,
    calculation: {
      baseScore: 0,
      supportedScore: 0,
      displayedLevel: 'Beginning',
      evidenceStats: { items: [], count: 0, positiveSupport: 0, negativeSupport: 0, netSupport: 0, adjustedSupport: 0, supportFactor: 0 },
    },
  };
}

/** The evaluation's coverage stamp, normalized; null when there is none (practice, legacy finals). */
export function readCoverage(evaluation) {
  const coverage = evaluation?.coverage;
  const total = Math.round(Number(coverage?.total));
  if (!coverage || !Number.isFinite(total) || total <= 0) return null;
  const notCompleted = Array.isArray(coverage.notCompleted) ? coverage.notCompleted.map((name) => String(name || '')).filter(Boolean) : [];
  return { total, notCompleted };
}

/**
 * Scores the primary dimension's attributes against the whole assessment instead of only the
 * parts that were evaluated. Attributes whose name is in `coverage.notCompleted` (compared via
 * `normalizeName`) are replaced by zero-score placeholders; parts missing from the evaluation
 * entirely are added as placeholders, so the average is always over `coverage.total` parts.
 *
 * @returns {{ attributes: object[], score: number, completedCount: number }}
 */
export function applyCoverage(attributes, coverage, { normalizeName = (name) => name } = {}) {
  const list = Array.isArray(attributes) ? attributes : [];
  if (!coverage) {
    const score = list.length > 0 ? list.reduce((sum, a) => sum + a.calculation.supportedScore, 0) / list.length : 0;
    return { attributes: list, score, completedCount: list.length };
  }
  const missing = new Set(coverage.notCompleted.map(normalizeName));
  const seen = new Set();
  const scored = list.map((attribute) => {
    const key = normalizeName(attribute.name);
    seen.add(key);
    return missing.has(key) ? notCompletedAttribute(attribute.name) : attribute;
  });
  const placeholders = coverage.notCompleted.filter((name) => !seen.has(normalizeName(name))).map(notCompletedAttribute);
  const all = [...scored, ...placeholders];
  // Never average over fewer parts than the assessment had, nor drop an attribute the evaluator returned.
  const denominator = Math.max(all.length, coverage.total);
  const score = denominator > 0 ? all.reduce((sum, a) => sum + a.calculation.supportedScore, 0) / denominator : 0;
  const completedCount = all.filter((a) => !a.notCompleted).length;
  return { attributes: all, score, completedCount };
}

/** "1 of 4 sessions" style label for the parts the learner completed. */
export function coverageLabel(coverage, noun) {
  if (!coverage) return '';
  const done = Math.max(0, coverage.total - coverage.notCompleted.length);
  return `${done} of ${coverage.total} ${noun}${coverage.total === 1 ? '' : 's'}`;
}
