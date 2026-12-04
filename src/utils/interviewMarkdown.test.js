import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInterviewMarkdown, serializeInterviewMarkdown, createEmptyInterviewModel, finalInstructionsFor } from './interviewMarkdown.js';

test('finalInstructions defaults to empty and survives a serialize/parse round trip', () => {
  assert.equal(createEmptyInterviewModel().finalInstructions, '');
  const model = { ...createEmptyInterviewModel('X'), finalMode: true, finalInstructions: 'Work **alone**.' };
  const parsed = parseInterviewMarkdown(serializeInterviewMarkdown(model));
  assert.equal(parsed.finalInstructions, 'Work **alone**.');
});

test('legacy definitions without finalInstructions parse to an empty string', () => {
  const md = '## Assessment Definition\n\n```json\n{"title":"Old","finalMode":true,"finalInstructions":42}\n```\n';
  assert.equal(parseInterviewMarkdown(md).finalInstructions, '');
});

test('serialize renders a readable Final Instructions section only for a final-mode topic with instructions', () => {
  const base = { ...createEmptyInterviewModel('X'), finalMode: true };
  assert.match(serializeInterviewMarkdown({ ...base, finalInstructions: 'Be honest.' }), /## Final Instructions\n\nBe honest\./);
  assert.doesNotMatch(serializeInterviewMarkdown({ ...base, finalInstructions: '   ' }), /## Final Instructions/);
  assert.doesNotMatch(serializeInterviewMarkdown({ ...base, finalMode: false, finalInstructions: 'Be honest.' }), /## Final Instructions/);
});

test('finalInstructionsFor requires final mode and non-blank text', () => {
  assert.equal(finalInstructionsFor({ finalMode: true, finalInstructions: '  Read me  ' }), 'Read me');
  assert.equal(finalInstructionsFor({ finalMode: true, finalInstructions: '  ' }), '');
  assert.equal(finalInstructionsFor({ finalMode: false, finalInstructions: 'Read me' }), '');
  assert.equal(finalInstructionsFor(null), '');
});
