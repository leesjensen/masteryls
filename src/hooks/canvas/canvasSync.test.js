import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvasSync, getCanvasCourseUrl, getCanvasTopicUrl, getCanvasGradesUrl, hasCanvasTopicLink } from './canvasSync.js';

test('getCanvasCourseUrl builds the course page url', () => {
  assert.equal(getCanvasCourseUrl('12345'), 'https://byu.instructure.com/courses/12345');
});

test('getCanvasCourseUrl returns null without a course id', () => {
  assert.equal(getCanvasCourseUrl(''), null);
  assert.equal(getCanvasCourseUrl(undefined), null);
  assert.equal(getCanvasCourseUrl(null), null);
});

test('getCanvasTopicUrl links a linked page, quiz, or assignment topic', () => {
  assert.equal(getCanvasTopicUrl('12345', { externalRefs: { canvasPageId: 'intro' } }), 'https://byu.instructure.com/courses/12345/pages/intro');
  assert.equal(getCanvasTopicUrl('12345', { externalRefs: { canvasQuizId: 55 } }), 'https://byu.instructure.com/courses/12345/quizzes/55');
  assert.equal(getCanvasTopicUrl('12345', { externalRefs: { canvasAssignmentId: 77 } }), 'https://byu.instructure.com/courses/12345/assignments/77');
});

test('getCanvasGradesUrl builds a learner grades url and needs both ids', () => {
  assert.equal(getCanvasGradesUrl('12345', 777), 'https://byu.instructure.com/courses/12345/grades/777');
  assert.equal(getCanvasGradesUrl('12345', null), null);
  assert.equal(getCanvasGradesUrl('', 777), null);
  assert.equal(getCanvasGradesUrl(undefined, undefined), null);
});

test('getCanvasTopicUrl returns null for an unlinked topic or missing course id', () => {
  assert.equal(getCanvasTopicUrl('12345', { externalRefs: {} }), null);
  assert.equal(getCanvasTopicUrl('12345', {}), null);
  assert.equal(getCanvasTopicUrl('', { externalRefs: { canvasPageId: 'intro' } }), null);
});

test('topic-or-course link precedence: topic url when linked, else course url', () => {
  const canvasCourseId = '12345';

  // Linked topic -> deep link to the topic (what the toolbar opens).
  const linkedTopic = { externalRefs: { canvasAssignmentId: 77 } };
  const linkedTarget = getCanvasTopicUrl(canvasCourseId, linkedTopic) || getCanvasCourseUrl(canvasCourseId);
  assert.equal(linkedTarget, 'https://byu.instructure.com/courses/12345/assignments/77');

  // Unlinked topic but linked course -> fall back to the course page.
  const unlinkedTopic = { externalRefs: {} };
  const unlinkedTarget = getCanvasTopicUrl(canvasCourseId, unlinkedTopic) || getCanvasCourseUrl(canvasCourseId);
  assert.equal(unlinkedTarget, 'https://byu.instructure.com/courses/12345');
});

test('hasCanvasTopicLink reflects whether a topic has any Canvas ref', () => {
  assert.equal(hasCanvasTopicLink({ externalRefs: { canvasPageId: 'intro' } }), true);
  assert.equal(hasCanvasTopicLink({ externalRefs: { canvasQuizId: 55 } }), true);
  assert.equal(hasCanvasTopicLink({ externalRefs: { canvasAssignmentId: 77 } }), true);
  assert.equal(hasCanvasTopicLink({ externalRefs: {} }), false);
  assert.equal(hasCanvasTopicLink({}), false);
});

function syncWithAssignments(assignments) {
  const service = {
    async makeCanvasApiRequest(endpoint) {
      if (endpoint.includes('/assignments?page=1')) return assignments;
      return [];
    },
  };
  return createCanvasSync({ service, renderTopicHtml: async () => '' });
}

function courseWithRefs(externalRefs) {
  return { id: 'catalog-1', externalRefs, allTopics: [] };
}

