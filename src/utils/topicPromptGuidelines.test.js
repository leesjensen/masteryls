import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMON_CHALLENGES_PROMPT_GUIDELINE } from './topicPromptGuidelines.js';

test('common challenges are asked for as a Challenge | Description | Solution table', () => {
  assert.match(COMMON_CHALLENGES_PROMPT_GUIDELINE, /Markdown table with exactly three columns, in this order: Challenge, Description, Solution/);
  // The example header and separator are valid Markdown table rows.
  assert.match(COMMON_CHALLENGES_PROMPT_GUIDELINE, /^\| Challenge \| Description \| Solution \|$/m);
  assert.match(COMMON_CHALLENGES_PROMPT_GUIDELINE, /^\| --- \| --- \| --- \|$/m);
  // The formats that read poorly are ruled out inside cells.
  assert.match(COMMON_CHALLENGES_PROMPT_GUIDELINE, /no bullets, block quotes/);
  assert.match(COMMON_CHALLENGES_PROMPT_GUIDELINE, /Escape any literal pipe character as \\\|/);
});
