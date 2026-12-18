import React from 'react';
import ReactMarkdown from 'react-markdown';
import { Check, ChevronRight } from 'lucide-react';
import remarkGfm from 'remark-gfm';
import { renderLiteMarkdownBlocks } from './inlineLiteMarkdown';
import { useInteractionProgressStore } from './interactionProgressStore';
import { countWords } from '../../../utils/pasteStats';
import { browserDraftStorage } from '../../../utils/chatDraft';
import { allAnswered, answerDraftKey, attemptLabel, canStartAttempt, emptyFocusTally, endAway, focusTallyKey, readAnswerDrafts, readFocusTally, shortSha, startAway, writeAnswerDrafts, writeFocusTally } from '../../../utils/githubQuestions';

const GITHUB_URL_PATTERN = /^https?:\/\/github\.com\/[^/\s]+\/[^/\s]+/i;

// github-questions: the learner submits a repository, answers AI-written questions about their own
// code, and the answers are graded. Saved state is the latest quizSubmit row (see
// utils/githubQuestions.js): no row / `graded` → offer a (new) attempt; `answering` → the questions
// with an answer box each. The graded report is shown by InteractionFeedback below the card.
export default function GithubQuestionsInteraction({ id, body, questionCount, maxAttempts, enrollmentId, persistDrafts = true, onGenerate, onSubmitAnswers }) {
  const progress = useInteractionProgressStore(id) || {};
  const [url, setUrl] = React.useState(progress.url || '');
  const busy = progress.evaluationState === 'loading';
  const answering = progress.state === 'answering' && Array.isArray(progress.questions) && progress.questions.length > 0;
  const urlValid = GITHUB_URL_PATTERN.test(url.trim());
  const canStart = canStartAttempt(progress, maxAttempts);
  const attemptText = attemptLabel(progress, maxAttempts);

  React.useEffect(() => {
    if (progress.url && !url) setUrl(progress.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress.url]);

  return (
    <div className="min-w-0">
      <div className="mb-3 break-words whitespace-pre-line" data-plugin-masteryls-body>
        {renderLiteMarkdownBlocks(body)}
      </div>

      {answering ? (
        <AnswerForm key={`${progress.commitSha}:${progress.attempt}`} progress={progress} busy={busy} attemptText={attemptText} showAll={!persistDrafts} draftKey={persistDrafts ? answerDraftKey({ enrollmentId, interactionId: id, commitSha: progress.commitSha, attempt: progress.attempt }) : null} onSubmitAnswers={onSubmitAnswers} />
      ) : (
        <div className="space-y-2">
          <input type="url" aria-label="GitHub repository URL" className="w-full p-3 border bg-white border-gray-300 rounded-lg placeholder-gray-400" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://github.com/owner/repo" disabled={busy} />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => onGenerate?.(url.trim())} disabled={busy || !urlValid || !canStart} className="px-4 py-1 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-500 disabled:cursor-not-allowed">
              {busy ? 'Reading your code…' : progress.state === 'graded' ? 'Start a new attempt' : 'Generate questions'}
            </button>
            {attemptText && <span className="text-sm text-gray-600">{attemptText}</span>}
          </div>
          {!canStart && <p className="text-sm text-gray-600">You have used every attempt for this activity.</p>}
        </div>
      )}

      {progress.questionsError && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {progress.questionsError}
        </p>
      )}
    </div>
  );
}

