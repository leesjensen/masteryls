// Pure helpers for the overseer-only paste-tracking signal on chat assessments (interview + DRA).
// ChatPanel tallies paste events and the words they inserted while a message is composed; these
// helpers turn that tally into the fields stored on the user message and roll them up per run.

/** Number of whitespace-separated words in a string. */
export function countWords(text) {
  const trimmed = String(text ?? '').trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/**
 * The paste fields to stamp onto a sent user message, given ChatPanel's `{ pasteCount, pastedWords }`
 * tally and the text actually sent. Pasted words are capped at the message's word count (text can be
 * pasted then deleted before sending). Returns {} when there was no paste, so the field is omitted.
 */
export function messagePasteFields(meta, text) {
  const pasteCount = Math.max(0, Number(meta?.pasteCount) || 0);
  if (pasteCount === 0) return {};
  const pastedWords = Math.min(Math.max(0, Number(meta?.pastedWords) || 0), countWords(text));
  return { pasteCount, ...(pastedWords > 0 ? { pastedWords } : {}) };
}

/**
 * Totals paste activity across a list of chat messages (only the learner's `user` messages count):
 * `{ pasteCount, pastedWords, responseWords }`, where responseWords is everything the learner sent.
 */
export function summarizeMessagePastes(messages) {
  const totals = { pasteCount: 0, pastedWords: 0, responseWords: 0 };
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message?.role !== 'user') continue;
    totals.pasteCount += Number(message.pasteCount) || 0;
    totals.pastedWords += Number(message.pastedWords) || 0;
    totals.responseWords += countWords(message.text);
  }
  return totals;
}

/** "120 of 400 words" style share, or '' when there were no pasted words to report. */
export function pastedWordsLabel(pastedWords, responseWords) {
  const pasted = Number(pastedWords) || 0;
  if (pasted <= 0) return '';
  const total = Number(responseWords) || 0;
  const unit = (n) => `word${n === 1 ? '' : 's'}`;
  return total > 0 ? `${pasted} of ${total} ${unit(total)}` : `${pasted} ${unit(pasted)}`;
}
