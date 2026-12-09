import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatDraftKey, readChatDraft, writeChatDraft, clearChatDraft } from './chatDraft.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map,
  };
}

test('chatDraftKey scopes by enrollment, topic, and optional scope', () => {
  assert.equal(chatDraftKey({ enrollmentId: 'e1', topicId: 't1' }), 'masteryls:chatDraft:e1:t1');
  assert.equal(chatDraftKey({ enrollmentId: 'e1', topicId: 't1', scope: 'run-9' }), 'masteryls:chatDraft:e1:t1:run-9');
  assert.equal(chatDraftKey({ topicId: 't1' }), null);
  assert.equal(chatDraftKey({ enrollmentId: 'e1' }), null);
  assert.equal(chatDraftKey(), null);
});

test('write then read round-trips text and paste count', () => {
  const storage = memoryStorage();
  writeChatDraft(storage, 'k', { text: 'half an answer', pasteCount: 2, pastedWords: 3 });
  assert.deepEqual(readChatDraft(storage, 'k'), { text: 'half an answer', pasteCount: 2, pastedWords: 3 });
});

test('drafts saved before pastedWords existed read it as 0', () => {
  const storage = memoryStorage();
  storage.setItem('k', JSON.stringify({ text: 'older draft', pasteCount: 1 }));
  assert.deepEqual(readChatDraft(storage, 'k'), { text: 'older draft', pasteCount: 1, pastedWords: 0 });
});

test('writing empty text removes the draft', () => {
  const storage = memoryStorage();
  writeChatDraft(storage, 'k', { text: 'x' });
  writeChatDraft(storage, 'k', { text: '   ' });
  assert.equal(storage.map.has('k'), false);
  assert.equal(readChatDraft(storage, 'k'), null);
});

test('clear removes and reads tolerate bad data or missing storage', () => {
  const storage = memoryStorage();
  writeChatDraft(storage, 'k', { text: 'x' });
  clearChatDraft(storage, 'k');
  assert.equal(readChatDraft(storage, 'k'), null);
  storage.setItem('bad', '{not json');
  assert.equal(readChatDraft(storage, 'bad'), null);
  assert.equal(readChatDraft(null, 'k'), null);
  assert.equal(readChatDraft(storage, null), null);
  writeChatDraft(null, 'k', { text: 'x' }); // no throw
});

test('storage that throws is swallowed', () => {
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(readChatDraft(throwing, 'k'), null);
  writeChatDraft(throwing, 'k', { text: 'x' });
  clearChatDraft(throwing, 'k');
});
