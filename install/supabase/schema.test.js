// Static guards on install/supabase/schema.sql for query shapes that have caused production
// timeouts. There is no Postgres in the test environment, so these check the SQL text only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

function functionBody(name) {
  const start = schema.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, `${name} is defined`);
  return schema.slice(start, schema.indexOf('$$;', schema.indexOf('as $$', start)) + 3);
}

test('topic_views_evidence reads per-type partial indexes and filters learners by enrollment', () => {
  const body = functionBody('topic_views_evidence');
  // One literal type per aggregate, so each matches its partial index.
  for (const type of ['instructionView', 'quizSubmit', 'videoLinkView']) {
    assert.match(body, new RegExp(`p\\.type = '${type}'`), type);
  }
  assert.doesNotMatch(body, /type in \(/i, 'a multi-type IN matches none of the partial indexes');
  // Learner/section scope goes through progressEnrollmentTypeIdx, never the unindexed userId.
  assert.match(body, /"enrollmentId" = any\(\$4\)/);
  assert.doesNotMatch(body, /p\."userId" = p_learner_id/);
  // Planned per call for the actual scope, not as a cached generic plan.
  assert.match(body, /execute format\(/i);
  // The partial indexes it depends on still exist.
  for (const idx of ['progressEnrollmentTypeIdx', 'progressInstructionViewIdx', 'progressQuizSubmitIdx', 'progressVideoLinkViewIdx']) {
    assert.match(schema, new RegExp(`create index if not exists "${idx}"`), idx);
  }
});