test('clearCourseAssignmentRefs drops the mastery and attendance assignment refs only', () => {
  const course = courseWithRefs({ canvasCourseId: '12', canvasScheduleFileId: 's1', canvasMasteryAssignmentId: 5, attendance: { canvasAssignmentId: 6, pointsPerSession: 2, pointsPossible: 50 } });
  createCanvasSync({ service: {}, renderTopicHtml: async () => '' }).clearCourseAssignmentRefs(course);
  assert.deepEqual(course.externalRefs, { canvasCourseId: '12', canvasScheduleFileId: 's1' });
});

test('repair drops course assignment refs whose Canvas assignments were deleted', async () => {
  const course = courseWithRefs({ canvasCourseId: '12', canvasMasteryAssignmentId: 5, attendance: { canvasAssignmentId: 6, pointsPerSession: 2, pointsPossible: 50 } });
  await syncWithAssignments([{ id: 77, name: 'Project 1' }]).repairCanvasReferences({ updatedCourse: course, canvasCourseId: '12', setUpdateMessage: () => {} });
  assert.deepEqual(course.externalRefs, { canvasCourseId: '12' });
});

test('repair keeps live course assignment refs and adopts re-created ones by name', async () => {
  const course = courseWithRefs({ canvasCourseId: '12', canvasMasteryAssignmentId: 5, attendance: { canvasAssignmentId: 6, pointsPerSession: 2, pointsPossible: 50 } });
  await syncWithAssignments([
    { id: 5, name: 'Reading interactions' },
    { id: 90, name: 'Attendance', points_possible: 40 },
  ]).repairCanvasReferences({ updatedCourse: course, canvasCourseId: '12', setUpdateMessage: () => {} });
  assert.equal(course.externalRefs.canvasMasteryAssignmentId, 5);
  assert.deepEqual(course.externalRefs.attendance, { canvasAssignmentId: 90, pointsPerSession: 2, pointsPossible: 50 });
});

function cleanupService({ refuseFrontPageUnset = false } = {}) {
  const calls = [];
  const service = {
    async makeCanvasApiRequest(endpoint, method, body) {
      calls.push({ endpoint, method, body });
      if (method === 'PUT' && refuseFrontPageUnset) {
        throw new Error('The front page cannot be unset');
      }
      if (method === 'GET' && endpoint.startsWith('/courses/12/pages?page=1')) {
        return [
          { page_id: 1, title: 'Home', front_page: true },
          { page_id: 2, title: 'Home', front_page: false },
          { page_id: 3, title: 'Syllabus' },
        ];
      }
      return method === 'GET' ? [] : {};
    },
  };
  return { calls, sync: createCanvasSync({ service, renderTopicHtml: async () => '' }) };
}

test('cleanCanvasCourse unsets the Canvas front page, then deletes it with the other pages', async () => {
  const { calls, sync } = cleanupService();
  await sync.cleanCanvasCourse({ canvasCourseId: '12', catalogId: 'catalog-1', setUpdateMessage: () => {} });
  const writes = calls.filter((call) => call.method !== 'GET').map((call) => `${call.method} ${call.endpoint}`);
  assert.deepEqual(writes, ['PUT /courses/12/pages/1', 'DELETE /courses/12/pages/1', 'DELETE /courses/12/pages/2', 'DELETE /courses/12/pages/3']);
  assert.deepEqual(calls.find((call) => call.method === 'PUT').body, { wiki_page: { front_page: false } });
});

test('cleanCanvasCourse keeps the front page when Canvas refuses to unset it and still cleans the rest', async () => {
  const { calls, sync } = cleanupService({ refuseFrontPageUnset: true });
  await sync.cleanCanvasCourse({ canvasCourseId: '12', catalogId: 'catalog-1', setUpdateMessage: () => {} });
  const deletes = calls.filter((call) => call.method === 'DELETE').map((call) => call.endpoint);
  assert.deepEqual(deletes, ['/courses/12/pages/2', '/courses/12/pages/3']);
});
