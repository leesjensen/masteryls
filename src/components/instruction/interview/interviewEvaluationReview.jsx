import React from 'react';
import { RefreshCw } from 'lucide-react';
import InterviewEvaluation from './interviewEvaluation';
import Spinner from '../../Spinner';
import LearnerReviewToolbar from '../../shared/LearnerReviewToolbar';
import useLearnerReviewFilter from '../../../hooks/useLearnerReviewFilter';
import { learnerLabel } from '../../../utils/learnerFilter';
import { observeHref } from '../../../utils/observeLink';
import useTermFilter from '../../../hooks/useTermFilter';
import { interviewEvaluationsByLearner, sortEvaluationsByLearner } from '../../../utils/interviewReview';
import PasteChip from './pasteChip';

// Staff-only navigator (root/editor/mentor) that pages through every learner's completed
// job-interview evaluations for the current topic: every learner with a final or a practice run
// is listed, starting on their final (else their latest practice), and a Run dropdown switches
// between their runs. Data comes from the append-only
// `progress` log (interviewUpdate rows already carry the full evaluation), joined to the
// course roster for names — no extra storage reads and no schema change (the dra-state read
// RLS and progress read RLS already admit course staff). Results can be filtered by term
// (default: the current term) and by learner, with the shared LearnerReviewToolbar.
export default function InterviewEvaluationReview({ courseOps, courseId, topicId, difficulty = 3, onObserve = null }) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(null);
  const [evaluations, setEvaluations] = React.useState([]);
  // Which of the shown learner's runs is displayed (runKey); '' = their final, else their latest practice.
  const [runKey, setRunKey] = React.useState('');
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
      const sorted = sortEvaluationsByLearner(interviewEvaluationsByLearner(rows), userMap);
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
  const currentUserId = filter.current?.userId || null;
  // Every new learner starts on their final (or latest practice when they have no final).
  React.useEffect(() => {
    setRunKey('');
  }, [currentUserId]);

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
  const runs = current ? [...(current.final ? [current.final] : []), ...current.practices] : [];
  const shown = runs.find((run) => runKey === runOptionKey(run)) || runs[0] || null;
  const learner = current ? learnersById.get(current.userId) : null;
  const learnerName = current ? learnerLabel(current.userId, learnersById) : '';
  const showEmail = learner?.email && learner.email !== learnerName;
  const toolbar = <LearnerReviewToolbar termFilter={termFilter} learnerQuery={filter.query} onLearnerQueryChange={filter.setQuery} onObserve={current && typeof onObserve === 'function' ? () => onObserve({ learnerId: current.userId, learnerName, learnerEmail: learner?.email || '' }) : null} observeHref={current ? observeHref({ courseId, topicId, learnerId: current.userId }) : null} index={filter.index} count={filter.filtered.length} onPrev={filter.prev} onNext={filter.next} />;

  const emptyMessage = filter.isFiltering && filter.termRows.length > 0 ? 'No matching learners.' : Boolean(termFilter.termId) && evaluations.length > 0 ? 'No learner in this term has completed an interview yet.' : 'No learner has completed an interview yet.';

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
              {showEmail && <div className="text-xs text-gray-500">{learner.email}</div>}
            </div>
            <PasteChip pasteCount={shown.pasteCount} pastedWords={shown.pastedWords} responseWords={shown.responseWords} />
            <label className="inline-flex items-center gap-1.5 text-xs text-gray-600 sm:ml-auto">
              <span className="font-medium">Run</span>
              <select aria-label="Interview run" value={runOptionKey(shown)} onChange={(event) => setRunKey(event.target.value)} className="w-56 rounded border border-gray-300 bg-white px-1.5 py-1 text-xs text-gray-800 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400">
                {runs.map((run) => (
                  <option key={runOptionKey(run)} value={runOptionKey(run)}>
                    {runOptionLabel(run)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <InterviewEvaluation evaluation={shown.evaluation} difficulty={shown.difficulty ?? difficulty} completedAt={shown.createdAt} elapsedSeconds={shown.elapsedSeconds} />
        </>
      ) : (
        <div className="rounded border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-600">{emptyMessage}</div>
      )}
    </div>
  );
}

// "Practice · Dec 10, 3:42 PM · 82": the time separates runs completed the same day.
function runOptionKey(run) {
  return run.mode === 'final' ? 'final' : `practice:${run.createdAt}`;
}

function runOptionLabel(run) {
  const kind = run.mode === 'final' ? 'Final' : 'Practice';
  const date = new Date(run.createdAt);
  const when = Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return [kind, when, Number.isFinite(run.masteryScore) ? run.masteryScore : null].filter((part) => part !== '' && part !== null).join(' · ');
}
