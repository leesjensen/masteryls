// Shared helpers for filtering overseer "observation" surfaces (the interview All-evaluations
// navigator and the per-interaction response review) by course term. A learner belongs to a
// term through their enrollment's section (section.termId); the current term (today within its
// date range) is the default selection. Kept pure/React-free so it is unit-tested directly.

// The id of the term whose [startDate, endDate] range contains `now`, else the last term's id
// (terms are returned oldest-first), else '' (no terms). Matches the current-term heuristic the
// pulse archive already uses, so "current term" means the same thing everywhere.
export function resolveCurrentTermId(terms, now = new Date()) {
  const list = Array.isArray(terms) ? terms : [];
  const current = list.find((term) => term?.startDate && term?.endDate && new Date(term.startDate) <= now && new Date(term.endDate) >= now);
  return current?.id || list.at(-1)?.id || '';
}

// Maps each learner to their term via enrollment.sectionId → section.termId. Returns lookups by
// both learner (userId) and enrollment id; a learner with no section, or a section with no term,
// is simply absent (so a specific-term filter excludes them, while "All terms" keeps them).
export function buildLearnerTermIndex(enrollments, sections) {
  const sectionToTerm = new Map((Array.isArray(sections) ? sections : []).map((section) => [String(section.id), section?.termId || '']));
  const byUserId = new Map();
  const byEnrollmentId = new Map();
  for (const enrollment of Array.isArray(enrollments) ? enrollments : []) {
    if (!enrollment?.sectionId) continue;
    const termId = sectionToTerm.get(String(enrollment.sectionId)) || '';
    if (!termId) continue;
    if (enrollment.learnerId) byUserId.set(enrollment.learnerId, termId);
    if (enrollment.id) byEnrollmentId.set(enrollment.id, termId);
  }
  return { byUserId, byEnrollmentId };
}

// True when an item should be shown for the selected term. An empty/falsy `termId` means
// "All terms" (no filtering). Otherwise the item's resolved term (via `termForKey`) must match.
export function matchesTerm(key, termId, termForKey) {
  if (!termId) return true;
  return termForKey?.get?.(key) === termId;
}
