import React from 'react';
import { Activity, X } from 'lucide-react';
import Button from './ui/Button.jsx';

// A slim reminder bar shown at the top of the classroom with a dismissal cooldown. See
// usePulsePromptReminder for the timing and eligibility rules.
export default function PulseReminderBanner({ onTake, onDismiss }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
      <Activity size={16} aria-hidden="true" className="shrink-0 text-blue-600" />
      {/* Worded to fit both a learner who has never taken a pulse and one who hasn't in a while. */}
      <span className="min-w-0 flex-1">How about taking your pulse? It's a quick look at how you're doing in this course.</span>
      <Button size="xs" onClick={onTake}>Take pulse</Button>
      <button type="button" onClick={onDismiss} aria-label="Dismiss reminder" className="rounded p-1 text-blue-600 hover:bg-blue-100">
        <X size={16} />
      </button>
    </div>
  );
}
