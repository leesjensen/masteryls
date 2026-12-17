import React from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { BadgeCheck, CircleDashed } from 'lucide-react';
import { parseInterviewMarkdown, finalInstructionsFor } from '../../../utils/interviewMarkdown';
import Markdown from '../../Markdown';
import Tabs from '../../Tabs';
import CoachPanel from '../../shared/CoachPanel';
import InterviewWorkspace from './interviewWorkspace';
import InterviewEvaluation from './interviewEvaluation';
import InterviewEvaluationReview from './interviewEvaluationReview';
import Spinner from '../../Spinner';
import ConfirmDialog from '../../../hooks/confirmDialog.jsx';
import FinalInstructionsDialog from './finalInstructionsDialog';
import { generateId } from '../../../utils/utils';
import { summarizeInterviewRun, summarizeRunPastes, selectInterviewRunToRestore, findOpenInterviewRun, sessionsForEvaluation, withInterviewCoverage, interviewCompletionGap } from './interviewScore';

function formatRunDate(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function InterviewInstruction({ courseOps, learningSession, user, content = null, instructionState }) {
  const [markdown, setMarkdown] = React.useState(content || '');
  const [activeTab, setActiveTab] = React.useState('overview');
  const [run, setRun] = React.useState(null);
  const [fullState, setFullState] = React.useState(null);
  const [loadingState, setLoadingState] = React.useState(true);
  // Set when the stored state couldn't be read. Nothing is rendered that could save in that
  // case: saving over an unread state would drop the learner's existing runs.
  const [loadError, setLoadError] = React.useState(false);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  // Why the last save failed, after the service's retries: 'save' (work is kept on screen and saved
  // with the next action or Try again), 'start' or 'complete' (that action did not happen). null = ok.
  const [saveFailure, setSaveFailure] = React.useState(null);
  const [retryingSave, setRetryingSave] = React.useState(false);
  const [coaching, setCoaching] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState(null);

  const courseId = learningSession?.course?.id;
  const topicId = learningSession?.topic?.id;

  // Observe wiring: the "All evaluations" tab lets a staff member jump into observing an
  // interesting learner, landing back on this same interview topic as that learner so they
  // can read the full run (Scenario/Interview transcript/Evaluation). `startObserveSession`
  // comes from the classroom outlet context (null in preview or outside the classroom).
  const navigate = useNavigate();
  const outletContext = useOutletContext();
  const startObserveSession = outletContext?.startObserveSession;

  function selectTab(tab) {
    setActiveTab(tab);
    if (courseId && topicId) {
      courseOps.saveEnrollmentUiSettings(courseId, { [`interviewActiveTab_${topicId}`]: tab });
    }
  }

  // Start observing the reviewed learner and reload this same interview topic as them, so the
  // staff drops straight into that learner's run (Scenario / Interview transcript /
  // Evaluation). Mirrors MasteryView's observe handoff; the classroom shows the exit-observe bar.
  function observeLearnerFromReview({ learnerId, learnerName, learnerEmail }) {
    if (!courseId || !topicId || !learnerId || typeof startObserveSession !== 'function') return;
    startObserveSession({ courseId, learnerId, learnerName, learnerEmail });
    navigate(`/course/${courseId}/topic/${topicId}`);
  }

  React.useEffect(() => {
    const topic = learningSession?.topic;
    if (content != null) { setMarkdown(content); return; }
    if (topic) courseOps.getTopic(topic).then((md) => setMarkdown(md || ''));
  }, [content, learningSession?.topic]);

  const params = React.useMemo(() => parseInterviewMarkdown(markdown), [markdown]);

  const isPreview = instructionState === 'preview';
  const isObserving = Boolean(learningSession?.observeMode);
  // Root/editor/mentor only: a tab for paging through every learner's completed final
  // interview evaluation. Independent of whether the staff member has a run of their own, but
  // hidden while observing (the staff member is already scoped to one learner then).
  const canReview = !isPreview && !isObserving && Boolean(user && courseId && user.isStaff?.(courseId));
  // Staff (root/editor/mentor) see the paste summary on any evaluation they open — their own runs
  // and a learner's while observing, practice or final. Learners never do.
  const isStaffViewer = Boolean(user && courseId && user.isStaff?.(courseId));
  // Whether the review tab can hand off into observing a learner (needs the outlet-provided
  // starter; absent in preview / outside the classroom).
  const canObserveFromReview = canReview && typeof startObserveSession === 'function';
  const canPractice = params.practiceMode;
  const canFinal = params.finalMode;
  const busy = Boolean(busyAction);
  const completeDialogRef = React.useRef(null);
  const finalInstructionsDialogRef = React.useRef(null);
  const finalInstructions = finalInstructionsFor(params);

  // Auto-navigate to Scenario tab only when a genuinely new run is created (not on restore)
  const prevRunIdRef = React.useRef(null);

  React.useEffect(() => {
    if (!user || isPreview) { setLoadingState(false); return; }
    // Re-run keyed on the enrollment too, not just the topic: the staff "Observe" handoff
    // navigates to the *same* interview topic as the observed learner, so without the
    // enrollment in the deps this effect never re-fired and the staff member kept seeing their own
    // run. Reset local run state up front (and cancel a superseded fetch) so a stale run from
    // the previous enrollment never lingers while the observed learner's state loads.
    let cancelled = false;
    setLoadingState(true);
    setLoadError(false);
    setRun(null);
    setFullState(null);
    prevRunIdRef.current = null;
    courseOps.getInterviewState().then((state) => {
      if (cancelled) return;
      setFullState(state);
      // Restore the right run: a learner's own selected practice run (falling back to the
      // final so "Start final interview" can't reappear after completion), but the final
      // first when observing — the staff member came from that learner's final evaluation.
      const existing = selectInterviewRunToRestore(state, { observing: isObserving });
      // Pre-seed ref so the auto-navigate effect doesn't fire for an existing run
      if (existing) prevRunIdRef.current = existing.runId;
      setRun(existing);
      // Restore saved tab
      const uiSettings = courseId && topicId ? courseOps.getEnrollmentUiSettings(courseId) : null;
      const savedTab = uiSettings?.[`interviewActiveTab_${topicId}`];
      if (savedTab) setActiveTab(savedTab);
      setLoadingState(false);
    }).catch((err) => {
      if (cancelled) return;
      console.error('Failed to load interview state:', err);
      setLoadError(true);
      setLoadingState(false);
    });
    return () => { cancelled = true; };
  }, [learningSession?.topic?.id, learningSession?.enrollment?.id, loadAttempt]);

  // Unsaved work (a save failed and hasn't been retried yet) would be lost by closing the page.
  React.useEffect(() => {
    if (saveFailure !== 'save') return undefined;
    function warnBeforeUnload(e) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [saveFailure]);

  React.useEffect(() => {
    if (run?.runId && run.runId !== prevRunIdRef.current) {
      prevRunIdRef.current = run.runId;
      selectTab('scenario');
    }
  }, [run?.runId]);

  const runInProgress = run && !run.completedAt;
  const runComplete = run && Boolean(run.completedAt);
  const locked = run?.mode === 'final';
  // Sessions a final would be scored without if completed now (warned in the confirm dialog).
  const completionGap = interviewCompletionGap(run);
  // Tracks completion of the final run independent of which run is currently being viewed
  // (fullState.finalRun, not the local `run`) - reviewing a past practice run, or reloading
  // the page, must not make "start a new run" reappear once the final has been completed.
  const finalCompleted = Boolean(fullState?.finalRun?.completedAt);
  // A final can only ever be started once. Once one exists (finished or not) no "Start final
  // interview" is offered — starting another replaced the in-progress final (fixed bug).
  const finalStarted = Boolean(fullState?.finalRun);
  // Only one interview may be open at a time: until the learner's unfinished run (practice or
  // final) is completed with "Complete assessment", no other run can start. There is no Cancel —
  // a cancelled practice run used to stay open and resumable beside new runs and the final.
  const openRun = findOpenInterviewRun(fullState);
  const canStartPractice = canPractice && !openRun && !finalCompleted;
  const canStartFinal = canFinal && !finalStarted && !openRun;
  const showCoaching = canPractice && runInProgress && run?.mode === 'practice';
  const practiceRuns = fullState?.practiceRuns || [];
  const finalRun = fullState?.finalRun || null;
  // The final run must be reviewable the same as practice runs - it's not just the most
  // recently active `run`, since selecting a past practice run (or reloading) can replace it.
  const showRunHistory = Boolean(finalRun) || (canPractice && practiceRuns.length > 0);

  const tabs = [
    { id: 'overview', label: 'Overview' },
    ...(run ? [{ id: 'scenario', label: 'Scenario' }] : []),
    ...(run ? [{ id: 'interview', label: 'Interview' }] : []),
    ...(showCoaching ? [{ id: 'coaching', label: 'Coaching' }] : []),
    ...(run ? [{ id: 'evaluation', label: 'Evaluation' }] : []),
    ...(canReview ? [{ id: 'review', label: 'All evaluations' }] : []),
  ];
  const safeActiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : 'overview';

  // Saves the run and reports whether it worked; it never throws. By default the new state is kept
  // on screen even if the save fails (every save writes whole runs, so the next successful save
  // catches up) and a warning is shown. `commitOnFailure: false` is for actions that must not look
  // done unless saved (completing a run).
  async function persistRun(updatedRun, { commitOnFailure = true } = {}) {
    const currentState = fullState || { practiceRuns: [], selectedPracticeRunId: null, finalRun: null };
    let updatedState;
    if (updatedRun.mode === 'final') {
      updatedState = { ...currentState, finalRun: updatedRun };
    } else {
      const runs = (currentState.practiceRuns || []).map((r) => (r.runId === updatedRun.runId ? updatedRun : r));
      updatedState = { ...currentState, practiceRuns: runs, selectedPracticeRunId: updatedRun.runId };
    }
    if (commitOnFailure) setFullState(updatedState);
    try {
      await courseOps.saveInterviewState(updatedState);
    } catch (err) {
      console.error('Failed to save interview state:', err);
      setSaveFailure(commitOnFailure ? 'save' : 'complete');
      return false;
    }
    if (!commitOnFailure) setFullState(updatedState);
    setSaveFailure(null);
    return true;
  }

  async function retrySave() {
    if (!fullState || retryingSave) return;
    setRetryingSave(true);
    try {
      await courseOps.saveInterviewState(fullState);
      setSaveFailure(null);
    } catch (err) {
      console.error('Retrying the interview save failed:', err);
    } finally {
      setRetryingSave(false);
    }
  }

  // Entry point for every "start" button. A final on a topic with author instructions first
  // shows them and waits for the learner's acknowledgment; everything else starts directly.
  function requestStartRun(mode) {
    if (busy) return;
    if (mode === 'final' && finalInstructions) {
      finalInstructionsDialogRef.current?.showModal();
      return;
    }
    startRun(mode);
  }

  async function startRun(mode, { instructionsAcknowledgedAt = null } = {}) {
    // Never start a run while another is unfinished, and never replace an existing final; show
    // the run that has to be finished (or the final) instead.
    if (openRun || (mode === 'final' && fullState?.finalRun)) {
      selectRun(openRun || fullState.finalRun);
      return;
    }
    setBusyAction(mode === 'final' ? 'startFinal' : 'startPractice');
    try {
      const scenarioData = await courseOps.generateInterviewScenario({
        discipline: params.discipline,
        jobTitle: params.jobTitle,
        jobDescription: params.jobDescription,
        difficulty: params.difficulty,
        learningOutcomes: params.learningOutcomes,
      });

      const runId = generateId();
      const newSessions = (scenarioData?.sessions || []).map((s, i) => ({
        sessionId: `session_${i}`,
        title: s.title,
        objective: s.objective,
        interviewerKeys: s.interviewerKeys || [],
        targetQuestionCount: s.targetQuestionCount || 5,
        state: i === 0 ? 'inProgress' : 'pending',
        messages: [],
        completedAt: null,
        sessionSummary: '',
      }));

      const newRun = {
        runId,
        mode,
        difficulty: params.difficulty,
        createdAt: Date.now(),
        scenario: scenarioData.scenario || {},
        interviewers: scenarioData.interviewers || [],
        sessions: newSessions,
        currentSessionIndex: 0,
        evaluation: null,
        coaching: null,
        completedAt: null,
        // When the learner acknowledged the author's final instructions (final runs only).
        ...(instructionsAcknowledgedAt ? { instructionsAcknowledgedAt } : {}),
      };

      const currentState = fullState || { practiceRuns: [], selectedPracticeRunId: null, finalRun: null };
      let updatedState;
      if (mode === 'final') {
        // Clear the practice selection so a reload restores the final, not an old practice run.
        updatedState = { ...currentState, finalRun: newRun, selectedPracticeRunId: null };
      } else {
        updatedState = { ...currentState, practiceRuns: [...(currentState.practiceRuns || []), newRun], selectedPracticeRunId: runId };
      }

      try {
        await courseOps.saveInterviewState(updatedState);
      } catch (err) {
        // Nothing is opened unless it was saved; a reload would otherwise lose the new run.
        console.error('Failed to save the new interview run:', err);
        setSaveFailure('start');
        return;
      }
      setSaveFailure(null);
      await courseOps.updateInterviewProgress({ state: 'inProgress', mode, sessionsCompleted: 0, totalSessions: newSessions.length }, { force: true });
      setFullState(updatedState);
      setRun(newRun);
    } finally {
      setBusyAction(null);
    }
  }

  // Completing is irreversible (it scores the run and, for the final, locks it), so confirm
  // first using the shared ConfirmDialog. This applies to both practice and final runs.
  function requestCompleteRun() {
    if (!run || busy) return;
    completeDialogRef.current?.showModal();
  }

  function confirmedCompleteRun() {
    completeDialogRef.current?.close();
    completeRun();
  }

  async function completeRun() {
    if (!run || busy) return;
    setBusyAction('completeRun');
    try {
      let evaluation = run.evaluation;
      const evaluatedSessions = sessionsForEvaluation(run.sessions, { includeInProgress: true });
      try {
        evaluation = await courseOps.getInterviewEvaluation(run.scenario, evaluatedSessions, run.interviewers, run.difficulty, run.evaluation);
      } catch {
        // fall back to existing evaluation
      }
      // A final ended before every session was done scores the unfinished sessions as 0.
      const completedRun = { ...run, evaluation: withInterviewCoverage(evaluation, run, evaluatedSessions), completedAt: Date.now() };
      // Completion only counts once it is saved; otherwise the learner presses Complete again.
      if (!(await persistRun(completedRun, { commitOnFailure: false }))) return;
      setRun(completedRun);
      const summary = summarizeInterviewRun(completedRun, completedRun.difficulty);
      await courseOps.updateInterviewProgress(
        { state: 'completed', mode: completedRun.mode, difficulty: completedRun.difficulty, startedAt: completedRun.createdAt ?? null, sessionsCompleted: summary.sessionsCompleted, totalSessions: summary.totalSessions, masteryScore: summary.score, pasteCount: summary.pasteCount, pastedWords: summary.pastedWords, responseWords: summary.responseWords, evaluation: completedRun.evaluation },
        { force: true },
      );
      selectTab('evaluation');
    } finally {
      setBusyAction(null);
    }
  }

  async function requestCoaching() {
    if (!run) return;
    setCoaching(true);
    try {
      const result = await courseOps.getInterviewCoaching(run.scenario, run.sessions, run.interviewers, run.difficulty, run.evaluation);
      const updatedRun = { ...run, coaching: result };
      setRun(updatedRun);
      await persistRun(updatedRun);
    } finally {
      setCoaching(false);
    }
  }

  // Shared by both the final-run entry and each practice-run entry in the history list -
  // selecting either just changes which run is being viewed/reviewed, it never starts or
  // restarts anything.
  function selectRun(target) {
    if (!target) return;
    const updatedState = target.mode === 'final' ? { ...(fullState || {}) } : { ...(fullState || {}), selectedPracticeRunId: target.runId };
    setFullState(updatedState);
    setRun(target);
    selectTab('scenario');
  }

  function renderRunHistory(containerClassName = 'w-full max-w-3xl rounded border border-blue-200 bg-blue-50 p-3') {
    if (!showRunHistory) return null;
    return (
      <div className={containerClassName}>
        <div className="space-y-2">
          {finalRun && (
            <button
              type="button"
              onClick={() => selectRun(finalRun)}
              className={`w-full rounded border px-3 py-2 text-left transition-colors ${run?.runId === finalRun.runId ? 'border-amber-500 bg-amber-600 text-white' : 'border-amber-200 bg-white text-amber-800 hover:bg-amber-50'}`}
            >
              <div className="flex items-center gap-1.5 text-sm font-medium">
                {finalRun.completedAt
                  ? <BadgeCheck size={14} className={run?.runId === finalRun.runId ? 'text-white shrink-0' : 'text-amber-600 shrink-0'} />
                  : <CircleDashed size={14} className={run?.runId === finalRun.runId ? 'text-amber-100 shrink-0' : 'text-amber-400 shrink-0'} />}
                Final: {finalRun.scenario?.title || finalRun.scenario?.company || 'Final interview'}
              </div>
              <div className={`mt-1 text-xs ${run?.runId === finalRun.runId ? 'text-amber-100' : 'text-gray-500'}`}>
                Started {formatRunDate(finalRun.createdAt)}
                {finalRun.completedAt && <> · Completed {formatRunDate(finalRun.completedAt)}</>}
              </div>
            </button>
          )}
          {practiceRuns.map((r, index) => {
            const isSelected = run?.runId === r.runId;
            const isCompleted = Boolean(r.completedAt);
            const title = r.scenario?.title || r.scenario?.company || `Practice run ${index + 1}`;
            return (
              <button key={r.runId} type="button" onClick={() => selectRun(r)} className={`w-full rounded border px-3 py-2 text-left transition-colors ${isSelected ? 'border-blue-500 bg-blue-600 text-white' : isCompleted ? 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100' : 'border-blue-200 bg-white text-blue-700 hover:bg-blue-100'}`}>
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  {isCompleted
                    ? <BadgeCheck size={14} className={isSelected ? 'text-white shrink-0' : 'text-blue-500 shrink-0'} />
                    : <CircleDashed size={14} className={isSelected ? 'text-blue-100 shrink-0' : 'text-blue-400 shrink-0'} />}
                  {title}
                </div>
                <div className={`mt-1 text-xs ${isSelected ? 'text-blue-100' : 'text-gray-500'}`}>
                  Started {formatRunDate(r.createdAt)}
                  {isCompleted && <> · Completed {formatRunDate(r.completedAt)}</>}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function renderActionButtons() {
    if (isPreview || !user) return null;

    if (!run) {
      if (finalCompleted) {
        return (
          <div className="not-prose mt-4 flex flex-col items-start gap-2">
            <p className="text-sm text-gray-600">The final assessment has been completed and cannot be retaken.</p>
          </div>
        );
      }
      return (
        <div className="not-prose mt-4 flex flex-col items-start gap-2">
          <p className="text-sm text-gray-600">
            {canPractice && canFinal
              ? 'Choose practice to explore freely or start the final assessment when you are ready.'
              : canPractice
                ? 'Start a practice interview to generate a unique scenario. You can repeat practice as many times as you like.'
                : 'Start the final interview. The scenario is locked once started.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {canStartPractice && (
              <button disabled={busy} onClick={() => requestStartRun('practice')} className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-60">
                {busyAction === 'startPractice' && <Spinner />}
                {busyAction === 'startPractice' ? 'Generating…' : 'Start practice interview'}
              </button>
            )}
            {canStartFinal && (
              <button disabled={busy} onClick={() => requestStartRun('final')} className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-60">
                {busyAction === 'startFinal' && <Spinner />}
                {busyAction === 'startFinal' ? 'Generating…' : 'Start final interview'}
              </button>
            )}
          </div>
        </div>
      );
    }

    if (runInProgress) {
      return (
        <div className="not-prose flex flex-wrap items-center justify-end gap-2">
          <div className="hidden sm:flex min-w-0 items-center gap-2 text-sm text-blue-700">
            <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold">In progress</span>
            <span className="text-xs text-blue-500">{locked ? 'Final interview' : 'Practice interview'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy} onClick={requestCompleteRun} className="inline-flex items-center gap-2 px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-60">
              {busyAction === 'completeRun' && <Spinner />}
              Complete assessment
            </button>
          </div>
        </div>
      );
    }

    if (runComplete) {
      return (
        <div className="not-prose flex flex-wrap items-center justify-end gap-2">
          <div className="hidden sm:flex items-center gap-2 text-sm text-blue-700">
            <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold">Complete</span>
          </div>
          {openRun && openRun.runId !== run.runId && (
            <button disabled={busy} onClick={() => selectRun(openRun)} className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-60">
              Resume {openRun.mode === 'final' ? 'final' : 'practice'} interview
            </button>
          )}
          {!locked && !finalCompleted && !openRun && (
            <div className="flex flex-wrap gap-2">
              {canStartPractice && (
                <button disabled={busy} onClick={() => requestStartRun('practice')} className="inline-flex items-center gap-2 px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-60">
                  {busyAction === 'startPractice' && <Spinner />}
                  {busyAction === 'startPractice' ? 'Generating…' : 'New practice run'}
                </button>
              )}
              {canStartFinal && (
                <button disabled={busy} onClick={() => requestStartRun('final')} className="inline-flex items-center gap-2 px-3 py-1 text-sm bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-60">
                  {busyAction === 'startFinal' && <Spinner />}
                  {busyAction === 'startFinal' ? 'Generating…' : 'Start final interview'}
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    return null;
  }

  function renderTabContent() {
    switch (safeActiveTab) {
      case 'overview':
        return (
          <div className="mt-4">
            {(isPreview || !user) && (
              <div className="not-prose mb-4 rounded border border-dashed border-gray-300 bg-gray-50 p-4 text-sm text-gray-600">
                When a learner begins, an interview scenario is generated from these parameters.
                {!user && (
                  <> <a href="/" className="font-semibold underline underline-offset-2 hover:text-gray-800">Login</a> to take this assessment.</>
                )}
              </div>
            )}
            <div className="not-prose mb-3 text-lg font-semibold text-gray-600">Description</div>
            {params.jobDescription && (
              <Markdown learningSession={learningSession} content={params.jobDescription} />
            )}
            <div className="not-prose mb-3 text-lg font-semibold text-gray-600">Outcomes</div>
            <Markdown learningSession={learningSession} content={params.learningOutcomes || '_Learning outcomes to be defined._'} />

            <div className="not-prose mt-6 mb-8">
              <div className="mb-3 text-lg font-semibold text-gray-600">Interviews</div>
              {showRunHistory && renderRunHistory()}
              {!isPreview && user && !isObserving && openRun && (
                <p className={`text-sm text-gray-600 ${showRunHistory ? 'mt-3' : ''}`}>
                  Finish your in-progress {openRun.mode === 'final' ? 'final' : 'practice'} interview with <strong>Complete assessment</strong> before starting another.
                </p>
              )}
              {!isPreview && user && !run && finalCompleted && (
                <div className={showRunHistory ? 'mt-3' : ''}>
                  <p className="text-sm text-gray-600">The final assessment has been completed and cannot be retaken.</p>
                </div>
              )}
              {!isPreview && user && !run && !finalCompleted && (
                <div className={showRunHistory ? 'mt-3' : ''}>
                  {!showRunHistory && (
                    <p className="mb-3 text-sm text-gray-600">
                      {canPractice && canFinal ? 'Choose practice to explore freely or start the final assessment when you are ready.' : canPractice ? 'Start a practice interview to generate a unique scenario. You can repeat practice as many times as you like.' : 'Start the final interview. The scenario is locked once started.'}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {canStartPractice && (
                      <button disabled={busy} onClick={() => requestStartRun('practice')} className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-60">
                        {busyAction === 'startPractice' && <Spinner />}
                        {busyAction === 'startPractice' ? 'Generating…' : 'Start practice interview'}
                      </button>
                    )}
                    {canStartFinal && (
                      <button disabled={busy} onClick={() => requestStartRun('final')} className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-60">
                        {busyAction === 'startFinal' && <Spinner />}
                        {busyAction === 'startFinal' ? 'Generating…' : 'Start final interview'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="not-prose pt-0">
              <div className="mb-3 text-lg font-semibold text-gray-600">How It Works</div>
              <div className="rounded-lg border border-blue-200 bg-blue-50 pb-4">
                <div className="px-4 pt-4 space-y-4">
                  <ol className="space-y-3 text-sm text-gray-700">
                    <li>
                      <strong>Start an interview.</strong>{' '}
                      {canPractice && canFinal
                        ? 'Choose practice to explore freely, or start the final assessment when you are ready.'
                        : canPractice
                          ? 'Click "Start practice interview" to generate a unique scenario and session schedule. You can start new practice runs as many times as you like.'
                          : 'Click "Start final interview" to begin. The scenario is locked once started and must be completed.'}
                    </li>
                    <li>
                      <strong>Read the Scenario tab.</strong> Review the company context, the role you are interviewing for, and your interview schedule. You will see who will be interviewing you and what each session is designed to assess.
                    </li>
                    <li>
                      <strong>Work through the Interview tab.</strong> Participate in each session. The AI interviewers will ask questions and follow up on your answers. The sidebar shows your progress through the schedule.
                      {canPractice && (
                        <span> In practice mode, the <strong>Coaching</strong> tab provides AI feedback, and you can view your <strong>Evaluation</strong> at any time.</span>
                      )}
                    </li>
                    <li>
                      <strong>Complete and review.</strong> Click "Complete assessment" when you are done. A final AI evaluation of your performance will appear on the Evaluation tab.
                    </li>
                  </ol>

                  {(canPractice || canFinal) && (
                    <div>
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Modes</div>
                      <div className="grid gap-1.5">
                        {canPractice && (
                          <div className="rounded border border-blue-200 bg-white px-3 py-2 text-sm">
                            <div className="mb-1 font-semibold text-blue-800">Practice</div>
                            <ul className="space-y-1 text-xs text-gray-600 list-disc list-inside">
                              <li>Finish each run with Complete assessment before starting another</li>
                              <li>Coaching tab available throughout</li>
                              <li>Evaluation can be viewed at any time</li>
                              <li>Repeat as many times as you like</li>
                            </ul>
                          </div>
                        )}
                        {canFinal && (
                          <div className="rounded border border-amber-200 bg-white px-3 py-2 text-sm">
                            <div className="mb-1 font-semibold text-amber-800">Final assessment</div>
                            <ul className="space-y-1 text-xs text-gray-600 list-disc list-inside">
                              <li>Scenario is locked once started</li>
                              <li>Cannot be cancelled</li>
                              <li>Coaching and mid-assessment evaluation are not available</li>
                              <li>Evaluation is generated on completion</li>
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Evaluation</div>
                    <div className="rounded border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 space-y-2">
                      <p>Your performance is measured in two areas, using evidence drawn from your interview conversations:</p>
                      <ul className="space-y-1 list-disc list-inside text-xs text-gray-600">
                        <li><strong>Competency (60%):</strong> role knowledge, problem solving, communication, and relevant experience.</li>
                        <li><strong>Disposition (40%):</strong> curiosity, collaboration, and demeanor.</li>
                      </ul>
                      <p className="text-xs text-gray-600">Each piece of evidence adds or removes points, moving each component through Beginning, Emerging, Developing, Proficient, and Exemplary. Higher difficulty needs more evidence. Your evaluation also includes a summary and a list of actions to improve your next interview.</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );

      case 'scenario':
        if (!run?.scenario) return <div className="mt-4 text-sm text-gray-500">Start an interview to generate the scenario.</div>;
        return (
          <div className="not-prose mt-4 space-y-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Company</div>
              <div className="text-sm font-semibold text-gray-800">{run.scenario.company || run.scenario.title}</div>
              {run.scenario.roleContext && <p className="mt-1 text-sm text-gray-700">{run.scenario.roleContext}</p>}
            </div>
            {run.scenario.description && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Context</div>
                <p className="text-sm text-gray-700">{run.scenario.description}</p>
              </div>
            )}
            {(run.interviewers || []).length > 0 && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Your interviewers</div>
                <div className="grid gap-1.5">
                  {run.interviewers.map((iv, i) => (
                    <div key={i} className="rounded border border-gray-200 bg-white px-3 py-2 text-sm">
                      <div className="font-semibold text-gray-800">{iv.name} <span className="font-normal text-gray-500">— {iv.role}</span></div>
                      {iv.objectives && <div className="text-xs text-gray-500 mt-0.5">Evaluating: {iv.objectives}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {(run.sessions || []).length > 0 && (
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Session schedule</div>
                <div className="grid gap-1.5">
                  {run.sessions.map((s, i) => {
                    const sessionIvs = (run.interviewers || []).filter((iv) => (s.interviewerKeys || []).includes(iv.key));
                    return (
                      <div key={i} className="rounded border border-gray-200 bg-white px-3 py-2 text-sm">
                        <div className="flex items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-bold text-gray-600">{i + 1}</span>
                          <span className="font-semibold text-gray-800">{s.title}</span>
                        </div>
                        {s.objective && <div className="text-xs text-gray-500 mt-0.5 ml-7">{s.objective}</div>}
                        {sessionIvs.length > 0 && <div className="text-xs text-gray-400 mt-0.5 ml-7">With: {sessionIvs.map((iv) => iv.name).join(', ')}</div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );

      case 'interview':
        return null; // rendered outside scroll container below

      case 'coaching':
        return (
          <div className="mt-4">
            <CoachPanel coaching={run?.coaching} onRequest={requestCoaching} busy={coaching} readOnly={!run} />
          </div>
        );

      case 'evaluation':
        if (!run?.evaluation) return <div className="mt-4 text-sm text-gray-500">Complete at least one session to see an evaluation.</div>;
        return (
          <div className="mt-4">
            <InterviewEvaluation
              evaluation={run.evaluation}
              difficulty={run.difficulty || params.difficulty}
              completedAt={run.completedAt}
              elapsedSeconds={run.completedAt && run.createdAt && run.completedAt >= run.createdAt ? Math.round((run.completedAt - run.createdAt) / 1000) : null}
              pastes={isStaffViewer ? summarizeRunPastes(run) : null}
            />
          </div>
        );

      case 'review':
        if (!canReview) return null;
        return (
          <div className="mt-4">
            <InterviewEvaluationReview
              courseOps={courseOps}
              courseId={courseId}
              topicId={topicId}
              difficulty={params.difficulty}
              onObserve={canObserveFromReview ? observeLearnerFromReview : null}
            />
          </div>
        );

      default:
        return null;
    }
  }

  if (loadingState) return null;

  if (loadError) {
    return (
      <div className="not-prose p-4">
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="m-0">Your interview couldn't be loaded. Your work is safe — try again in a moment.</p>
          <button type="button" onClick={() => setLoadAttempt((n) => n + 1)} className="mt-3 rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700">Try again</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full min-h-0 overflow-hidden">
      <div className="px-4 pt-4 shrink-0">
        <div className="not-prose flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-gray-200">
          <h1 className="text-2xl font-semibold text-gray-900 m-0">{params.title || learningSession?.topic?.title || 'Interview Assessment'}</h1>
          {(runInProgress || runComplete) && renderActionButtons()}
        </div>
        {saveFailure && (
          <div role="alert" className="not-prose mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>
              {saveFailure === 'start'
                ? "Couldn't start the interview. Check your connection and try again."
                : saveFailure === 'complete'
                  ? "Couldn't complete the assessment. Check your connection and press Complete assessment again."
                  : "Couldn't save your latest work. Check your connection — it will be saved with your next action, or try again now."}
            </span>
            {saveFailure === 'save' && (
              <button type="button" disabled={retryingSave} onClick={retrySave} className="inline-flex items-center gap-2 rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
                {retryingSave && <Spinner />}
                Try again
              </button>
            )}
          </div>
        )}
        {tabs.length > 1 && <Tabs tabs={tabs} active={safeActiveTab} onChange={selectTab} variant="scroll" />}
      </div>

      {safeActiveTab === 'interview' ? (
        <div className="flex-1 min-h-0 overflow-hidden px-4 pb-4">
          <InterviewWorkspace
            courseOps={courseOps}
            learningSession={learningSession}
            user={user}
            params={params}
            run={run}
            setRun={setRun}
            persistRun={persistRun}
            onStartRun={requestStartRun}
            busyAction={busyAction}
            setActiveTab={selectTab}
            finalCompleted={finalCompleted}
            canStartFinal={canStartFinal}
            canStartPractice={canStartPractice}
          />
        </div>
      ) : (
        <div className="flex-1 mt-4 min-h-0 overflow-auto [scrollbar-gutter:stable]">
          <div className="markdown-body px-4 pb-4">{renderTabContent()}</div>
        </div>
      )}

      {finalInstructions && (
        <FinalInstructionsDialog
          dialogRef={finalInstructionsDialogRef}
          instructions={finalInstructions}
          learningSession={learningSession}
          onAcknowledge={() => startRun('final', { instructionsAcknowledgedAt: Date.now() })}
        />
      )}

      <ConfirmDialog
        dialogRef={completeDialogRef}
        title="Complete assessment"
        confirmed={confirmedCompleteRun}
        confirmButtonText="Complete"
        danger={Boolean(locked && completionGap.unfinished)}
        message={
          locked
            ? `${completionGap.unfinished ? `You have not finished ${completionGap.unfinished} of the ${completionGap.total} interview sessions. Your score will be scaled by the sessions you completed, which will significantly lower it. ` : ''}Are you sure you want to complete the final assessment? Your work will be scored and locked, and you will not be able to make further changes.`
            : 'Are you sure you want to complete this practice assessment? A final evaluation will be generated for this run.'
        }
      />
    </div>
  );
}
