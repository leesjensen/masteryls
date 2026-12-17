import React from 'react';
import { ClipboardPaste } from 'lucide-react';
import Markdown from '../Markdown';
import { browserDraftStorage, clearChatDraft, readChatDraft, writeChatDraft } from '../../utils/chatDraft';
import { countWords, pastedWordsLabel } from '../../utils/pasteStats';

export default function ChatPanel({
  messages = [],
  onSend,
  learningSession,
  sending = false,
  readOnly = false,
  placeholder = 'Type a message…',
  emptyText = 'No messages yet.',
  banner = null,
  onInputChange,
  footer = null,
  // Optional storage key (see utils/chatDraft.chatDraftKey). When set, the unsent message is kept in
  // localStorage so it survives the panel unmounting (tab switches), reloads, and closing the browser.
  draftKey = null,
  // When false, Enter inserts a newline and only the Send button (or Ctrl/Cmd+Enter) sends, so a stray
  // Enter can't submit a half-written answer. The interview uses this; DRA keeps Enter-to-send.
  sendOnEnter = true,
}) {
  // Never persist/restore while a staff member is observing — the draft belongs to the learner's browser.
  const persistKey = learningSession?.observeMode ? null : draftKey;
  const [input, setInput] = React.useState(() => readChatDraft(browserDraftStorage(), persistKey)?.text || '');
  const inputRef = React.useRef(null);
  const messageListRef = React.useRef(null);
  // Tally paste events (and the words they inserted) that compose the current message. Threaded to
  // onSend as `{ pasteCount, pastedWords }` so the stored message can be annotated — the learner never sees this, but a staff member observing the
  // topic does (revealPaste below). Reset after each send and when the box is emptied.
  const pasteRef = React.useRef(pasteTallyFrom(readChatDraft(browserDraftStorage(), persistKey)));
  const onInputChangeRef = React.useRef(onInputChange);
  onInputChangeRef.current = onInputChange;

  // Load the draft for the current key: on mount (so the parent learns the restored text) and when the
  // key changes (e.g. a new interview run). The first render already seeded state from storage.
  const loadedKeyRef = React.useRef(undefined);
  React.useEffect(() => {
    const isFirstLoad = loadedKeyRef.current === undefined;
    if (!isFirstLoad && loadedKeyRef.current === persistKey) return;
    loadedKeyRef.current = persistKey;
    const draft = readChatDraft(browserDraftStorage(), persistKey);
    if (isFirstLoad) {
      if (draft?.text) onInputChangeRef.current?.(draft.text);
      return;
    }
    const text = draft?.text || '';
    pasteRef.current = pasteTallyFrom(draft);
    setInput(text);
    onInputChangeRef.current?.(text);
  }, [persistKey]);

  function saveDraft(text) {
    writeChatDraft(browserDraftStorage(), persistKey, { text, ...pasteRef.current });
  }

  // Only a root/editor/mentor *observing* this learner's topic sees the paste annotation; the
  // learner's own session has no observeMode, so they never see any signifier.
  const revealPaste = Boolean(learningSession?.observeMode);

  React.useLayoutEffect(() => {
    const container = messageListRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [messages.length, sending]);

  React.useEffect(() => {
    if (!readOnly && !sending) inputRef.current?.focus();
  }, [messages.length, readOnly, sending]);

  async function handleSend() {
    const text = input.trim();
    if (!text || sending || readOnly) return;
    const pasteTally = pasteRef.current;
    pasteRef.current = pasteTallyFrom(null);
    setInput('');
    onInputChange?.('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    await onSend(text, pasteTally);
    // Clear the saved draft only once the send resolved, so a failed send leaves it recoverable.
    clearChatDraft(browserDraftStorage(), persistKey);
    inputRef.current?.focus();
  }

  function handleChange(e) {
    // Clearing the box drops any paste that was deleted rather than sent.
    if (e.target.value === '') pasteRef.current = pasteTallyFrom(null);
    setInput(e.target.value);
    saveDraft(e.target.value);
    onInputChange?.(e.target.value);
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 border border-gray-200 rounded-lg overflow-hidden">
      <div ref={messageListRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && !sending && (
          <p className="text-sm text-gray-400 text-center py-8">{emptyText}</p>
        )}
        {messages.map((m, i) => {
          const pasteCount = Number(m.pasteCount) || 0;
          const flagPaste = revealPaste && m.role === 'user' && pasteCount > 0;
          const pastedShare = flagPaste ? pastedWordsLabel(m.pastedWords, countWords(m.text)) : '';
          return (
            <div key={m.id || i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className="max-w-[80%]">
                {flagPaste && (
                  <div className="mb-1 flex justify-end">
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800" title="This response included pasted content (visible to staff only)">
                      <ClipboardPaste size={11} /> Pasted{pasteCount > 1 ? ` ×${pasteCount}` : ''}{pastedShare ? ` · ${pastedShare}` : ''}
                    </span>
                  </div>
                )}
                <div className={`rounded-lg px-3 py-2 break-words ${m.role === 'user' ? (flagPaste ? 'border-2 border-amber-500 bg-amber-50 text-gray-800' : 'border-2 border-blue-500 text-gray-800') : 'border-2 border-gray-400'}`}>
                  {m.role === 'model' && (m.speakerName || m.speakerRole) && (
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                      {m.speakerName}{m.speakerRole ? ` · ${m.speakerRole}` : ''}
                    </div>
                  )}
                  <div className="markdown-body text-sm">
                    <Markdown learningSession={learningSession} content={m.text} />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-lg px-3 py-2 border-2 border-gray-300 bg-gray-50">
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" />
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }} />
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {footer && (
        <div className="shrink-0 border-t border-gray-200 bg-gray-50 p-3">
          {footer}
        </div>
      )}

      {!readOnly && !footer && (
        <div className="shrink-0 border-t border-gray-200 bg-gray-50 p-3">
          {banner}
          <div className="flex gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={handleChange}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text') || '';
                pasteRef.current = { pasteCount: pasteRef.current.pasteCount + 1, pastedWords: pasteRef.current.pastedWords + countWords(pasted) };
              }}
              onFocus={(e) => {
                // Size a restored multi-line draft to its content.
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent?.isComposing) return;
                if (sendOnEnter || e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              onInput={(e) => {
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
              }}
              placeholder={placeholder}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
              rows={1}
              style={{ minHeight: '2.5rem', maxHeight: '7.5rem' }}
              disabled={sending}
            />
            <button
              onClick={handleSend}
              disabled={sending || !input.trim()}
              className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-md text-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Send
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// The paste tally for the message being composed (threaded to onSend as `{ pasteCount, pastedWords }`).
function pasteTallyFrom(source) {
  return { pasteCount: Number(source?.pasteCount) || 0, pastedWords: Number(source?.pastedWords) || 0 };
}
