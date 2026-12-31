import React from 'react';
import { EFFORT_PHASES, effortPhaseDescription, effortPhaseFor } from '../../../utils/effortPhase';

const PHASE_STYLES = [
  { pip: 'bg-sky-400', chip: 'bg-sky-50 text-sky-800 ring-sky-200' },
  { pip: 'bg-blue-500', chip: 'bg-blue-50 text-blue-800 ring-blue-200' },
  { pip: 'bg-green-500', chip: 'bg-green-50 text-green-800 ring-green-200' },
];

// Shows a learner's result as an encouraging phase (Taking shape / Building / Solid) rather than a
// grade. The phase's message and guidance are the tooltip and part of the accessible name.
export default function EffortPhase({ percent, className = '' }) {
  const phase = effortPhaseFor(percent);
  if (!phase) return null;
  const style = PHASE_STYLES[phase.index];
  const description = effortPhaseDescription(phase);

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ring-1 ${style.chip} ${className}`} role="img" aria-label={`${phase.label}: ${description}`} title={description} data-effort-phase={phase.id}>
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {EFFORT_PHASES.map((p, index) => (
          <span key={p.id} className={`h-1.5 w-3 rounded-full ${index <= phase.index ? style.pip : 'bg-gray-300'}`} />
        ))}
      </span>
      <span className="font-semibold">{phase.label}</span>
    </span>
  );
}
