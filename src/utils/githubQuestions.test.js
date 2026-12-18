import test from 'node:test';
import assert from 'node:assert/strict';
import { questionCountFrom, maxAttemptsFrom, canStartAttempt, attemptLabel, askedQuestions, answerRecords, allAnswered, answerDraftKey, readAnswerDrafts, writeAnswerDrafts, clearAnswerDrafts, shortSha } from './githubQuestions.js';

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}

test('questionCount defaults to 3 and caps at 10; maxAttempts is unlimited unless set', () => {
  assert.equal(questionCountFrom({}), 3);
  assert.equal(questionCountFrom({ questionCount: '5' }), 5);
  assert.equal(questionCountFrom({ questionCount: 40 }), 10);
  assert.equal(maxAttemptsFrom({}), null);
  assert.equal(maxAttemptsFrom({ maxAttempts: 2 }), 2);
  assert.equal(maxAttemptsFrom({ maxAttempts: 0 }), null);
});

test('attempts: a new attempt is allowed until the limit is used', () => {
  assert.equal(canStartAttempt(null, null), true);
  assert.equal(canStartAttempt({ attempt: 9 }, null), true);
  assert.equal(canStartAttempt({ attempt: 1 }, 2), true);
  assert.equal(canStartAttempt({ attempt: 2 }, 2), false);
  assert.equal(attemptLabel({ attempt: 1 }, 2), '1 of 2 attempts used');
  assert.equal(attemptLabel({ attempt: 2 }, 2), 'All 2 attempts used');
  assert.equal(attemptLabel({ attempt: 3 }, null), 'Attempt 3');
  assert.equal(attemptLabel(null, null), '');
});

test('askedQuestions collects earlier and current questions without repeats', () => {
  assert.deepEqual(askedQuestions({ askedQuestions: ['A?'], questions: [{ question: 'B?' }, { question: 'A?' }] }), ['A?', 'B?']);
  assert.deepEqual(askedQuestions(null), []);
});

test('answerRecords stores each answer with its paste tally and totals the run', () => {
  const { answers, pasteCount, pastedWords, responseWords } = answerRecords([{ text: 'one two three', pasteCount: 1, pastedWords: 9 }, { text: 'four' }], 3);
  assert.deepEqual(answers, [{ text: 'one two three', pasteCount: 1, pastedWords: 3 }, { text: 'four' }, { text: '' }]); // pasted words capped at the answer
  assert.deepEqual([pasteCount, pastedWords, responseWords], [1, 3, 4]);
  assert.equal(allAnswered([{ text: 'a' }, { text: ' ' }], 2), false);
  assert.equal(allAnswered([{ text: 'a' }, { text: 'b' }], 2), true);
});

test('answer drafts round-trip through storage and clear when empty', () => {
  const storage = memoryStorage();
  const key = answerDraftKey({ enrollmentId: 'e', interactionId: 'i', commitSha: 'abc', attempt: 2 });
  assert.equal(key, 'masteryls:githubAnswers:e:i:abc:2');
  assert.equal(answerDraftKey({ enrollmentId: 'e', interactionId: 'i' }), null);
  writeAnswerDrafts(storage, key, [{ text: 'hi', pasteCount: 1, pastedWords: 1 }]);
  assert.deepEqual(readAnswerDrafts(storage, key), [{ text: 'hi', pasteCount: 1, pastedWords: 1 }]);
  writeAnswerDrafts(storage, key, [{ text: '  ' }]);
  assert.equal(storage.map.size, 0);
  storage.setItem(key, 'not json');
  assert.deepEqual(readAnswerDrafts(storage, key), []);
  clearAnswerDrafts(storage, key);
  assert.equal(shortSha('0123456789abcdef'), '0123456');
});

test('gradedGithubAttempts lists graded attempts newest first and skips unanswered question sets', async () => {
  const { gradedGithubAttempts, attemptOptionLabel } = await import('./githubQuestions.js');
  const rows = [
    { id: 'c', createdAt: '2026-01-03T00:00:00Z', details: { state: 'answering', attempt: 3, percentCorrect: 70 } },
    { id: 'b', createdAt: '2026-01-02T00:00:00Z', details: { state: 'graded', attempt: 2, percentCorrect: 70, feedback: 'two' } },
    { id: 'a', createdAt: '2026-01-01T00:00:00Z', details: { state: 'graded', attempt: 1, percentCorrect: 40, feedback: 'one' } },
    { id: 's', createdAt: '2026-01-01T12:00:00Z', details: { percentCorrect: 0 } }, // no feedback: not an attempt
  ];
  const attempts = gradedGithubAttempts(rows);
  assert.deepEqual(attempts.map((a) => [a.id, a.number]), [['b', 2], ['a', 1]]);
  // github-submission rows have no attempt number: they are numbered in order.
  assert.deepEqual(gradedGithubAttempts([{ id: 'y', createdAt: '2026-02-02', details: { feedback: 'y' } }, { id: 'x', createdAt: '2026-02-01', details: { feedback: 'x' } }]).map((a) => a.number), [2, 1]);
  assert.match(attemptOptionLabel(attempts[0], { latest: true }), /^Attempt 2 · .+ · 70 \(latest\)$/);
  assert.deepEqual(gradedGithubAttempts(null), []);
});

