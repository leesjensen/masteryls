import React from 'react';
import Modal from '../../ui/Modal.jsx';
import Button from '../../ui/Button.jsx';
import Markdown from '../../Markdown';

// Shown when a learner starts a FINAL interview on a topic whose author supplied final
// instructions. The final cannot begin until the learner ticks the acknowledgment; Cancel
// (or Esc) leaves without starting. Driven by a ref like the other dialogs (showModal/close).
export default function FinalInstructionsDialog({ dialogRef, instructions, learningSession, onAcknowledge }) {
  const [acknowledged, setAcknowledged] = React.useState(false);

  const close = () => dialogRef.current?.close();
  // Reset on every close so each attempt to start the final requires a fresh acknowledgment.
  const handleClose = () => setAcknowledged(false);

  function start() {
    if (!acknowledged) return;
    close();
    onAcknowledge?.();
  }

  return (
    <Modal dialogRef={dialogRef} title="Final interview instructions" titleClassName="text-xl font-bold text-amber-700 mb-4" size="xl" onClose={handleClose} aria-label="Final interview instructions">
      <div className="max-h-[50vh] overflow-auto rounded border border-amber-200 bg-amber-50 px-4 py-3 mb-4" data-testid="final-instructions-content">
        <Markdown learningSession={learningSession} content={instructions} />
      </div>
      <label className="flex items-start gap-2 text-sm text-gray-800 mb-6 cursor-pointer">
        <input type="checkbox" className="mt-0.5" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
        <span>I have read and understand these instructions.</span>
      </label>
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={close}>
          Cancel
        </Button>
        <Button variant="primary" onClick={start} disabled={!acknowledged}>
          Start final interview
        </Button>
      </div>
    </Modal>
  );
}
