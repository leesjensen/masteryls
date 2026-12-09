// Pure helpers for persisting an unsent chat message (interview / DRA ChatPanel) in browser storage,
// so a learner's in-progress response survives switching tabs (which unmounts the chat), a reload,
// or closing the browser. The draft is cleared once the message is sent or the box is emptied.

const PREFIX = 'masteryls:chatDraft:';

/**
 * Builds the storage key for a chat draft, or null when there isn't enough identity to scope it
 * (no enrollment/topic). `scope` distinguishes chats within one topic (e.g. an interview run id).
 */
export function chatDraftKey({ enrollmentId, topicId, scope = '' } = {}) {
  if (!enrollmentId || !topicId) return null;
  return `${PREFIX}${enrollmentId}:${topicId}${scope ? `:${scope}` : ''}`;
}

/** Reads a saved draft → `{ text, pasteCount, pastedWords }`, or null when absent/unreadable. Never throws. */
export function readChatDraft(storage, key) {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const text = typeof parsed?.text === 'string' ? parsed.text : '';
    if (!text) return null;
    return { text, pasteCount: Math.max(0, Number(parsed.pasteCount) || 0), pastedWords: Math.max(0, Number(parsed.pastedWords) || 0) };
  } catch {
    return null;
  }
}

/** Saves a draft; an empty/whitespace-only text removes it instead. Never throws. */
export function writeChatDraft(storage, key, { text = '', pasteCount = 0, pastedWords = 0 } = {}) {
  if (!storage || !key) return;
  try {
    if (!String(text).trim()) {
      storage.removeItem(key);
      return;
    }
    storage.setItem(key, JSON.stringify({ text: String(text), pasteCount: Math.max(0, Number(pasteCount) || 0), pastedWords: Math.max(0, Number(pastedWords) || 0), savedAt: new Date().toISOString() }));
  } catch {
    // Storage unavailable (private mode, quota) — the draft simply isn't persisted.
  }
}

/** Removes a saved draft. Never throws. */
export function clearChatDraft(storage, key) {
  if (!storage || !key) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

/** The browser's localStorage, or null where it's unavailable (SSR/tests/blocked). */
export function browserDraftStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
