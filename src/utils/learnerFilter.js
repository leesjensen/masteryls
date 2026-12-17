// Pure helpers for the learner filter on staff review surfaces (interaction learner responses and
// interview All evaluations). Rows are anything carrying a `userId`; `learnersById` is the course
// roster keyed by user id ({ name, email }).

export function learnerLabel(userId, learnersById) {
  const learner = learnersById?.get?.(userId);
  return learner?.name || learner?.email || userId || 'Unknown learner';
}

// True when the learner's name or email contains the query (case-insensitive). An empty query
// matches everyone.
export function learnerMatchesQuery(userId, query, learnersById) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const learner = learnersById?.get?.(userId);
  return [learner?.name, learner?.email].some((value) => String(value || '').toLowerCase().includes(q));
}

export function filterRowsByLearnerQuery(rows, query, learnersById) {
  return (rows || []).filter((row) => learnerMatchesQuery(row?.userId, query, learnersById));
}
