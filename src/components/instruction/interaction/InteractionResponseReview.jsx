import React from 'react';
import { unescapeDoubleEscapedText } from '../../../utils/escapedMarkdown';
import PasteChip from '../interview/pasteChip';
import { formatDurationShort } from '../../../utils/metricsRange';
import { ChevronLeft, ChevronRight, LogOut, Timer } from 'lucide-react';
import { hasScrollingFeedback, isGithubInteractionType, SCROLLING_FEEDBACK_CLASSES } from '../../../utils/interactionMeta';
import { learnerAttemptRows } from '../../../utils/githubQuestions';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkEmoji from 'remark-emoji';
import remarkGithubBlockquoteAlert from 'remark-github-blockquote-alert';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { formatFileSize } from '../../../utils/utils';
import useTermFilter from '../../../hooks/useTermFilter';
import useLearnerReviewFilter from '../../../hooks/useLearnerReviewFilter';
import LearnerReviewToolbar from '../../shared/LearnerReviewToolbar';
import { learnerLabel as labelForLearner, filterRowsByLearnerQuery } from '../../../utils/learnerFilter';
import { observeHref } from '../../../utils/observeLink';

function parseChoiceLabels(body = '') {
  return body
    .split('\n')
    .filter((line) => /^\s*-\s*\[[ xX]\]/.test(line))
    .map((line) => line.replace(/^\s*-\s*\[[ xX]\]\s*/, '').trim());
}

