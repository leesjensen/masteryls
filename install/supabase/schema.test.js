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
  // A term filter resolves to the term's sectioned enrollments (staff without a section never count).
  assert.match(body, /p_term_id uuid default null/);
  assert.match(body, /s\."termId" = p_term_id/);
  assert.match(schema, /grant execute on function public\.topic_views_evidence\(uuid, timestamptz, timestamptz, uuid, uuid, uuid\) to authenticated/);
  // Planned per call for the actual scope, not as a cached generic plan.
  assert.match(body, /execute format\(/i);
  // The partial indexes it depends on still exist.
  for (const idx of ['progressEnrollmentTypeIdx', 'progressInstructionViewIdx', 'progressQuizSubmitIdx', 'progressVideoLinkViewIdx']) {
    assert.match(schema, new RegExp(`create index if not exists "${idx}"`), idx);
  }
});

test('staff terminology: no "overseer" functions or policies, and rollups use the one staff list', () => {
  // Only the drop-if-exists lines that clean up the old policy names may mention it.
  const live = schema.split('\n').filter((line) => !/^drop policy if exists "Course overseer/.test(line)).join('\n');
  assert.doesNotMatch(live, /oversee/i);
  assert.match(schema, /create or replace function public\.auth_is_course_staff\(/);
  assert.match(schema, /create or replace function public\.auth_is_staff_for_user\(/);
  for (const name of ['attendance_sessions', 'pulse_progress_evidence']) {
    assert.match(functionBody(name), /public\.course_staff_ids\(p_catalog_id\)/, `${name} excludes course staff`);
  }
});

test('progress inserts must belong to the user\'s own enrollment in the course', () => {
  const start = schema.indexOf('create policy "Allow users to insert their own progress"');
  assert.ok(start >= 0, 'insert policy is defined');
  const policy = schema.slice(start, schema.indexOf(');\n', start) + 2);
  assert.match(policy, /auth\.uid\(\) = "userId"/);
  // Only account-level events may omit both the course and the enrollment.
  assert.match(policy, /\("catalogId" is null and "enrollmentId" is null\)/);
  // Otherwise the enrollment must exist, be the user's, and be for the same course.
  assert.match(policy, /e\.id = progress\."enrollmentId"/);
  assert.match(policy, /e\."learnerId" = auth\.uid\(\)/);
  assert.match(policy, /e\."catalogId" = progress\."catalogId"/);
});
