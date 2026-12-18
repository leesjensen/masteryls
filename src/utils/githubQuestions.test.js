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