function responseDate(response) {
  const date = new Date(response.createdAt || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function getLatestResponses(progressRows) {
  const latestByUser = new Map();
  for (const row of progressRows || []) {
    if (!row?.userId) continue;
    const current = latestByUser.get(row.userId);
    if (!current || responseDate(row) > responseDate(current)) {
      latestByUser.set(row.userId, row);
    }
  }
  return [...latestByUser.values()];
}

function isChoiceSummaryType(type) {
  const normalized = String(type || '').toLowerCase();
  return normalized === 'multiple-choice' || normalized === 'multiple-select';
}

function isAttemptCorrect(attempt) {
  return Number(attempt?.details?.percentCorrect) === 100;
}

// Summarizes a choice interaction from the FULL attempt history: the choice distribution is taken
// from each learner's first attempt (revealing real misconceptions), alongside first-try and
// eventual accuracy and average attempts.
function buildChoiceSummary({ attempts, interactionType, body }) {
  const choiceLabels = parseChoiceLabels(body);
  const counts = choiceLabels.map((label, index) => ({ index, label: label || `Option ${index + 1}`, count: 0 }));
  const correct = new Set();

  // Group attempts per learner (ascending by time) so we can read first/last and count tries.
  const attemptsByUser = new Map();
  attempts.forEach((attempt) => {
    if (!attempt?.userId) return;
    (Array.isArray(attempt?.details?.correct) ? attempt.details.correct : []).forEach((index) => correct.add(index));
    const list = attemptsByUser.get(attempt.userId) || [];
    list.push(attempt);
    attemptsByUser.set(attempt.userId, list);
  });

  let firstTryCorrect = 0;
  let eventuallyCorrect = 0;

  attemptsByUser.forEach((list) => {
    list.sort((a, b) => responseDate(a) - responseDate(b));
    const firstAttempt = list[0];

    const selected = Array.isArray(firstAttempt?.details?.selected) ? firstAttempt.details.selected : [];
    selected.forEach((index) => {
      if (!Number.isInteger(index) || index < 0) return;
      while (counts.length <= index) {
        counts.push({ index: counts.length, label: `Option ${counts.length + 1}`, count: 0 });
      }
      counts[index].count += 1;
    });

    if (isAttemptCorrect(firstAttempt)) firstTryCorrect += 1;
    if (list.some(isAttemptCorrect)) eventuallyCorrect += 1;
  });

  const totalLearners = attemptsByUser.size;

  return {
    type: String(interactionType || attempts[0]?.details?.type || '').toLowerCase(),
    totalLearners,
    totalAttempts: attempts.length,
    firstTryCorrect,
    eventuallyCorrect,
    counts,
    correct,
  };
}

function StatTile({ label, value, hint }) {
  return (
    <div className="rounded border border-indigo-100 bg-white px-3 py-2">
      <div className="text-lg font-semibold tabular-nums text-gray-900">{value}</div>
      <div className="text-xs font-medium text-gray-600">{label}</div>
      {hint && <div className="text-[11px] text-gray-400">{hint}</div>}
    </div>
  );
}

function ChoiceResponseSummary({ attempts, interactionType, body }) {
  const summary = buildChoiceSummary({ attempts, interactionType, body });
  const denominator = Math.max(1, summary.totalLearners);
  const pct = (value) => Math.round((value / denominator) * 100);
  const avgAttempts = summary.totalLearners > 0 ? (summary.totalAttempts / summary.totalLearners).toFixed(1) : '0';

  return (
    <div>
      <div className="mb-3">
        <div className="font-semibold text-gray-900">Choice summary</div>
        <div className="text-xs text-gray-500">
          {summary.totalLearners} learner{summary.totalLearners === 1 ? '' : 's'} · first attempt
        </div>
      </div>

      <div className="mb-3 grid grid-cols-3 gap-2">
        <StatTile label="First-try correct" value={`${pct(summary.firstTryCorrect)}%`} hint={`${summary.firstTryCorrect} of ${summary.totalLearners}`} />
        <StatTile label="Eventually correct" value={`${pct(summary.eventuallyCorrect)}%`} hint={`${summary.eventuallyCorrect} of ${summary.totalLearners}`} />
        <StatTile label="Avg attempts" value={avgAttempts} hint={`${summary.totalAttempts} total`} />
      </div>

      <div role="region" aria-label="Choice response distribution" tabIndex={0} className="overflow-x-auto overscroll-x-contain rounded border border-indigo-100 bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
        <table className="w-max min-w-full text-sm">
          <thead className="bg-indigo-50 text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3 py-2 font-semibold">Choice</th>
              <th className="w-28 px-3 py-2 text-right font-semibold">First pick</th>
              <th className="w-28 px-3 py-2 text-right font-semibold">Percent</th>
            </tr>
          </thead>
          <tbody>
            {summary.counts.map((choice) => (
              <tr key={choice.index} className="border-t border-indigo-50">
                <td className="whitespace-nowrap px-3 py-2 text-gray-800">
                  {choice.label}
                  {summary.correct.has(choice.index) && <span className="ml-2 text-green-700">(correct)</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-800">{choice.count}</td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-600">{pct(choice.count)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResponseDetails({ response, interactionType, body, getSubmissionFileUrl }) {
  const details = response?.details || {};
  const type = String(details.type || interactionType || '').toLowerCase();
  const choiceLabels = parseChoiceLabels(body);

  if (type === 'multiple-choice' || type === 'multiple-select' || type === 'survey') {
    const selected = Array.isArray(details.selected) ? details.selected : [];
    const correct = new Set(Array.isArray(details.correct) ? details.correct : []);
    return (
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Selected answers</div>
        {selected.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-800">
            {selected.map((index) => (
              <li key={index}>
                {choiceLabels[index] || `Option ${Number(index) + 1}`}
                {correct.has(index) && <span className="ml-2 text-green-700">(correct)</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm italic text-gray-500">No answer selected.</p>
        )}
      </div>
    );
  }

  if (type === 'likert') {
    const responses = details.responses && typeof details.responses === 'object' ? details.responses : {};
    return (
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Responses</div>
        {Object.keys(responses).length > 0 ? (
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
            {Object.entries(responses).map(([question, value]) => (
              <React.Fragment key={question}>
                <dt className="truncate text-gray-700">{question}</dt>
                <dd className="font-medium text-gray-900">{String(value)}</dd>
              </React.Fragment>
            ))}
          </dl>
        ) : (
          <p className="text-sm italic text-gray-500">No responses recorded.</p>
        )}
      </div>
    );
  }

  if (type === 'essay') {
    return <ResponseText label="Essay response" value={details.essay} />;
  }

  if (type === 'prompt') {
    return <ResponseText label="Prompt" value={details.prompt} />;
  }

  if (type === 'url-submission' || type === 'github-submission') {
    return (
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Submitted URL</div>
        <a href={details.url} target="_blank" rel="noreferrer" className="break-all text-sm text-blue-700 hover:underline">
          {details.url || 'No URL submitted'}
        </a>
      </div>
    );
  }

  if (type === 'file-submission') {
    const files = Array.isArray(details.files) ? details.files : [];
    return (
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Submitted files</div>
        {files.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {files.map((file, index) => (
              <li key={`${file.storagePath || file.name}-${index}`}>
                {file.storagePath && typeof getSubmissionFileUrl === 'function' ? (
                  <button
                    type="button"
                    className="text-blue-700 hover:underline"
                    onClick={async () => {
                      const url = await getSubmissionFileUrl(file.storagePath);
                      if (url) window.open(url, '_blank', 'noopener,noreferrer');
                    }}
                  >
                    {file.name || 'Download file'}
                  </button>
                ) : (
                  <span>{file.name || 'Unnamed file'}</span>
                )}{' '}
                <span className="text-xs text-gray-500">({formatFileSize(file.size || 0)})</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm italic text-gray-500">No files submitted.</p>
        )}
      </div>
    );
  }

  if (type === 'github-questions') {
    return <GithubQuestionsResponse details={details} />;
  }

  if (type === 'teaching') {
    const messages = Array.isArray(details.messages) ? details.messages : [];
    return (
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Conversation</div>
        <div className="space-y-2">
          {messages.map((message, index) => (
            <div key={`${message.timestamp || index}-${index}`} className={`rounded border px-3 py-2 text-sm ${message.type === 'user' ? 'border-blue-200 bg-blue-50' : 'border-gray-200 bg-gray-50'}`}>
              <div className="mb-1 text-xs font-semibold uppercase text-gray-500">{message.type === 'user' ? 'Learner' : 'AI'}</div>
              <div className="max-h-[12.5rem] overflow-y-auto whitespace-pre-wrap">{message.content}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (type === 'ai-web-page') {
    return <ResponseText label="Generated HTML" value={details.html} />;
  }

  return <ResponseText label="Response details" value={JSON.stringify(details, null, 2)} />;
}

// Staff view of a github-questions attempt: the repository/commit, each question with the learner's
// answer and (once graded) its score and feedback, and the staff-only paste summary.
function GithubQuestionsResponse({ details }) {
  const questions = Array.isArray(details.questions) ? details.questions : [];
  const answers = Array.isArray(details.answers) ? details.answers : [];
  const results = Array.isArray(details.results) ? details.results : [];
  const graded = details.state === 'graded';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
        {details.url && (
          <a href={details.url} target="_blank" rel="noreferrer" className="break-all text-blue-700 hover:underline">
            {details.url}
          </a>
        )}
        {details.commitSha && <span className="font-mono text-xs text-gray-500">@ {String(details.commitSha).slice(0, 7)}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {graded && <PasteChip pasteCount={details.pasteCount ?? null} pastedWords={details.pastedWords ?? null} responseWords={details.responseWords ?? null} />}
        {graded && details.leftPageCount != null && (
          <span data-testid="left-page-chip" title="Times the learner left the page (switched tabs or windows) while answering, and the time away (visible to staff only)" className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold ${details.leftPageCount > 0 ? 'border-amber-300 bg-amber-100 text-amber-800' : 'border-gray-200 bg-white text-gray-500'}`}>
            <LogOut size={13} aria-hidden="true" /> {details.leftPageCount > 0 ? `Left page ×${details.leftPageCount} · ${formatDurationShort(details.awaySeconds)} away` : 'Stayed on page'}
          </span>
        )}
        {graded && details.elapsedSeconds != null && (
          <span data-testid="elapsed-chip" title="Time from generating the questions to submitting the answers" className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-600">
            <Timer size={13} aria-hidden="true" /> Took {formatDurationShort(details.elapsedSeconds)}
          </span>
        )}
      </div>
      {!graded && <p className="text-sm italic text-gray-600">Questions generated; the learner hasn't submitted answers yet.</p>}
      {graded && details.summary && (
        <div data-testid="github-questions-summary" className="text-sm text-gray-800">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Summary</div>
          {details.summary}
        </div>
      )}
      <ol className="space-y-3">
        {questions.map((question, index) => {
          const answer = answers[index] || {};
          const result = results[index];
          return (
            <li key={index} data-testid="github-question-response" className="rounded border border-gray-200 bg-white p-3 text-sm">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-semibold text-gray-900">Question {index + 1}</span>
                {result && <span className="tabular-nums text-gray-700">{result.score}/100</span>}
              </div>
              <div className="text-gray-800">{question.question}</div>
              {question.file && <div className="mt-1 font-mono text-xs text-gray-500">{question.file}</div>}
              {question.excerpt && <pre className="mt-1 whitespace-pre-wrap break-words rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-800">{question.excerpt}</pre>}
              {graded && (
                <div className="mt-2 max-h-[12.5rem] overflow-y-auto whitespace-pre-wrap rounded border border-blue-100 bg-blue-50 px-2 py-1 text-gray-800">
                  {answer.text || 'No answer.'}
                  {answer.pasteCount ? <span className="ml-2 text-xs text-amber-700">(pasted ×{answer.pasteCount})</span> : null}
                </div>
              )}
              {result?.feedback && <div className="mt-2 text-gray-600">{result.feedback}</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ResponseText({ label, value }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="max-h-[12.5rem] overflow-y-auto whitespace-pre-wrap break-words rounded border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">{value || 'No response recorded.'}</div>
    </div>
  );
}

// Staff-only panel under an interaction. Filters (shared with the interview All evaluations tab via
// LearnerReviewToolbar): Term (default current term) and Learner (typed text keeps learners whose
// name or email contains it). With no learner text, a choice interaction shows the first-attempt
// summary; otherwise (and for every other type) it pages through each matching learner's latest
// response. Observe drops into that learner on this topic. Responses reload each time the panel is opened.
export default function InteractionResponseReview({ courseOps, courseId, topicId, interactionId, interactionType, body, canObserve = true }) {
  const user = courseOps?.user;
  const canReview = Boolean(user && user.isStaff?.(courseId));
  const navigate = useNavigate();
  const startObserveSession = useOutletContext()?.startObserveSession;
  const [isOpen, setIsOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [responses, setResponses] = React.useState([]);
  // Full attempt history (every quizSubmit), used for the choice summary's first-attempt stats.
  const [allAttempts, setAllAttempts] = React.useState([]);
  const [attemptCursor, setAttemptCursor] = React.useState({ userId: null, index: 0 });
  const [learnersById, setLearnersById] = React.useState(new Map());
  const [hasLoaded, setHasLoaded] = React.useState(false);

  // Term filter (default: current term) and learner filter, applied client-side over the loaded rows.
  const termFilter = useTermFilter({ courseOps, courseId, enabled: canReview });
  const filter = useLearnerReviewFilter({ rows: responses, learnersById, termFilter });
  const visibleAttempts = React.useMemo(
    () =>
      filterRowsByLearnerQuery(
        allAttempts.filter((a) => termFilter.inTerm(a.userId)),
        filter.query,
        learnersById,
      ),
    [allAttempts, termFilter.inTerm, filter.query, learnersById],
  );

  if (!canReview) return null;

  // Page through every attempt so the first-attempt summary isn't truncated for a busy interaction.
  async function fetchAllAttempts() {
    const rows = [];
    for (let page = 1; page <= 50; page += 1) {
      const result = await courseOps.getProgress({ courseId, topicId, interactionId, types: ['quizSubmit'], page, limit: 1000 });
      const data = Array.isArray(result?.data) ? result.data : [];
      rows.push(...data);
      if (!result?.hasMore || data.length === 0) break;
    }
    return rows;
  }

  async function loadResponses() {
    setLoading(true);
    setError(null);
    try {
      const [attempts, learners] = await Promise.all([fetchAllAttempts(), typeof courseOps.service?.getEnrolledUsersForCourse === 'function' ? courseOps.service.getEnrolledUsersForCourse(courseId).catch(() => []) : Promise.resolve([])]);

      const userMap = new Map((learners || []).map((learner) => [learner.id, learner]));
      const latest = getLatestResponses(attempts).sort((a, b) => labelForLearner(a.userId, userMap).localeCompare(labelForLearner(b.userId, userMap)));
      setAllAttempts(attempts);
      setResponses(latest);
      setLearnersById(userMap);
      setHasLoaded(true);
    } catch (loadError) {
      setError(loadError?.message || 'Unable to load learner responses.');
    } finally {
      setLoading(false);
    }
  }

  async function toggleResponses() {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    setIsOpen(true);
    await loadResponses();
  }

  const currentResponse = filter.current;
  const currentLearner = currentResponse ? learnersById.get(currentResponse.userId) : null;
  const learnerLabel = currentResponse ? labelForLearner(currentResponse.userId, learnersById) : '';
  // GitHub interactions: page through the shown learner's earlier attempts (newest first).
  const learnerAttempts = currentResponse && isGithubInteractionType(currentResponse.details?.type || interactionType) ? learnerAttemptRows(allAttempts, currentResponse.userId) : [];
  const attemptIndex = attemptCursor.userId === currentResponse?.userId ? Math.min(attemptCursor.index, Math.max(0, learnerAttempts.length - 1)) : 0;
  const shownAttempt = learnerAttempts[attemptIndex] || null;
  const shownResponse = shownAttempt?.row || currentResponse;
  const details = shownResponse?.details || {};
  const score = Number(details.percentCorrect);
  const isChoice = isChoiceSummaryType(interactionType || allAttempts[0]?.details?.type);
  const showChoiceSummary = isChoice && !filter.isFiltering && visibleAttempts.length > 0;
  const nothingVisible = showChoiceSummary ? false : !currentResponse;
  // Distinguish "nothing at all" from "nothing in this term" so the empty message is honest.
  const scopedOut = nothingVisible && responses.length > 0 && Boolean(termFilter.termId);
  const emptyMessage = filter.isFiltering && filter.termRows.length > 0 ? 'No matching learners.' : scopedOut ? 'No learner responses in this term yet.' : 'No learner responses yet.';
  const canObserveLearner = canObserve && typeof startObserveSession === 'function' && Boolean(currentResponse) && !showChoiceSummary;
  const toolbar = <LearnerReviewToolbar termFilter={termFilter} learnerQuery={filter.query} onLearnerQueryChange={filter.setQuery} onObserve={canObserveLearner ? observeCurrentLearner : null} observeHref={canObserveLearner ? observeHref({ courseId, topicId, learnerId: currentResponse.userId }) : null} index={filter.index} count={filter.filtered.length} showPaging={!showChoiceSummary} onPrev={filter.prev} onNext={filter.next} />;

  function observeCurrentLearner() {
    if (!currentResponse) return;
    startObserveSession({ courseId, learnerId: currentResponse.userId, learnerName: learnerLabel, learnerEmail: currentLearner?.email || '' });
    navigate(`/course/${courseId}/topic/${topicId}`);
  }

  return (
    <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/50">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={(event) => {
          event.stopPropagation();
          toggleResponses();
        }}
        className="w-full px-3 py-2 text-left text-sm font-semibold text-indigo-900 hover:bg-indigo-100"
      >
        {isOpen ? 'Hide learner responses' : hasLoaded ? `Show learner responses (${filter.termRows.length})` : 'Show learner responses'}
      </button>

      {isOpen && (
        <div className="border-t border-indigo-200 px-3 pb-3 pt-2" onClick={(event) => event.stopPropagation()}>
          {loading && <div className="py-3 text-sm text-gray-600">Loading learner responses…</div>}
          {!loading && error && <div className="py-3 text-sm text-red-700">{error}</div>}
          {!loading && !error && (
            <>
              {/* The filter bar stays in one place above the content, whatever the filter matches. */}
              <div className="mb-3 flex justify-end">{toolbar}</div>
              {nothingVisible && <div className="py-2 text-sm text-gray-600">{emptyMessage}</div>}
              {showChoiceSummary && <ChoiceResponseSummary attempts={visibleAttempts} interactionType={interactionType} body={body} />}
              {!showChoiceSummary && currentResponse && (
                <div>
                  <div className="mb-3">
                    <div data-testid="review-learner-name" className="font-semibold text-gray-900">
                      {learnerLabel}
                    </div>
                    {currentLearner?.email && currentLearner.email !== learnerLabel && <div className="text-xs text-gray-500">{currentLearner.email}</div>}
                    <div className="text-xs text-gray-500">Submitted {new Date(shownResponse.createdAt).toLocaleString()}</div>
                  </div>

                  {learnerAttempts.length > 0 && (
                    <div className="mb-3 flex items-center gap-1 text-sm text-gray-700">
                      <button type="button" aria-label="Previous attempt" title="Earlier attempt" disabled={attemptIndex >= learnerAttempts.length - 1} onClick={() => setAttemptCursor({ userId: currentResponse.userId, index: attemptIndex + 1 })} className="inline-flex items-center rounded border border-gray-300 bg-white p-1 text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40">
                        <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                      <span data-testid="review-attempt" className="text-center tabular-nums" style={{ minWidth: `${String(learnerAttempts.length).length * 2 + 11}ch` }}>
                        Attempt {shownAttempt.number} of {learnerAttempts.length}
                      </span>
                      <button type="button" aria-label="Next attempt" title="Later attempt" disabled={attemptIndex === 0} onClick={() => setAttemptCursor({ userId: currentResponse.userId, index: attemptIndex - 1 })} className="inline-flex items-center rounded border border-gray-300 bg-white p-1 text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40">
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                      {details.state === 'answering' ? (
                        <span data-testid="review-attempt-score" className="ml-2 inline-block rounded-full border border-gray-200 bg-white px-2 py-0.5 text-center text-xs font-semibold text-gray-500">
                          In progress
                        </span>
                      ) : (
                        Number.isFinite(score) && (
                          <span data-testid="review-attempt-score" className="ml-2 inline-block w-14 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-center text-xs font-semibold tabular-nums text-blue-800">
                            {Math.round(score)}%
                          </span>
                        )
                      )}
                      {attemptIndex === 0 && learnerAttempts.length > 1 && <span className="ml-1 text-xs text-gray-500">(latest)</span>}
                    </div>
                  )}

                  <ResponseDetails response={shownResponse} interactionType={interactionType} body={body} getSubmissionFileUrl={courseOps.getSubmissionFileUrl} />

                  {/* GitHub attempts show their score beside the attempt navigator instead. */}
                  {Number.isFinite(score) && learnerAttempts.length === 0 && <div className="mt-3 text-sm font-medium text-gray-700">Score: {score}%</div>}
                  {/* github-questions shows its report per question (with the summary) in GithubQuestionsResponse. */}
                  {details.feedback && details.type !== 'github-questions' && (
                    <div className="markdown-body mt-3 border-t border-indigo-100 pt-3 text-sm">
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Feedback</div>
                      <div className={hasScrollingFeedback(details.type) ? SCROLLING_FEEDBACK_CLASSES : ''}>
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkEmoji, remarkGithubBlockquoteAlert]}>{unescapeDoubleEscapedText(details.feedback)}</ReactMarkdown>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
