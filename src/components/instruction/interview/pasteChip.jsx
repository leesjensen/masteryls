import React from 'react';
import { ClipboardPaste } from 'lucide-react';
import { pastedWordsLabel } from '../../../utils/pasteStats';

// Staff-only paste summary for an interview run or a github-questions attempt: "2 pastes · 120 of 400 words". Amber when the
// learner pasted anything. Callers decide visibility; learners must never be shown this.
export default function PasteChip({ pasteCount, pastedWords, responseWords }) {
  if (pasteCount == null) return null;
  const pastedShare = pastedWordsLabel(pastedWords, responseWords);
  return (
    <span
      data-testid="interview-paste-chip"
      title={`Pasted content ${pasteCount} time${pasteCount === 1 ? '' : 's'}${pastedShare ? ` (${pastedShare} sent were pasted)` : ''} (visible to staff only)`}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold ${pasteCount > 0 ? 'border-amber-300 bg-amber-100 text-amber-800' : 'border-gray-200 bg-white text-gray-500'}`}
    >
      <ClipboardPaste size={13} /> {pasteCount} paste{pasteCount === 1 ? '' : 's'}
      {pastedShare ? ` · ${pastedShare}` : ''}
    </span>
  );
}
