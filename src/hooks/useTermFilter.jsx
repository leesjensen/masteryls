import React from 'react';
import { resolveCurrentTermId, buildLearnerTermIndex, matchesTerm } from '../utils/termFilter';

// Loads a course's terms + sections + enrollments once and exposes a term filter for overseer
// observation surfaces (interview All-evaluations, interaction response review). The selected
// term defaults to the current term (today within its range, else the last term). Term data is
// loaded independently of each surface's observation data, so changing the term re-filters the
// already-loaded rows client-side with no refetch.
//
// `termForUser(userId)` / `termForEnrollment(id)` return the resolved term id (or undefined), and
// `inTerm(userId)` applies the current selection ('' = All terms). `hasTerms` is false for
// schedule-less/legacy courses, so callers can hide the control and skip filtering entirely.
export default function useTermFilter({ courseOps, courseId, enabled = true }) {
  const [terms, setTerms] = React.useState([]);
  const [index, setIndex] = React.useState(() => ({ byUserId: new Map(), byEnrollmentId: new Map() }));
  const [termId, setTermId] = React.useState('');
  const [loading, setLoading] = React.useState(Boolean(enabled && courseId));

  React.useEffect(() => {
    let alive = true;
    if (!enabled || !courseId) {
      setLoading(false);
      return () => { alive = false; };
    }
    setLoading(true);
    (async () => {
      try {
        const [{ sections, terms: termRows }, enrollments] = await Promise.all([
          courseOps.getCourseSectionsAndSchedules(courseId),
          typeof courseOps.service?.allEnrollments === 'function' ? courseOps.service.allEnrollments(courseId).catch(() => []) : Promise.resolve([]),
        ]);
        if (!alive) return;
        const termList = Array.isArray(termRows) ? termRows : [];
        setTerms(termList);
        setIndex(buildLearnerTermIndex(enrollments, sections));
        // Default to the current term; empty string when the course has no terms (control hidden).
        setTermId(resolveCurrentTermId(termList));
      } catch {
        if (!alive) return;
        setTerms([]);
        setIndex({ byUserId: new Map(), byEnrollmentId: new Map() });
        setTermId('');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, enabled]);

  const inTerm = React.useCallback((userId) => matchesTerm(userId, termId, index.byUserId), [termId, index]);
  const termForUser = React.useCallback((userId) => index.byUserId.get(userId), [index]);
  const termForEnrollment = React.useCallback((id) => index.byEnrollmentId.get(id), [index]);

  return {
    terms,
    termId,
    setTermId,
    loading,
    hasTerms: terms.length > 0,
    inTerm,
    termForUser,
    termForEnrollment,
  };
}
