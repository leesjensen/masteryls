import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countWords, messagePasteFields, summarizeMessagePastes, pastedWordsLabel } from './pasteStats.js';

test('countWords counts whitespace-separated words', () => {
  assert.equal(countWords('  one two\nthree\tfour  '), 4);
  assert.equal(countWords(''), 0);
  assert.equal(countWords(null), 0);
});

test('messagePasteFields omits fields when nothing was pasted', () => {
  assert.deepEqual(messagePasteFields({ pasteCount: 0, pastedWords: 5 }, 'a b c'), {});
  assert.deepEqual(messagePasteFields(undefined, 'a b c'), {});
});

test('messagePasteFields caps pasted words at the sent message length', () => {
  assert.deepEqual(messagePasteFields({ pasteCount: 2, pastedWords: 3 }, 'one two three four'), { pasteCount: 2, pastedWords: 3 });
  // Pasted 50 words, deleted most before sending.
  assert.deepEqual(messagePasteFields({ pasteCount: 1, pastedWords: 50 }, 'just two'), { pasteCount: 1, pastedWords: 2 });
  // A paste of only whitespace counts as a paste but no words.
  assert.deepEqual(messagePasteFields({ pasteCount: 1, pastedWords: 0 }, 'typed'), { pasteCount: 1 });
});

test('summarizeMessagePastes totals only user messages', () => {
  const totals = summarizeMessagePastes([
    { role: 'user', text: 'one two three', pasteCount: 1, pastedWords: 2 },
    { role: 'model', text: 'a b c d e', pasteCount: 9, pastedWords: 9 },
    { role: 'user', text: 'four five' },
  ]);
  assert.deepEqual(totals, { pasteCount: 1, pastedWords: 2, responseWords: 5 });
  assert.deepEqual(summarizeMessagePastes(undefined), { pasteCount: 0, pastedWords: 0, responseWords: 0 });
});

test('pastedWordsLabel formats the share', () => {
  assert.equal(pastedWordsLabel(120, 400), '120 of 400 words');
  assert.equal(pastedWordsLabel(1, 0), '1 word');
  assert.equal(pastedWordsLabel(0, 400), '');
  assert.equal(pastedWordsLabel(null, null), '');
});
