import React from 'react';
import { unescapeDoubleEscapedText } from '../../../utils/escapedMarkdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkEmoji from 'remark-emoji';
import remarkGithubBlockquoteAlert from 'remark-github-blockquote-alert';
import { Download } from 'lucide-react';
import { useInteractionProgressStore } from './interactionProgressStore';
import ScoreStars from './scoreStars';
import { formatFileSize } from '../../../utils/utils';
import { hasScrollingFeedback, SCROLLING_FEEDBACK_CLASSES } from '../../../utils/interactionMeta';
import { attemptOptionLabel, gradedGithubAttempts } from '../../../utils/githubQuestions';

// `loadAttempts` (GitHub interactions): returns the interaction's quizSubmit rows so earlier graded
// attempts can be picked from an Attempt dropdown. The latest attempt is shown by default; the
// gradebook button only applies to the current one.
export default function InteractionFeedback({ quizId, onSyncGrade = null, getSubmissionFileUrl = null, isCourseLinkedToGradebook = false, canSubmitToGradebook = true, loadAttempts = null }) {
  const current = useInteractionProgressStore(quizId);
  const [attempts, setAttempts] = React.useState([]);
  const [selectedId, setSelectedId] = React.useState('');

  // Reload whenever a new grade lands (or a new github-questions attempt starts).
  React.useEffect(() => {
    if (typeof loadAttempts !== 'function') return undefined;
    let cancelled = false;
    loadAttempts()
      .then((rows) => {
        if (cancelled) return;
        setAttempts(gradedGithubAttempts(rows));
        setSelectedId('');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadAttempts, current?.feedback, current?.state]);

  const selected = selectedId ? attempts.find((attempt) => attempt.id === selectedId) : null;
  // A github-questions attempt being answered has no feedback yet: show the latest graded one.
  const details = selected ? selected.details : current?.feedback ? current : attempts[0]?.details;
  const isCurrent = details === current;
  if (!details || !details.feedback) {
    return null;
  }

  const percentCorrect = Number(details?.percentCorrect);
  const canSyncGrade = isCurrent && details?.syncGrade === true && isCourseLinkedToGradebook === true && canSubmitToGradebook === true && Number.isFinite(percentCorrect) && typeof onSyncGrade === 'function';
  const syncState = details?.canvasSyncState || 'idle';
  const syncMessage = details?.canvasSyncMessage || null;
  const canvasSubmittedAt = details?.canvasSubmittedAt || null;
  const canvasSubmittedAtLabel = canvasSubmittedAt ? new Date(canvasSubmittedAt).toLocaleString() : '';

  const downloadableFiles = Array.isArray(details?.files) ? details.files.filter((f) => f && f.storagePath) : [];

  async function openSubmissionFile(storagePath) {
    if (typeof getSubmissionFileUrl !== 'function') return;
    try {
      const url = await getSubmissionFileUrl(storagePath);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      console.error('Unable to open submission file', error);
    }
  }

  return (
    <div className="mt-4 p-3 border rounded bg-white text-blue-900 relative">
      {details.percentCorrect !== undefined && (
        <div className="absolute bottom-1 right-2 ">
          <ScoreStars percent={details.percentCorrect} />
        </div>
      )}
      {attempts.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-gray-200 pb-2">
          <select aria-label="Attempt" value={selected ? selected.id : attempts[0]?.id} onChange={(event) => setSelectedId(event.target.value === attempts[0]?.id ? '' : event.target.value)} className="w-72 rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-800">
            {attempts.map((attempt, index) => (
              <option key={attempt.id} value={attempt.id}>
                {attemptOptionLabel(attempt, { latest: index === 0 })}
              </option>
            ))}
          </select>
          {selected && selected.id !== attempts[0]?.id && <span className="text-xs text-gray-500">An earlier attempt. Your score is from the latest.</span>}
        </div>
      )}
      {downloadableFiles.length > 0 && (
        <ul className="mb-3 space-y-1">
          {downloadableFiles.map((f, idx) => (
            <li key={`${f.storagePath || f.name}-${idx}`}>
              <button type="button" onClick={() => openSubmissionFile(f.storagePath)} className="inline-flex items-center gap-1 text-sm text-blue-700 hover:text-blue-900 hover:underline">
                <Download size={14} />
                <span>{f.name}</span>
                <span className="text-xs text-gray-500">({formatFileSize(f.size || 0)})</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div data-testid="interaction-feedback-body" className={`markdown-body whitespace-normal ${hasScrollingFeedback(details.type) ? `${SCROLLING_FEEDBACK_CLASSES} mb-5` : ''}`}>
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkEmoji, remarkGithubBlockquoteAlert]}>{unescapeDoubleEscapedText(details.feedback)}</ReactMarkdown>
      </div>
      {canvasSubmittedAtLabel && <div className="mt-3 text-sm font-medium text-blue-900">Submitted to Gradebook on {canvasSubmittedAtLabel}</div>}
      {canSyncGrade && (
        <div className="mt-3">
          <button type="button" className="px-3 py-1.5 rounded border border-blue-700 bg-blue-700 text-white text-sm hover:bg-blue-800 disabled:opacity-60" disabled={syncState === 'loading'} onClick={() => onSyncGrade(quizId)}>
            {syncState === 'loading' ? 'Submitting...' : syncState === 'success' || canvasSubmittedAt ? 'Submit again to Gradebook' : 'Submit to Gradebook'}
          </button>
          {syncMessage && syncState !== 'success' && <div className={`mt-2 text-sm ${syncState === 'error' ? 'text-red-700' : 'text-blue-800'}`}>{syncMessage}</div>}
        </div>
      )}
    </div>
  );
}
