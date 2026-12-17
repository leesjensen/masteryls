import React from 'react';
import { RefreshCw } from 'lucide-react';
import InterviewEvaluation from './interviewEvaluation';
import Spinner from '../../Spinner';
import LearnerReviewToolbar from '../../shared/LearnerReviewToolbar';
import useLearnerReviewFilter from '../../../hooks/useLearnerReviewFilter';
import { learnerLabel } from '../../../utils/learnerFilter';
import useTermFilter from '../../../hooks/useTermFilter';
import { latestFinalInterviewEvaluations, sortEvaluationsByLearner } from '../../../utils/interviewReview';
import PasteChip from './pasteChip';

// Staff-only navigator (root/editor/mentor) that pages through every learner's completed
// FINAL job-interview evaluation for the current topic. Data comes from the append-only
// `progress` log (interviewUpdate rows already carry the full evaluation), joined to the
// course roster for names — no extra storage reads and no schema change (the dra-state read
// RLS and progress read RLS already admit course staff). Results can be filtered by term
// (default: the current term) and by learner, with the shared LearnerReviewToolbar.
export default function InterviewEvaluationReview({ courseOps, courseId, topicId, difficulty = 3, onObserve = null }) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(null);
  const [evaluations, setEvaluations] = React.useState([]);
  const [learnersById, setLearnersById] = React.useState(new Map());

  const termFilter = useTermFilter({ courseOps, courseId });

  // Page through every interviewUpdate row so a large roster isn't truncated.
  async function fetchAllInterviewRows() {
    const rows = [];
    for (let page = 1; page <= 50; page += 1) {
      const result = await courseOps.getProgress({ courseId, topicId, types: ['interviewUpdate'], page, limit: 1000 });
      const data = Array.isArray(result?.data) ? result.data : [];
      rows.push(...data);
      if (!result?.hasMore || data.length === 0) break;
    }
    return rows;
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [rows, learners] = await Promise.all([fetchAllInterviewRows(), typeof courseOps.service?.getEnrolledUsersForCourse === 'function' ? courseOps.service.getEnrolledUsersForCourse(courseId).catch(() => []) : Promise.resolve([])]);
      const userMap = new Map((learners || []).map((learner) => [learner.id, learner]));
      const sorted = sortEvaluationsByLearner(latestFinalInterviewEvaluations(rows), userMap);
      setLearnersById(userMap);
      setEvaluations(sorted);
    } catch (loadError) {
      setError(loadError?.message || 'Unable to load interview evaluations.');
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, topicId]);

  // Term (default current) then Learner filters, applied client-side over the loaded rows.
  const filter = useLearnerReviewFilter({ rows: evaluations, learnersById, termFilter });

  if (loading) {
    return (
      <div className="not-prose mt-4 flex items-center gap-2 text-sm text-gray-600">
        <Spinner /> Loading interview evaluations…
      </div>
    );
  }

  if (error) {
    return (
      <div className="not-prose mt-4 flex items-center justify-between gap-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
        <span>{error}</span>
        <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2 py-1 text-xs text-red-700 hover:bg-red-100">
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  const current = filter.current;
  const learner = current ? learnersById.get(current.userId) : null;
  const learnerName = current ? learnerLabel(current.userId, learnersById) : '';
  const showEmail = learner?.email && learner.email !== learnerName;
  const toolbar = <LearnerReviewToolbar termFilter={termFilter} learnerQuery={filter.query} onLearnerQueryChange={filter.setQuery} onObserve={current && typeof onObserve === 'function' ? () => onObserve({ learnerId: current.userId, learnerName, learnerEmail: learner?.email || '' }) : null} index={filter.index} count={filter.filtered.length} onPrev={filter.prev} onNext={filter.next} />;

  const emptyMessage = filter.isFiltering && filter.termRows.length > 0 ? 'No matching learners.' : Boolean(termFilter.termId) && evaluations.length > 0 ? 'No learner in this term has completed the final interview yet.' : 'No learner has completed the final interview yet.';

  // The filter bar stays in one place above the learner, whatever the filter matches.
  return (
    <div className="not-prose mt-4">
      <div className="mb-3 flex justify-end">{toolbar}</div>
      {current ? (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
            <div className="min-w-0">
              <div data-testid="review-learner-name" className="truncate text-sm font-semibold text-gray-900">
                {learnerName}
              </div>
              <div className="text-xs text-gray-500">{showEmail ? learner.email : 'Final interview'}</div>
            </div>
            <PasteChip pasteCount={current.pasteCount} pastedWords={current.pastedWords} responseWords={current.responseWords} />
          </div>
          <InterviewEvaluation evaluation={current.evaluation} difficulty={current.difficulty ?? difficulty} completedAt={current.createdAt} elapsedSeconds={current.elapsedSeconds} />
        </>
      ) : (
        <div className="rounded border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-600">{emptyMessage}</div>
      )}
    </div>
  );
}
