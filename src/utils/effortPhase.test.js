import test from 'node:test';
import assert from 'node:assert/strict';
import { effortPhaseFor, effortPhaseDescription, EFFORT_PHASES } from './effortPhase.js';

test('effortPhaseFor maps scores to the three phases at the 50/80 boundaries', () => {
  assert.equal(effortPhaseFor(0).label, 'Taking shape');
  assert.equal(effortPhaseFor(49.9).label, 'Taking shape');
  assert.equal(effortPhaseFor(50).label, 'Building');
  assert.equal(effortPhaseFor(79).label, 'Building');
  assert.equal(effortPhaseFor(80).label, 'Solid');
  assert.equal(effortPhaseFor(100).label, 'Solid');
  assert.equal(effortPhaseFor('85').index, 2);
  assert.equal(effortPhaseFor(150).label, 'Solid');
});

test('effortPhaseFor has no phase for ungraded or missing scores', () => {
  assert.equal(effortPhaseFor(-1), null);
  assert.equal(effortPhaseFor(undefined), null);
  assert.equal(effortPhaseFor(null), null);
  assert.equal(effortPhaseFor(''), null);
  assert.equal(effortPhaseFor('abc'), null);
});

test('every phase carries a learner-facing message', () => {
  assert.deepEqual(
    EFFORT_PHASES.map((p) => p.message),
    ["You've made a start", 'You have the main idea', 'You nailed it'],
  );
});

test('effortPhaseDescription combines the message and guidance for the tooltip', () => {
  assert.match(effortPhaseDescription(effortPhaseFor(90)), /^You nailed it\. .+/);
  assert.ok(EFFORT_PHASES.every((p) => p.detail.length > 20));
  assert.equal(effortPhaseDescription(null), '');
});
