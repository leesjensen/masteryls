// Maps a 0–100 score to an encouraging effort phase shown to learners in place of a grade-like
// star rating. Bands: under 50 → Taking shape, 50–79 → Building, 80+ → Solid (80 matches the
// interaction ring's "green" threshold). A missing/negative score (e.g. the -1 ungraded sentinel)
// has no phase.
export const EFFORT_PHASES = [
  {
    id: 'taking-shape',
    label: 'Taking shape',
    message: "You've made a start",
    detail: 'Every idea starts here. Read the feedback, pick one point to strengthen, and build from there.',
    min: 0,
  },
  {
    id: 'building',
    label: 'Building',
    message: 'You have the main idea',
    detail: 'The core is in place. The feedback shows what is still missing; filling those gaps will make it solid.',
    min: 50,
  },
  {
    id: 'solid',
    label: 'Solid',
    message: 'You nailed it',
    detail: 'Your work shows a clear grasp of this idea. Keep the momentum going, or come back later to go deeper.',
    min: 80,
  },
];

// The full explanation shown in the phase's tooltip (and read by screen readers).
export function effortPhaseDescription(phase) {
  return phase ? `${phase.message}. ${phase.detail}` : '';
}

export function effortPhaseFor(percent) {
  if (percent === null || percent === undefined || percent === '') return null;
  const value = Number(percent);
  if (!Number.isFinite(value) || value < 0) return null;
  let phase = EFFORT_PHASES[0];
  for (const candidate of EFFORT_PHASES) {
    if (value >= candidate.min) phase = candidate;
  }
  return { ...phase, index: EFFORT_PHASES.indexOf(phase) };
}
