import test from 'node:test';
import assert from 'node:assert/strict';
import { canRecordCourseProgress, isNotEnrolledReadOnly, showsNotEnrolledNotice, EnrollmentLookupError, isEnrollmentLookupError, lookupEnrollment } from './enrollmentAccess.js';

const session = { data: { session: { access_token: 't' } }, error: null };
const noSleep = async () => {};

test('lookupEnrollment returns the oldest enrollment, or null when not enrolled', async () => {
  const found = await lookupEnrollment({ getSession: async () => session, queryEnrollments: async () => ({ data: [{ id: 'old' }, { id: 'new' }], error: null }), sleep: noSleep });
  assert.deepEqual(found, { id: 'old' });
  const none = await lookupEnrollment({ getSession: async () => session, queryEnrollments: async () => ({ data: [], error: null }), sleep: noSleep });
  assert.equal(none, null);
});

test('lookupEnrollment retries once after a failed query, then succeeds', async () => {
  let calls = 0;
  const waits = [];
  const found = await lookupEnrollment({
    getSession: async () => session,
    queryEnrollments: async () => (++calls === 1 ? { data: null, error: { message: 'JWT expired' } } : { data: [{ id: 'e1' }], error: null }),
    sleep: async (ms) => waits.push(ms),
  });
  assert.deepEqual(found, { id: 'e1' });
  assert.equal(calls, 2);
  assert.deepEqual(waits, [1000]);
});

test('lookupEnrollment throws EnrollmentLookupError when both tries fail', async () => {
  let calls = 0;
  await assert.rejects(
    lookupEnrollment({
      getSession: async () => session,
      queryEnrollments: async () => {
        calls += 1;
        throw new TypeError('Failed to fetch');
      },
      sleep: noSleep,
    }),
    (error) => isEnrollmentLookupError(error),
  );
  assert.equal(calls, 2);
});

test('lookupEnrollment treats a missing auth session as a failure, never as "not enrolled"', async () => {
  let queried = false;
  await assert.rejects(
    lookupEnrollment({
      getSession: async () => ({ data: { session: null }, error: null }),
      queryEnrollments: async () => {
        queried = true;
        return { data: [], error: null };
      },
      sleep: noSleep,
    }),
    (error) => isEnrollmentLookupError(error),
  );
  assert.equal(queried, false);
});

const user = { id: 'u1' };
const course = { id: 'c1' };

test('canRecordCourseProgress requires an enrollment once a course is in the session', () => {
  assert.equal(canRecordCourseProgress(null), true);
  assert.equal(canRecordCourseProgress({}), true);
  assert.equal(canRecordCourseProgress({ course }), false);
  assert.equal(canRecordCourseProgress({ course, enrollment: null }), false);
  assert.equal(canRecordCourseProgress({ course, enrollment: { id: null } }), false);
  assert.equal(canRecordCourseProgress({ course, enrollment: { id: 'e1' } }), true);
});

test('isNotEnrolledReadOnly is true only for a signed-in, live, unenrolled learning session', () => {
  assert.equal(isNotEnrolledReadOnly({ user, learningSession: { course } }), true);
  assert.equal(isNotEnrolledReadOnly({ user, learningSession: { course, enrollment: { id: 'e1' } } }), false);
  assert.equal(isNotEnrolledReadOnly({ user: null, learningSession: { course } }), false);
  assert.equal(isNotEnrolledReadOnly({ user, learningSession: { course, observeMode: true } }), false);
  assert.equal(isNotEnrolledReadOnly({ user, learningSession: { course: { id: 'c1', offlineCached: true }, enrollment: { id: null } } }), false);
  assert.equal(isNotEnrolledReadOnly({ user, learningSession: { course }, instructionState: 'preview' }), false);
  assert.equal(isNotEnrolledReadOnly({ user, learningSession: null }), false);
});

test('showsNotEnrolledNotice covers content and assessment topics, not synthetic ones', () => {
  for (const type of ['instruction', 'project', 'exam', 'dra', 'interview', undefined]) {
    assert.equal(showsNotEnrolledNotice({ type }), true, String(type));
  }
  for (const type of ['schedule', 'attendance', 'sections', 'mastery', 'embedded', 'video']) {
    assert.equal(showsNotEnrolledNotice({ type }), false, type);
  }
});

test('EnrollmentLookupError is recognizable by instance or name', () => {
  const error = new EnrollmentLookupError('boom', { cause: new Error('x') });
  assert.equal(isEnrollmentLookupError(error), true);
  assert.equal(isEnrollmentLookupError({ name: 'EnrollmentLookupError' }), true);
  assert.equal(isEnrollmentLookupError(new Error('other')), false);
  assert.equal(isEnrollmentLookupError(null), false);
});
