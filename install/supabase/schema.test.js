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

test('catalog is world-readable but never world-writable', () => {
  // The legacy production policy "User read all" was FOR ALL to public using (true): anyone with the
  // anon key could insert, update, or delete courses. It must be dropped, and the public read policy
  // must stay select-only.
  assert.match(schema, /drop policy if exists "User read all" on public\.catalog;/);
  const start = schema.indexOf('create policy "World read all"\non public.catalog');
  assert.ok(start >= 0, 'catalog read policy is defined');
  const policy = schema.slice(start, schema.indexOf(';', start));
  assert.match(policy, /for select/);
  assert.doesNotMatch(policy, /for all/);
  // No other catalog policy grants a write to everyone.
  for (const match of schema.matchAll(/create policy "[^"]+"\s+on public\.catalog\s+for (\w+)\s+to (\w+)/g)) {
    if (match[2] === 'public') assert.equal(match[1], 'select', `catalog policy for ${match[1]} to public`);
  }
});

test('record_progress_event rejects anonymous callers and is not executable by anon', () => {
  const body = functionBody('record_progress_event');
  assert.match(body, /if auth\.uid\(\) is null or auth\.uid\(\) <> p_user_id then/);
  assert.doesNotMatch(body, /auth\.uid\(\) is not null and/);
  assert.match(schema, /revoke all on function public\.record_progress_event\(uuid, uuid, uuid, uuid, uuid, text, integer, jsonb, jsonb, boolean\) from public, anon;/);
});

test('enrollment guard: learners change only settings, and enroll with an empty progress cache', () => {
  const body = functionBody('enrollment_guard');
  assert.doesNotMatch(body, /security definer/i, 'must run as the caller so current_user identifies learners');
  // Trusted writers: definer functions / service role / FK actions, root, and course managers.
  assert.match(body, /current_user not in \('authenticated', 'anon'\)/);
  assert.match(body, /public\.auth_is_root\(auth\.uid\(\)\)/);
  assert.match(body, /public\.auth_manages_course\(auth\.uid\(\), v_course\)/);
  // A section must belong to the course.
  assert.match(body, /s\.id = new\."sectionId" and s\."catalogId" = new\."catalogId"/);
  // Learner insert resets the cache; learner update may change only settings.
  assert.match(body, /new\.progress := '\{"mastery": 0\}'::jsonb;/);
  assert.match(body, /\(to_jsonb\(new\) - 'settings'\) is distinct from \(to_jsonb\(old\) - 'settings'\)/);
  assert.match(schema, /create trigger "enrollmentGuard"\s+before insert or update on public\.enrollment\s+for each row execute function public\.enrollment_guard\(\);/);
});

test('telemetry storage is service-role only', () => {
  assert.match(schema, /revoke all on table public\.client_metric from public, anon, authenticated;/);
  // Supabase grants functions to anon/authenticated explicitly, so revoking from public alone is not enough.
  assert.match(schema, /revoke all on function public\.record_client_metrics\(jsonb, jsonb\) from public, anon, authenticated;/);
  assert.match(schema, /grant execute on function public\.record_client_metrics\(jsonb, jsonb\) to service_role;/);
  assert.doesNotMatch(schema, /grant execute on function public\.record_client_metrics\(jsonb, jsonb\) to (anon|authenticated)/);
});

test('table grants: anon may only read the public catalog tables', () => {
  for (const table of ['catalog', '"user"', 'role', 'enrollment', 'topic', 'progress', 'attendance', 'term', 'schedule', 'section', 'pulse']) {
    assert.match(schema, new RegExp(`revoke all on table public\\.${table.replace(/"/g, '"')} from public, anon, authenticated;`), table);
  }
  for (const match of schema.matchAll(/grant ([\w, ]+) on table public\.("?\w+"?) to ([\w, ]+);/g)) {
    if (/\banon\b/.test(match[3])) assert.equal(match[1].trim(), 'select', `anon grant on ${match[2]}`);
  }
});

test('pulse insert policy checks the enrollment belongs to the pulse\'s own course', () => {
  const start = schema.indexOf('create policy "Pulse creators"');
  const policy = schema.slice(start, schema.indexOf('\n);', start));
  // Unqualified, "catalogId" inside the subquery resolved to e."catalogId" (always true).
  assert.match(policy, /e\."catalogId" = pulse\."catalogId"/);
  assert.match(policy, /e\.id = pulse\."enrollmentId"/);
  assert.doesNotMatch(policy, /e\."catalogId" = "catalogId"/);
});
