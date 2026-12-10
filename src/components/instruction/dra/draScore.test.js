import test from 'node:test';
import assert from 'node:assert/strict';

import { computeDraScore, countDraItemsCompleted, summarizeDraRun, DRA_ITEM_CHAR_THRESHOLD, withDraCoverage, draCompletionGap } from './draScore.js';

function dimension(rating, attributes) {
  return { rating, attributes };
}

test('computeDraScore returns 0 / Beginning for an all-Beginning evaluation', () => {
  const evaluation = {
    process: dimension('Beginning', []),
    competency: dimension('Beginning', []),
    disposition: dimension('Beginning', []),
  };
  const result = computeDraScore(evaluation, 3);
  assert.equal(result.score, 0);
  assert.equal(result.level, 'Beginning');
});

test('computeDraScore applies the process x character weighting', () => {
  // One Proficient (base 75) attribute per dimension, no evidence.
  // attribute supportedScore = 75 * (0.5 + 0.5*0) = 37.5 -> each dimension score 37.5
  // character = (37.5+37.5)/2 = 37.5 -> processMultiplier = 0.5 + 0.5*0.375 = 0.6875
  // raw = 37.5 * 0.6875 = 25.78 -> rounded 26, level Emerging (>= 20)
  const dim = () => dimension('Proficient', [{ name: 'A', rating: 'Proficient', evidence: [] }]);
  const result = computeDraScore({ process: dim(), competency: dim(), disposition: dim() }, 3);
  assert.equal(result.score, 26);
  assert.equal(result.level, 'Emerging');
});

test('computeDraScore returns null without an evaluation', () => {
  assert.equal(computeDraScore(null, 3), null);
});

test('countDraItemsCompleted counts stages past the character threshold (trimmed, strict)', () => {
  const notes = {
    Frame: 'x'.repeat(DRA_ITEM_CHAR_THRESHOLD + 1), // 301 -> counts
    Research: 'too short',                            // no
    Model: '   ' + 'y'.repeat(DRA_ITEM_CHAR_THRESHOLD + 5) + '   ', // trims to 305 -> counts
    Act: 'z'.repeat(DRA_ITEM_CHAR_THRESHOLD),         // exactly 300 -> no (strict >)
  };
  assert.equal(countDraItemsCompleted(notes), 2);
});

test('summarizeDraRun rolls up score and items for a run', () => {
  const run = {
    difficulty: 3,
    stages: [{ stage: 'Frame' }, { stage: 'Research' }, { stage: 'Model' }],
    stageNotes: { Frame: 'a'.repeat(400), Research: 'b'.repeat(400), Model: 'short' },
    evaluation: null,
  };
  const summary = summarizeDraRun(run, 3);
  assert.equal(summary.totalItems, 3);
  assert.equal(summary.itemsCompleted, 2);
  assert.equal(summary.score, null); // no evaluation yet
});

function exemplaryEvaluation() {
  const strong = [{ detail: 'a', polarity: 'positive', impact: 'strong' }, { detail: 'b', polarity: 'positive', impact: 'strong' }, { detail: 'c', polarity: 'positive', impact: 'strong' }];
  const attrs = (names) => names.map((name) => ({ name, rating: 'Exemplary', evidence: strong }));
  return {
    process: dimension('Exemplary', attrs(['Understand', 'Investigate', 'Plan', 'Propose', 'Evaluate', 'Reflect'])),
    competency: dimension('Exemplary', attrs(['Communication'])),
    disposition: dimension('Exemplary', attrs(['Curiosity'])),
  };
}

test('withDraCoverage stamps only a final with unfinished stages, and those stages score 0', () => {
  const full = 'x'.repeat(DRA_ITEM_CHAR_THRESHOLD + 1);
  const finalDetails = { mode: 'final', stageNotes: { Understand: full, Investigate: full, Plan: '# Plan\n\n' } };
  const evaluation = exemplaryEvaluation();

  assert.equal(withDraCoverage(evaluation, { ...finalDetails, mode: 'practice' }), evaluation, 'practice is never penalized');
  const stamped = withDraCoverage(evaluation, finalDetails);
  assert.deepEqual(stamped.coverage, { total: 6, notCompleted: ['Plan', 'Propose', 'Evaluate', 'Reflect'] });

  const unpenalized = computeDraScore(evaluation, 3);
  const penalized = computeDraScore(stamped, 3);
  assert.equal(unpenalized.score, 100);
  assert.equal(Math.round(penalized.process.score), 33, '2 of 6 stages count');
  assert.equal(penalized.score, 33);
  assert.equal(penalized.process.attributes.filter((a) => a.notCompleted).length, 4);
  assert.match(penalized.process.summary, /2 of 6 stages completed/);
  assert.deepEqual(draCompletionGap(finalDetails), { total: 6, unfinished: 4 });

  const allDone = Object.fromEntries(['Understand', 'Investigate', 'Plan', 'Propose', 'Evaluate', 'Reflect'].map((s) => [s, full]));
  assert.equal(withDraCoverage(stamped, { mode: 'final', stageNotes: allDone }).coverage, undefined, 'a finished final carries no stamp');
});