test('leaving the page is counted once per stretch away, with the time away', async () => {
  const { emptyFocusTally, startAway, endAway, focusTallyKey, readFocusTally, writeFocusTally, attemptIntegrityFields } = await import('./githubQuestions.js');
  let tally = emptyFocusTally();
  tally = startAway(tally, 1000);
  tally = startAway(tally, 2000); // blur and hidden for the same leave
  tally = endAway(tally, 31000);
  tally = endAway(tally, 40000); // focus and visible for the same return
  assert.deepEqual(tally, { leaveCount: 1, awaySeconds: 30, awayStartedAt: null });

  const storage = memoryStorage();
  const key = focusTallyKey('masteryls:githubAnswers:e:i:abc:1');
  assert.equal(key, 'masteryls:githubAnswers:e:i:abc:1:focus');
  assert.equal(focusTallyKey(null), null);
  writeFocusTally(storage, key, startAway(tally, 50000));
  assert.deepEqual(readFocusTally(storage, key), { leaveCount: 2, awaySeconds: 30, awayStartedAt: 50000 });
  storage.setItem(key, '{bad');
  assert.deepEqual(readFocusTally(storage, key), emptyFocusTally());

  // Submitting while away (e.g. after a reload) closes the open stretch; time taken comes from generatedAt.
  const generatedAt = new Date(0).toISOString();
  assert.deepEqual(attemptIntegrityFields({ leaveCount: 2, awaySeconds: 30, awayStartedAt: 590000 }, { generatedAt, submittedAt: 600000 }), { leftPageCount: 2, awaySeconds: 40, submittedAt: new Date(600000).toISOString(), elapsedSeconds: 600 });
  assert.equal(attemptIntegrityFields(null, { generatedAt: undefined, submittedAt: 5000 }).elapsedSeconds, undefined);
});

test('formatGithubQuestionsReport shows each question with its code, the answer, and the feedback', async () => {
  const { formatGithubQuestionsReport, fencedCode } = await import('./githubQuestions.js');
  const report = formatGithubQuestionsReport({
    summary: 'Nice.',
    questions: [{ question: 'Why?', file: 'index.html', excerpt: '<menu></menu>' }, { question: 'How?', file: '', excerpt: '' }],
    answers: [{ text: 'Because.\nReally.', pasteCount: 1 }, { text: '' }],
    results: [{ score: 85, feedback: 'Line one.\\nLine two.' }, { score: 0, feedback: 'Blank.' }],
  });
  assert.equal(report, '#### Summary\nNice.\n\n#### Question 1 · 85/100\nWhy?\n\n`index.html`\n\n```html\n<menu></menu>\n```\n\n> Because.\n> Really.\n\nLine one.\nLine two.\n\n#### Question 2 · 0/100\nHow?\n\n> _(no answer)_\n\nBlank.');
  // An excerpt containing a fence gets a longer one; files without an extension get no language.
  assert.equal(fencedCode('a ``` b', 'x.md'), '````md\na ``` b\n````');
  assert.equal(fencedCode('all:', 'Makefile'), '```\nall:\n```');
});

test('learnerAttemptRows lists one learner’s attempts newest first, keeping only an in-progress newest row', async () => {
  const { learnerAttemptRows } = await import('./githubQuestions.js');
  const rows = [
    { id: 'a1q', userId: 'u', createdAt: '2026-01-01T00:00:00Z', details: { state: 'answering', attempt: 1 } },
    { id: 'a1g', userId: 'u', createdAt: '2026-01-01T00:10:00Z', details: { state: 'graded', attempt: 1 } },
    { id: 'a2q', userId: 'u', createdAt: '2026-01-02T00:00:00Z', details: { state: 'answering', attempt: 2 } },
    { id: 'other', userId: 'v', createdAt: '2026-01-03T00:00:00Z', details: { state: 'graded', attempt: 1 } },
  ];
  assert.deepEqual(learnerAttemptRows(rows, 'u').map((a) => [a.row.id, a.number]), [['a2q', 2], ['a1g', 1]]);
  // github-submission rows have no attempt number: numbered oldest = 1.
  assert.deepEqual(learnerAttemptRows([{ id: 'x', userId: 'u', createdAt: '2026-01-01', details: {} }, { id: 'y', userId: 'u', createdAt: '2026-01-02', details: {} }], 'u').map((a) => [a.row.id, a.number]), [['y', 2], ['x', 1]]);
});
