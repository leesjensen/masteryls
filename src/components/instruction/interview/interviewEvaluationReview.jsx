import React from 'react';
import { RefreshCw, ChevronLeft, ChevronRight, Eye, ClipboardPaste } from 'lucide-react';
import InterviewEvaluation from './interviewEvaluation';
import Spinner from '../../Spinner';
import TermFilterSelect from '../../TermFilterSelect';
import useTermFilter from '../../../hooks/useTermFilter';
import { latestFinalInterviewEvaluations, sortEvaluationsByLearner } from '../../../utils/interviewReview';
import { pastedWordsLabel } from '../../../utils/pasteStats';

// Overseer-only navigator (root/editor/mentor) that pages through every learner's completed
// FINAL job-interview evaluation for the current topic. Data comes from the append-only
// `progress` log (interviewUpdate rows already carry the full evaluation), joined to the
// course roster for names — no extra storage reads and no schema change (the dra-state read
// RLS and progress read RLS already admit course overseers). Results can be filtered by term
// (default: the current term), scoping to the learners whose section belongs to that term.
export default function InterviewEvaluationReview({ courseOps, courseId, topicId, difficulty = 3, onObserve = null }) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(null);
  const [evaluations, setEvaluations] = React.useState([]);
  const [learnersById, setLearnersById] = React.useState(new Map());
  const [index, setIndex] = React.useState(0);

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
      const [rows, learners] = await Promise.all([
        fetchAllInterviewRows(),
        typeof courseOps.service?.getEnrolledUsersForCourse === 'function' ? courseOps.service.getEnrolledUsersForCourse(courseId).catch(() => []) : Promise.resolve([]),
      ]);
      const userMap = new Map((learners || []).map((learner) => [learner.id, learner]));
      const sorted = sortEvaluationsByLearner(latestFinalInterviewEvaluations(rows), userMap);
      setLearnersById(userMap);
      setEvaluations(sorted);
      setIndex(0);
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

  // Apply the term filter client-side (no refetch). Reset the cursor whenever the visible set
  // could change (term switch or reload) so navigation never points past the end.
  const visible = React.useMemo(() => evaluations.filter((e) => termFilter.inTerm(e.userId)), [evaluations, termFilter.inTerm]);
  React.useEffect(() => { setIndex(0); }, [termFilter.termId, evaluations]);

  const termControl = <TermFilterSelect terms={termFilter.terms} termId={termFilter.termId} onChange={termFilter.setTermId} />;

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

  if (visible.length === 0) {
    const scoped = Boolean(termFilter.termId) && evaluations.length > 0;
    return (
      <div className="not-prose mt-4 flex flex-wrap items-center justify-between gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-600">
        <span>{scoped ? 'No learner in this term has completed the final interview yet.' : 'No learner has completed the final interview yet.'}</span>
        <div className="flex items-center gap-2">
          {termControl}
          <button type="button" onClick={load} aria-label="Refresh evaluations" title="Refresh evaluations" className="inline-flex items-center justify-center rounded border border-gray-300 bg-white p-1 text-gray-600 hover:bg-gray-100 hover:text-gray-900">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>
    );
  }

  const safeIndex = Math.min(index, visible.length - 1);
  const current = visible[safeIndex];
  const pastedShare = pastedWordsLabel(current?.pastedWords, current?.responseWords);
  const learner = learnersById.get(current.userId);
  const learnerLabel = learner?.name || learner?.email || current.userId;
  const showEmail = learner?.email && learner.email !== learnerLabel;

  return (
    <div className="not-prose mt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-gray-900">{learnerLabel}</div>
          <div className="text-xs text-gray-500">
            {showEmail ? learner.email : 'Final interview'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {current.pasteCount != null && (
            <span
              title={`Pasted content into the interview chat ${current.pasteCount} time${current.pasteCount === 1 ? '' : 's'}${pastedShare ? ` (${pastedShare} sent were pasted)` : ''} (visible to overseers only)`}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold ${current.pasteCount > 0 ? 'border-amber-300 bg-amber-100 text-amber-800' : 'border-gray-200 bg-white text-gray-500'}`}
            >
              <ClipboardPaste size={13} /> {current.pasteCount} paste{current.pasteCount === 1 ? '' : 's'}{pastedShare ? ` · ${pastedShare}` : ''}
            </span>
          )}
          {termControl}
          {typeof onObserve === 'function' && (
            <button
              type="button"
              onClick={() => onObserve({ learnerId: current.userId, learnerName: learner?.name || learner?.email || current.userId, learnerEmail: learner?.email || '' })}
              title="Observe this learner's full interview"
              className="inline-flex items-center gap-1 rounded border border-blue-300 bg-white px-2 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
            >
              <Eye size={14} /> Observe
            </button>
          )}
          <button type="button" onClick={load} aria-label="Refresh evaluations" title="Refresh evaluations" className="inline-flex items-center justify-center rounded border border-gray-300 bg-white p-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-900">
            <RefreshCw size={14} />
          </button>
          <button type="button" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={safeIndex === 0} aria-label="Previous learner" className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50">
            <ChevronLeft size={14} /> Prev
          </button>
          <span className="whitespace-nowrap text-xs tabular-nums text-gray-600">{safeIndex + 1} of {visible.length}</span>
          <button type="button" onClick={() => setIndex((i) => Math.min(visible.length - 1, i + 1))} disabled={safeIndex >= visible.length - 1} aria-label="Next learner" className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50">
            Next <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <InterviewEvaluation evaluation={current.evaluation} difficulty={current.difficulty ?? difficulty} completedAt={current.createdAt} elapsedSeconds={current.elapsedSeconds} />
    </div>
  );
}
