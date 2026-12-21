import { withRetry } from './retry.js';

// Enrollment gating for a learning session. Progress belongs to an enrollment: without one, a course
// is read-only and nothing is recorded (fixed bug: a signed-in user who opened a course by its URL
// without enrolling could complete interactions and assessments all semester, and every progress
// row was written with a null enrollmentId that no mastery view ever counts).

// True when course progress may be written: there is no course in the session (account-level
// events such as userLogin), or the session has an enrollment.
export function canRecordCourseProgress(learningSession) {
  if (!learningSession?.course?.id) return true;
  return Boolean(learningSession.enrollment?.id);
}

// True when a signed-in viewer is looking at a live course they aren't enrolled in, so the topic
// must be shown read-only with an "enroll to save your progress" notice. Not for signed-out viewers
// (they get the login notice), observers (observe mode has its own read-only state), offline
// packages (offline has its own notice), or editor preview.
export function isNotEnrolledReadOnly({ user, learningSession, instructionState = 'learning' }) {
  if (!user || !learningSession?.course?.id) return false;
  if (instructionState !== 'learning') return false;
  if (learningSession.observeMode) return false;
  if (learningSession.course.offlineCached) return false;
  return !learningSession.enrollment?.id;
}

// Topic types whose whole workspace needs an enrollment (their state is stored per enrollment), so
// an unenrolled viewer sees a notice instead of the assessment.
export const ENROLLMENT_REQUIRED_TOPIC_TYPES = new Set(['exam', 'dra', 'interview']);

// Topic types that show the not-enrolled notice above their content. Synthetic topics (schedule,
// attendance, sections, mastery) and embedded/video topics have nothing to submit.
export const NOT_ENROLLED_NOTICE_TOPIC_TYPES = new Set(['instruction', 'project', 'exam', 'dra', 'interview']);

export function showsNotEnrolledNotice(topic) {
  return NOT_ENROLLED_NOTICE_TOPIC_TYPES.has(topic?.type || 'instruction');
}

// Raised when the enrollment lookup itself fails (as opposed to the learner not being enrolled), so
// the classroom can show "currently unavailable" instead of silently treating the learner as
// unenrolled.
export class EnrollmentLookupError extends Error {
  constructor(message = 'Unable to load your enrollment', options = {}) {
    super(message, options);
    this.name = 'EnrollmentLookupError';
  }
}

export function isEnrollmentLookupError(error) {
  return error instanceof EnrollmentLookupError || error?.name === 'EnrollmentLookupError';
}

// Looks up a learner's enrollment, telling "not enrolled" (resolves null) apart from "the lookup
// failed" (throws EnrollmentLookupError). Each try first reads the auth session, which refreshes an
// expired access token, because a request sent with no valid session is answered as anonymous: RLS
// then returns no rows, which would look exactly like "not enrolled". One retry after a short pause
// (`delaysMs`) rides out a brief network drop. `queryEnrollments` resolves `{ data, error }` with the
// learner's enrollments in the course, oldest first; the oldest is used.
export async function lookupEnrollment({ getSession, queryEnrollments, delaysMs = [1000], sleep } = {}) {
  return withRetry(
    async () => {
      let sessionResult;
      try {
        sessionResult = await getSession();
      } catch (error) {
        throw new EnrollmentLookupError('Unable to verify your sign-in', { cause: error });
      }
      if (sessionResult?.error || !sessionResult?.data?.session) {
        throw new EnrollmentLookupError('Unable to verify your sign-in', { cause: sessionResult?.error });
      }
      let result;
      try {
        result = await queryEnrollments();
      } catch (error) {
        throw new EnrollmentLookupError('Unable to load your enrollment', { cause: error });
      }
      if (result?.error) {
        throw new EnrollmentLookupError(`Unable to load your enrollment: ${result.error.message || result.error}`, { cause: result.error });
      }
      const rows = Array.isArray(result?.data) ? result.data : [];
      return rows[0] || null;
    },
    { delaysMs, ...(sleep ? { sleep } : {}) },
  );
}
