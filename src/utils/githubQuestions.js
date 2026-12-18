// Pure helpers for the `github-questions` interaction: a learner submits a repository, answers
// AI-written questions about their own code, and the answers are graded (see the githubgrade edge
// function's `questions` / `answers` modes). The interaction's saved state is its latest quizSubmit
// row: `state: 'answering'` (questions generated, not yet graded) or `state: 'graded'`.
import { countWords, messagePasteFields } from './pasteStats.js';
import { unescapeDoubleEscapedText } from './escapedMarkdown.js';

export const DEFAULT_QUESTION_COUNT = 3;

export function questionCountFrom(meta) {
  const n = Math.round(Number(meta?.questionCount));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10) : DEFAULT_QUESTION_COUNT;
}

// null = unlimited attempts.
export function maxAttemptsFrom(meta) {
  const n = Math.round(Number(meta?.maxAttempts));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function attemptsUsed(details) {
  return Math.max(0, Number(details?.attempt) || 0);
}

// A new attempt can start unless the author's limit is used up. An unanswered attempt counts as used.
export function canStartAttempt(details, maxAttempts) {
  return maxAttempts === null || attemptsUsed(details) < maxAttempts;
}

export function attemptLabel(details, maxAttempts) {
  const used = attemptsUsed(details);
  if (maxAttempts === null) return used > 0 ? `Attempt ${used}` : '';
  if (used >= maxAttempts) return `All ${maxAttempts} attempt${maxAttempts === 1 ? '' : 's'} used`;
  return `${used} of ${maxAttempts} attempt${maxAttempts === 1 ? '' : 's'} used`;
}

// Every question asked on earlier attempts, so a new attempt asks different ones.
export function askedQuestions(details) {
  const earlier = Array.isArray(details?.askedQuestions) ? details.askedQuestions : [];
  const current = Array.isArray(details?.questions) ? details.questions.map((q) => q?.question).filter(Boolean) : [];
  return [...new Set([...earlier, ...current])].slice(-30);
}

// The answers as stored on the graded row (with each answer's staff-only paste tally) plus run totals.
export function answerRecords(drafts, questionCount) {
  const answers = [];
  for (let i = 0; i < questionCount; i += 1) {
    const draft = drafts?.[i] || {};
    const text = String(draft.text || '');
    answers.push({ text, ...messagePasteFields(draft, text) });
  }
  const totals = answers.reduce(
    (sum, a) => ({ pasteCount: sum.pasteCount + (a.pasteCount || 0), pastedWords: sum.pastedWords + (a.pastedWords || 0), responseWords: sum.responseWords + countWords(a.text) }),
    { pasteCount: 0, pastedWords: 0, responseWords: 0 },
  );
  return { answers, ...totals };
}

export function allAnswered(drafts, questionCount) {
  for (let i = 0; i < questionCount; i += 1) {
    if (!String(drafts?.[i]?.text || '').trim()) return false;
  }
  return questionCount > 0;
}

// Unsent answers are kept in browser storage per attempt, so a reload doesn't lose them.
export function answerDraftKey({ enrollmentId, interactionId, commitSha, attempt }) {
  if (!enrollmentId || !interactionId || !commitSha) return null;
  return `masteryls:githubAnswers:${enrollmentId}:${interactionId}:${commitSha}:${attempt || 0}`;
}

export function readAnswerDrafts(storage, key) {
  if (!storage || !key) return [];
  try {
    const parsed = JSON.parse(storage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.map((d) => ({ text: String(d?.text || ''), pasteCount: Math.max(0, Number(d?.pasteCount) || 0), pastedWords: Math.max(0, Number(d?.pastedWords) || 0) })) : [];
  } catch {
    return [];
  }
}

export function writeAnswerDrafts(storage, key, drafts) {
  if (!storage || !key) return;
  try {
    if (!drafts.some((d) => String(d?.text || '').trim())) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(drafts));
  } catch {
    // storage full or unavailable: the answers stay on screen
  }
}

export function clearAnswerDrafts(storage, key) {
  if (!storage || !key) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

export function shortSha(sha) {
  return String(sha || '').slice(0, 7);
}

// Graded attempts of a GitHub interaction (github-submission or github-questions) from its
// quizSubmit rows, newest first. A github-questions row that only holds generated questions
// (`state: 'answering'`) isn't an attempt yet. Attempts are numbered in the order they were made.
export function gradedGithubAttempts(rows) {
  const graded = (Array.isArray(rows) ? rows : []).filter((row) => row?.details?.feedback && row.details.state !== 'answering').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return graded.map((row, index) => ({ id: row.id, createdAt: row.createdAt, number: Number(row.details.attempt) || index + 1, details: row.details })).reverse();
}

export function attemptOptionLabel(attempt, { latest = false } = {}) {
  const parts = [`Attempt ${attempt.number}`];
  const date = attempt.createdAt ? new Date(attempt.createdAt) : null;
  if (date && !Number.isNaN(date.getTime())) parts.push(date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  const score = Number(attempt.details?.percentCorrect);
  if (Number.isFinite(score)) parts.push(`${Math.round(score)}`);
  return `${parts.join(' · ')}${latest ? ' (latest)' : ''}`;
}

// ---- Staff-only integrity signals while answering: leaving the page and time taken.
// A "leave" is one stretch where the page was hidden or the browser window lost focus. The tally
// lives in browser storage beside the drafts so a reload (itself a leave) doesn't reset it.

export function emptyFocusTally() {
  return { leaveCount: 0, awaySeconds: 0, awayStartedAt: null };
}

export function focusTallyKey(draftKey) {
  return draftKey ? `${draftKey}:focus` : null;
}

export function readFocusTally(storage, key) {
  if (!storage || !key) return emptyFocusTally();
  try {
    const parsed = JSON.parse(storage.getItem(key) || 'null');
    if (!parsed) return emptyFocusTally();
    return { leaveCount: Math.max(0, Number(parsed.leaveCount) || 0), awaySeconds: Math.max(0, Number(parsed.awaySeconds) || 0), awayStartedAt: Number(parsed.awayStartedAt) || null };
  } catch {
    return emptyFocusTally();
  }
}

export function writeFocusTally(storage, key, tally) {
  if (!storage || !key) return;
  try {
    storage.setItem(key, JSON.stringify(tally));
  } catch {
    // storage unavailable: the tally still counts in memory
  }
}

// The learner left: count it once, however many blur/hidden events fire for the same stretch.
export function startAway(tally, now) {
  if (tally.awayStartedAt) return tally;
  return { ...tally, leaveCount: tally.leaveCount + 1, awayStartedAt: now };
}

// The learner came back: add the time away.
export function endAway(tally, now) {
  if (!tally.awayStartedAt) return tally;
  return { ...tally, awaySeconds: tally.awaySeconds + Math.max(0, Math.round((now - tally.awayStartedAt) / 1000)), awayStartedAt: null };
}

// The fields stored on the graded row: leaving-the-page totals and how long the attempt took
// (questions generated → answers submitted). Unknown values are omitted.
export function attemptIntegrityFields(tally, { generatedAt, submittedAt }) {
  const closed = endAway(tally || emptyFocusTally(), submittedAt);
  const fields = { leftPageCount: closed.leaveCount, awaySeconds: closed.awaySeconds, submittedAt: new Date(submittedAt).toISOString() };
  const started = generatedAt ? Date.parse(generatedAt) : NaN;
  if (Number.isFinite(started) && submittedAt >= started) fields.elapsedSeconds = Math.round((submittedAt - started) / 1000);
  return fields;
}

// The graded report for a github-questions attempt: the summary, then each question with its file,
// the code it was about, the learner's answer, and the feedback. Built once when the answers are
// graded and saved as the attempt's `feedback` (shown to the learner and staff, and sent to Canvas).
export function formatGithubQuestionsReport({ summary = '', questions = [], answers = [], results = [] }) {
  const parts = [];
  const lead = unescapeDoubleEscapedText(String(summary || '').trim());
  if (lead) parts.push(`#### Summary\n${lead}`);
  questions.forEach((q, i) => {
    const r = results[i] || { score: 0, feedback: '' };
    const text = String(typeof answers[i] === 'string' ? answers[i] : answers[i]?.text || '').trim();
    const quoted = text ? text.split('\n').map((line) => `> ${line}`).join('\n') : '> _(no answer)_';
    const code = q.excerpt ? `\n\n${fencedCode(q.excerpt, q.file)}` : '';
    parts.push(`#### Question ${i + 1} · ${r.score}/100\n${q.question}${q.file ? `\n\n\`${q.file}\`` : ''}${code}\n\n${quoted}\n\n${unescapeDoubleEscapedText(String(r.feedback || ''))}`.trim());
  });
  return parts.join('\n\n');
}

// A Markdown code block for an excerpt. The fence is longer than any backtick run inside it, so
// excerpts from Markdown files (which contain ``` themselves) can't break out of the block.
export function fencedCode(code, file = '') {
  const text = String(code ?? '').replace(/\s+$/, '');
  const longestRun = Math.max(0, ...(text.match(/`+/g) || []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  const ext = String(file || '').split('.').pop();
  const lang = /^[a-z0-9]+$/i.test(ext || '') && ext !== file ? ext.toLowerCase() : '';
  return `${fence}${lang}\n${text}\n${fence}`;
}

// One learner's attempts at a GitHub interaction for the staff review, newest first. A
// github-questions attempt writes two rows (questions generated, then graded), so older
// `answering` rows are dropped; the newest row is kept even when it's still being answered.
export function learnerAttemptRows(rows, userId) {
  const mine = (Array.isArray(rows) ? rows : []).filter((row) => row?.userId === userId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const kept = mine.filter((row, index) => index === 0 || row.details?.state !== 'answering');
  const total = kept.length;
  return kept.map((row, index) => ({ row, number: Number(row.details?.attempt) || total - index }));
}