function AnswerForm({ progress, busy, attemptText, draftKey, showAll, onSubmitAnswers }) {
  const questions = progress.questions;
  const [drafts, setDrafts] = React.useState(() => {
    const saved = readAnswerDrafts(browserDraftStorage(), draftKey);
    return questions.map((_, i) => saved[i] || { text: '', pasteCount: 0, pastedWords: 0 });
  });

  // `patch` is an object or a function of the current draft (paste tallies must add to the latest).
  function updateDraft(index, patch) {
    setDrafts((current) => {
      const next = current.map((draft, i) => (i === index ? { ...draft, ...(typeof patch === 'function' ? patch(draft) : patch) } : draft));
      writeAnswerDrafts(browserDraftStorage(), draftKey, next);
      return next;
    });
  }

  const [current, setCurrent] = React.useState(() => {
    const firstUnanswered = drafts.findIndex((d) => !String(d?.text || '').trim());
    return firstUnanswered >= 0 ? firstUnanswered : 0;
  });
  const question = questions[current];

  const focusTally = useLeavePageTracking(focusTallyKey(draftKey), busy);

  const commitUrl = progress.url && progress.commitSha ? `${progress.url.replace(/\/+$/, '').replace(/\.git$/i, '')}/tree/${progress.commitSha}` : null;

  const answeredCount = drafts.filter((d) => String(d?.text || '').trim()).length;
  // The main button walks the learner through: Next question (once this one is answered) until
  // the last question, then Submit answers. Observers see every question and just the submit.
  const currentAnswered = Boolean(String(drafts[current]?.text || '').trim());
  const showNext = !showAll && current < questions.length - 1;
  const attemptInfo = (
    <span className="text-xs text-gray-500">
      {attemptText}
      {attemptText && commitUrl && ' · '}
      {commitUrl && (
        <>
          commit{' '}
          <a href={commitUrl} target="_blank" rel="noreferrer" className="font-mono text-blue-700 hover:underline">
            {shortSha(progress.commitSha)}
          </a>
        </>
      )}
    </span>
  );

  // The questions sit in their own panel so they read apart from the instructions above and the
  // submit row below. The panel header holds the question switcher (learner) and the attempt/commit.
  return (
    <div className="space-y-3">
      <div className="min-w-0 overflow-hidden rounded-lg border border-gray-300 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-gray-200 bg-gray-50 px-3 py-2">
          {showAll ? (
            <span className="text-sm font-semibold text-gray-800">Questions</span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Questions">
              <span className="mr-1 text-sm font-semibold text-gray-800">Question</span>
              {questions.map((_, index) => {
                const answered = Boolean(String(drafts[index]?.text || '').trim());
                const selected = index === current;
                return (
                  <button key={index} type="button" role="tab" aria-selected={selected} aria-label={`Question ${index + 1}${answered ? ' (answered)' : ''}`} title={answered ? 'Answered' : 'Not answered yet'} onClick={() => setCurrent(index)} className={`relative inline-flex h-7 w-7 items-center justify-center rounded-full border text-sm font-semibold ${selected ? 'border-blue-600 bg-blue-600 text-white' : answered ? 'border-blue-300 bg-blue-50 text-blue-700 hover:border-blue-500' : 'border-gray-300 bg-white text-gray-700 hover:border-blue-500'}`}>
                    {index + 1}
                    {answered && (
                      <span className="absolute -right-1 -top-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-green-600 text-white">
                        <Check size={10} strokeWidth={3} aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {attemptInfo}
        </div>
        {showAll ? (
          <div className="divide-y divide-gray-200">
            {questions.map((q, index) => (
              <div key={index} data-testid="github-question" className="min-w-0 space-y-2 p-3">
                <div className="text-sm font-semibold text-gray-800">Question {index + 1}</div>
                <QuestionBlock index={index} question={q} draft={drafts[index]} busy={busy} updateDraft={updateDraft} />
              </div>
            ))}
          </div>
        ) : (
          <div key={current} data-testid="github-question" role="tabpanel" aria-label={`Question ${current + 1} of ${questions.length}`} className="min-w-0 space-y-2 p-3">
            <QuestionBlock index={current} question={question} draft={drafts[current]} busy={busy} updateDraft={updateDraft} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {showNext ? (
          <button type="button" onClick={() => setCurrent(current + 1)} disabled={busy || !currentAnswered} className="inline-flex items-center gap-1 px-4 py-1 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-500 disabled:cursor-not-allowed">
            Next question <ChevronRight size={16} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" onClick={() => onSubmitAnswers?.(drafts, draftKey, focusTally.current)} disabled={busy || !allAnswered(drafts, questions.length)} className="px-4 py-1 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-500 disabled:cursor-not-allowed">
            {busy ? 'Grading…' : 'Submit answers'}
          </button>
        )}
        {!busy && <span className="text-sm text-gray-600">{`${answeredCount} of ${questions.length} answered`}</span>}
      </div>
    </div>
  );
}

// One question: its text, the file and code it is about, and the answer box.
function QuestionBlock({ index, question, draft, busy, updateDraft }) {
  return (
    <>
      <div className="whitespace-normal text-gray-900 [&_p]:my-1 [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{question.question}</ReactMarkdown>
      </div>
      {question.file && <div className="font-mono text-xs text-gray-600">{question.file}</div>}
      {question.excerpt && <pre className="whitespace-pre-wrap break-words rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-800">{question.excerpt}</pre>}
      <textarea
        aria-label={`Answer to question ${index + 1}`}
        value={draft?.text || ''}
        onChange={(event) => {
          const text = event.target.value;
          updateDraft(index, text ? { text } : { text: '', pasteCount: 0, pastedWords: 0 });
        }}
        onPaste={(event) => {
          const words = countWords(event.clipboardData?.getData('text') || '');
          updateDraft(index, (draft) => ({ pasteCount: (draft.pasteCount || 0) + 1, pastedWords: (draft.pastedWords || 0) + words }));
        }}
        rows={5}
        placeholder="Explain in your own words"
        disabled={busy}
        className="w-full rounded-lg border border-gray-300 bg-white p-3 whitespace-pre-wrap"
      />
    </>
  );
}

// Staff-only signal: counts each time the learner leaves the page (tab hidden or window loses
// focus) while answering, and the time away. Persisted beside the drafts so a reload doesn't reset
// it; off while observing (no storage key) and while grading. The learner sees nothing.
function useLeavePageTracking(storageKey, busy) {
  const tally = React.useRef(emptyFocusTally());
  const busyRef = React.useRef(busy);
  busyRef.current = busy;

  React.useEffect(() => {
    if (!storageKey) return undefined;
    tally.current = readFocusTally(browserDraftStorage(), storageKey);
    const save = (next) => {
      tally.current = next;
      writeFocusTally(browserDraftStorage(), storageKey, next);
    };
    // Back from a reload or a closed tab: that time counts as away.
    if (document.visibilityState === 'visible') save(endAway(tally.current, Date.now()));

    const leave = () => {
      if (busyRef.current) return;
      // Clicking into an embedded frame on the same page blurs the window but isn't leaving.
      if (document.visibilityState === 'visible' && document.activeElement?.tagName === 'IFRAME') return;
      save(startAway(tally.current, Date.now()));
    };
    const back = () => {
      if (document.visibilityState === 'visible') save(endAway(tally.current, Date.now()));
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? leave() : back());
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      window.removeEventListener('pagehide', leave);
    };
  }, [storageKey]);

  return tally;
}
