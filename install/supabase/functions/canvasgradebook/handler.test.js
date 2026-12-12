import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvasGradebookHandler, buildCanvasComment, findCanvasLearner, buildGradeSummary, buildRosterGradeSummaries } from './handler.js';

function createMockSupabase({ user, roles }) {
  return {
    auth: {
      async getUser() {
        return { data: { user }, error: null };
      },
    },
    from(table) {
      assert.equal(table, 'role');
      const filters = {};
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters[key] = String(value);
          return this;
        },
        limit() {
          const data = roles.filter((role) => Object.entries(filters).every(([k, v]) => String(role[k]) === v));
          return Promise.resolve({ data, error: null });
        },
      };
    },
  };
}

function makeRequest(body, auth = 'Bearer token') {
  return new Request('https://local/functions/v1/canvasgradebook', {
    method: 'POST',
    headers: auth ? { Authorization: auth, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function buildFetchStub() {
  const calls = [];
  const fetchFn = async (url, init) => {
    const method = String(init?.method || 'GET').toUpperCase();
    calls.push({ url, init });
    if (url.includes('/search_users?search_term=')) {
      return new Response(JSON.stringify([{ id: 77, email: 'learner@test.com', login_id: 'learner@test.com' }]), { status: 200 });
    }
    if (url.includes('/quizzes/')) {
      return new Response(JSON.stringify({ assignment_id: 555 }), { status: 200 });
    }
    if (url.includes('/students/submissions')) {
      return new Response(
        JSON.stringify([
          { score: 18, grade: '18', assignment: { name: 'HTML lab', points_possible: 20 } },
          { score: 72, grade: '72', assignment: { name: 'Midterm', points_possible: 100 } },
          { excused: true, score: null, assignment: { name: 'Bonus', points_possible: 5 } },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/enrollments?')) {
      return new Response(JSON.stringify([{ type: 'StudentEnrollment', grades: { current_score: 88, current_grade: 'B+' } }]), { status: 200 });
    }
    if (url.includes('/submissions') && method === 'POST') {
      return new Response(JSON.stringify({ id: 321, submission_type: 'online_url' }), { status: 200 });
    }
    if (url.includes('/submissions') && method === 'PUT') {
      return new Response(
        JSON.stringify({
          id: 654,
          submission_type: 'online_url',
          url: 'https://example.com/project',
          submitted_at: '2026-05-09T12:34:56Z',
          workflow_state: 'submitted',
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: 'unexpected call' }), { status: 500 });
  };
  return { fetchFn, calls };
}

function getSubmissionRequest(calls, method = 'PUT') {
  const call = calls.find((entry) => entry.url.includes('/submissions') && String(entry.init?.method || '').toUpperCase() === method);
  assert.ok(call, 'expected a Canvas submissions API call');
  return JSON.parse(call.init.body || '{}');
}

test('canvasgradebook allows root user', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u1', email: 'root@test.com' },
        roles: [{ user: 'u1', right: 'root', object: null }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'project',
      percentCorrect: 90,
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 999,
      autoGrade: true,
    }),
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  const submissionRequest = getSubmissionRequest(calls, 'PUT');
  assert.equal(submissionRequest.submission.posted_grade, 90);
  assert.ok(typeof submissionRequest.comment?.text_comment === 'string');
  assert.ok(submissionRequest.comment.text_comment.includes('MasteryLS feedback'));
  assert.ok(submissionRequest.comment.text_comment.includes('Feedback result: 90/100 (90%)'));
});

test('canvasgradebook allows learner self-match', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u2', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'exam',
      percentCorrect: 80,
      pointsPossible: 200,
      learnerEmail: 'learner@test.com',
      canvasQuizId: 701,
    }),
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.submission.submission_type, 'online_url');
  assert.equal(body.submission.url, 'https://example.com/project');
  assert.ok(body.submission.submitted_at);
  assert.notEqual(body.submission.workflow_state, 'unsubmitted');
  assert.equal(calls.length, 3);
  const submissionRequest = getSubmissionRequest(calls, 'PUT');
  assert.equal(submissionRequest.submission.posted_grade, 160);
  assert.ok(submissionRequest.comment.text_comment.includes('Feedback result: 160/200 (80%)'));
});

test('canvasgradebook denies learner mismatch', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u3', email: 'intruder@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'project',
      percentCorrect: 100,
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 888,
    }),
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test('canvasgradebook can submit comment and url without posting grade when autoGrade is false', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u5', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'project',
      percentCorrect: 75,
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 888,
      autoGrade: false,
      feedback: 'Strong progress. Please tighten your introduction section.',
      submissionUrl: 'https://example.com/project',
    }),
  );

  assert.equal(response.status, 200);
  assert.equal(calls.length, 3);

  const submitAttemptRequest = getSubmissionRequest(calls, 'POST');
  assert.equal(submitAttemptRequest.submission.submission_type, 'online_url');
  assert.equal(submitAttemptRequest.submission.url, 'https://example.com/project');

  const updateRequest = getSubmissionRequest(calls, 'PUT');
  assert.equal(updateRequest.submission, undefined);
  assert.ok(updateRequest.comment.text_comment.includes('Feedback result: 75/100 (75%)'));
  assert.ok(updateRequest.comment.text_comment.includes('Strong progress.'));
});

test('canvasgradebook accepts dra and interview topicType, posts a text-entry submission, and never posts a grade', async () => {
  for (const topicType of ['dra', 'interview']) {
    const { fetchFn, calls } = buildFetchStub();
    const handler = createCanvasGradebookHandler({
      createSupabaseClientFromAuthHeader: () =>
        createMockSupabase({
          user: { id: 'u6', email: 'learner@test.com' },
          roles: [],
        }),
      getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
      fetchFn,
    });

    const response = await handler(
      makeRequest({
        courseId: '12345',
        topicType,
        percentCorrect: 82,
        pointsPossible: 100,
        learnerEmail: 'learner@test.com',
        canvasAssignmentId: 999,
        autoGrade: false,
        feedback: 'Overall: 82/100 (Proficient)',
        submissionText: 'Completed in MasteryLS.',
      }),
    );

    assert.equal(response.status, 200);

    // A submission record must exist (not just a comment) so Canvas shows its "needs
    // grading" indicator in the gradebook, even though no grade is posted.
    const submitRequest = getSubmissionRequest(calls, 'POST');
    assert.equal(submitRequest.submission.submission_type, 'online_text_entry');
    assert.equal(submitRequest.submission.body, 'Completed in MasteryLS.');

    const updateRequest = getSubmissionRequest(calls, 'PUT');
    assert.equal(updateRequest.submission, undefined, `${topicType} should not post a grade`);
    assert.ok(updateRequest.comment.text_comment.includes('Feedback result: 82/100 (82%)'));
  }
});

test('canvasgradebook mastery topicType posts the grade only (no comment, no submission) for learner-self', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u8', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'mastery',
      percentCorrect: 92, // the learner's mastery, posts as raw points
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 999,
    }),
  );

  assert.equal(response.status, 200);

  // No submission record is created for mastery (grade-only).
  const submitCall = calls.find((c) => c.url.includes('/submissions') && String(c.init?.method || '').toUpperCase() === 'POST');
  assert.equal(submitCall, undefined, 'mastery must not POST a submission');

  const updateRequest = getSubmissionRequest(calls, 'PUT');
  assert.equal(updateRequest.submission.posted_grade, 92, 'posted grade equals raw mastery');
  assert.equal(updateRequest.comment, undefined, 'mastery must not attach a comment');
});

test('canvasgradebook attendance topicType posts the grade only (no comment, no submission) for learner-self', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u9', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'attendance',
      percentCorrect: 25, // 10 classes at 2 points each out of 80
      pointsPossible: 80,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 777,
    }),
  );

  assert.equal(response.status, 200);

  const submitCall = calls.find((c) => c.url.includes('/submissions') && String(c.init?.method || '').toUpperCase() === 'POST');
  assert.equal(submitCall, undefined, 'attendance must not POST a submission');

  const updateRequest = getSubmissionRequest(calls, 'PUT');
  assert.equal(updateRequest.submission.posted_grade, 20, 'posted grade equals attendance points');
  assert.equal(updateRequest.comment, undefined, 'attendance must not attach a comment');
});

test('canvasgradebook rejects an unsupported topicType', async () => {
  const { fetchFn } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u7', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'schedule',
      percentCorrect: 82,
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 999,
    }),
  );

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.match(body.error, /topicType must be one of/);
});

test('buildCanvasComment separates the header lines with <br> line breaks', () => {
  const comment = buildCanvasComment({ feedback: '', normalizedPercent: 90, normalizedPoints: 100, postedGrade: 90, autoGrade: true });
  assert.ok(comment.includes('MasteryLS feedback<br>'));
  assert.ok(comment.includes('Feedback result: 90/100 (90%)<br>'));
  assert.ok(!comment.includes('Feedback:')); // no feedback section when feedback is empty
});

test('buildCanvasComment appends the client-provided HTML feedback without escaping it', () => {
  const feedbackHtml = '<strong>Summary</strong><br><ul><li>Backend missing</li></ul>';
  const comment = buildCanvasComment({
    feedback: feedbackHtml,
    normalizedPercent: 50,
    normalizedPoints: 100,
    postedGrade: null,
    autoGrade: false,
  });
  assert.ok(comment.includes(feedbackHtml));
});

test('canvasgradebook denies editor for a different course', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u4', email: 'editor@test.com' },
        roles: [{ user: 'u4', right: 'editor', object: 'catalog-uuid-other' }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      courseId: '12345',
      catalogId: 'catalog-uuid-this-course',
      topicType: 'project',
      percentCorrect: 100,
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 888,
    }),
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test('canvasgradebook allows editor when catalogId matches role object', async () => {
  const fetchSequence = [new Response(JSON.stringify([{ id: 7, email: 'learner@test.com', login_id: 'learner@test.com' }]), { status: 200 }), new Response(JSON.stringify({ id: 99, grade: 'A' }), { status: 200 })];
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return fetchSequence.shift() || new Response(JSON.stringify({}), { status: 200 });
  };

  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u5', email: 'editor@test.com' },
        roles: [{ user: 'u5', right: 'editor', object: 'catalog-uuid-this-course' }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      mode: 'check',
      courseId: '12345',
      catalogId: 'catalog-uuid-this-course',
      learnerEmail: 'learner@test.com',
    }),
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.eligible, true);
});

test('canvasgradebook search_users only matches students (TAs/teachers excluded)', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u6', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  // Grade-mode call
  const gradeResponse = await handler(
    makeRequest({
      courseId: '12345',
      topicType: 'project',
      percentCorrect: 80,
      pointsPossible: 100,
      learnerEmail: 'learner@test.com',
      canvasAssignmentId: 999,
    }),
  );
  assert.equal(gradeResponse.status, 200);
  const gradeSearchCall = calls.find((c) => c.url.includes('/search_users?search_term='));
  assert.ok(gradeSearchCall, 'expected a search_users call');
  assert.ok(gradeSearchCall.url.includes('enrollment_type[]=student'), 'search_users should filter to students only');

  // Check-mode call (separate handler invocation; reset calls list)
  calls.length = 0;
  const checkResponse = await handler(
    makeRequest({
      mode: 'check',
      courseId: '12345',
      learnerEmail: 'learner@test.com',
    }),
  );
  assert.equal(checkResponse.status, 200);
  const checkSearchCall = calls.find((c) => c.url.includes('/search_users?search_term='));
  assert.ok(checkSearchCall, 'expected a search_users call in check mode');
  assert.ok(checkSearchCall.url.includes('enrollment_type[]=student'), 'check mode search_users should filter to students only');
});

test('findCanvasLearner matches on email or login id, case-insensitively, and returns null otherwise', () => {
  const users = [
    { id: 1, email: 'OTHER@test.com', login_id: 'other' },
    { id: 2, email: 'Learner@Test.com', login_id: 'netid42' },
  ];
  assert.equal(findCanvasLearner(users, 'learner@test.com')?.id, 2);
  assert.equal(findCanvasLearner([{ id: 3, email: '', login_id: 'NetID42' }], 'netid42')?.id, 3);
  assert.equal(findCanvasLearner(users, 'nobody@test.com'), null);
  assert.equal(findCanvasLearner(null, 'learner@test.com'), null);
  assert.equal(findCanvasLearner(users, ''), null);
});

test('canvasgradebook userLookup returns the learner Canvas user id for a mentor staff', async () => {
  const { fetchFn, calls } = buildFetchStub(); // search_users returns id 77
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'm1', email: 'mentor@test.com' },
        roles: [{ user: 'm1', right: 'mentor', object: 'catalog-uuid-this-course' }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({
      mode: 'userLookup',
      courseId: '12345',
      catalogId: 'catalog-uuid-this-course',
      learnerEmail: 'learner@test.com',
    }),
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.canvasUserId, 77);
  const searchCall = calls.find((c) => c.url.includes('/search_users?search_term='));
  assert.ok(searchCall && searchCall.url.includes('enrollment_type[]=student'), 'userLookup should search students only');
});

test('canvasgradebook userLookup returns null when the learner is not in the Canvas course', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify([]), { status: 200 }); // no matching students
  };
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'e1', email: 'editor@test.com' },
        roles: [{ user: 'e1', right: 'editor', object: 'catalog-uuid-this-course' }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({ mode: 'userLookup', courseId: '12345', catalogId: 'catalog-uuid-this-course', learnerEmail: 'learner@test.com' }),
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.canvasUserId, null);
});

test('canvasgradebook userLookup denies a non-staff user (plain learner self)', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u9', email: 'learner@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(
    makeRequest({ mode: 'userLookup', courseId: '12345', catalogId: 'catalog-uuid-this-course', learnerEmail: 'learner@test.com' }),
  );

  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test('buildGradeSummary trims submissions and reads the overall course grade', () => {
  const summary = buildGradeSummary(
    [
      { score: 18, grade: '18', submitted_at: '2026-09-15T12:00:00Z', missing: false, late: true, assignment: { name: 'HTML lab', points_possible: 20, due_at: '2026-09-14T23:59:00Z' } },
      { excused: true, score: null, assignment: { name: 'Bonus', points_possible: 5 } },
      { score: 10, assignment: null }, // no assignment -> skipped
    ],
    [{ type: 'StudentEnrollment', grades: { current_score: 88, current_grade: 'B+' } }],
  );
  assert.deepEqual(summary.overall, { score: 88, grade: 'B+' });
  assert.deepEqual(summary.assignments, [
    { name: 'HTML lab', score: 18, pointsPossible: 20, grade: '18', dueAt: '2026-09-14T23:59:00Z', submittedAt: '2026-09-15T12:00:00Z', missing: false, late: true, excused: false },
    { name: 'Bonus', score: null, pointsPossible: 5, grade: 'Excused', dueAt: null, submittedAt: null, missing: false, late: false, excused: true },
  ]);
});

test('buildGradeSummary defaults missing grades to null', () => {
  const summary = buildGradeSummary([], []);
  assert.deepEqual(summary, { overall: { score: null, grade: null }, assignments: [] });
});

test('buildRosterGradeSummaries maps batched submissions by email and filters dated assignments to the selected term', () => {
  const grades = buildRosterGradeSummaries(
    [{ id: 77, email: 'one@test.com' }, { id: 88, email: 'two@test.com' }],
    [
      { user_id: 77, score: 18, grade: '18', assignment: { name: 'Term project', points_possible: 20, due_at: '2026-11-10T00:00:00Z' } },
      { user_id: 77, score: 10, grade: '10', assignment: { name: 'Old assignment', points_possible: 10, due_at: '2026-03-10T00:00:00Z' } },
      { user_id: 77, score: 10, grade: '10', assignment: { name: 'Undated assignment', points_possible: 10 } },
      { user_id: 88, excused: true, assignment: { name: 'Term project', points_possible: 20, due_at: '2026-11-10T00:00:00Z' } },
    ],
    [
      { user_id: 77, grades: { current_score: 90, current_grade: 'A-' } },
      { user_id: 88, grades: { current_score: 72, current_grade: 'C-' } },
    ],
    { emails: ['ONE@test.com', 'two@test.com', 'missing@test.com'], startDate: '2026-09-01', endDate: '2026-12-20' },
  );

  assert.deepEqual(Object.keys(grades).sort(), ['one@test.com', 'two@test.com']);
  assert.equal(grades['one@test.com'].overall.score, 90);
  assert.deepEqual(grades['one@test.com'].assignments.map((assignment) => assignment.name), ['Term project']);
  assert.equal(grades['one@test.com'].undatedAssignmentsExcluded, 1);
  assert.equal(grades['two@test.com'].assignments[0].excused, true);
});

test('canvasgradebook fetches roster grades in a bounded batch for a staff member', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('/courses/123/users?')) return new Response(JSON.stringify([{ id: 77, email: 'learner@test.com' }]));
    if (url.includes('/courses/123/assignments?')) return new Response(JSON.stringify([{ id: 200, name: 'Term project', due_at: '2026-11-15T00:00:00Z', all_dates: [
      { base: true, due_at: '2026-10-31T23:59:00-06:00' },
      { id: 55, title: 'Single student', due_at: '2026-11-15T23:59:00-06:00' },
    ] }]));
    if (url.includes('/students/submissions?')) return new Response(JSON.stringify([{ user_id: 77, score: 18, assignment: { id: 200, name: 'Term project', points_possible: 20, due_at: '2026-11-15T23:59:00-06:00' } }]));
    if (url.includes('/enrollments?type[]=StudentEnrollment')) return new Response(JSON.stringify([{ user_id: 77, grades: { current_score: 90, current_grade: 'A-' } }]));
    return new Response(JSON.stringify({ error: 'unexpected request' }), { status: 500 });
  };
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'root-user', email: 'root@test.com' }, roles: [{ user: 'root-user', right: 'root' }] }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });
  const response = await handler(makeRequest({ mode: 'rosterGrades', courseId: '123', catalogId: 'course-id', emails: ['learner@test.com'], startDate: '2026-10-01', endDate: '2026-11-01' }));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.studentCount, 1);
  assert.equal(body.termAssignmentCount, 1);
  assert.equal(body.gradesByEmail['learner@test.com'].overall.score, 90);
  assert.equal(body.gradesByEmail['learner@test.com'].assignments[0].dueAt, '2026-10-31T23:59:00-06:00');
  assert.equal(calls.length, 4, 'the batch reads course users, assignments, enrollments, and only term-due submissions');
  const assignmentsUrl = calls.find((url) => url.includes('/courses/123/assignments?')) || '';
  assert.match(assignmentsUrl, /override_assignment_dates=false/);
  assert.match(assignmentsUrl, /include\[\]=all_dates/);
  const submissionsUrl = calls.find((url) => url.includes('/students/submissions')) || '';
  assert.match(submissionsUrl, /student_ids\[\]=77/);
  assert.match(submissionsUrl, /assignment_ids\[\]=200/);
});

test('canvasgradebook follows Canvas pagination links for roster resources', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('/courses/123/users?') && !url.includes('page=2')) {
      return new Response(JSON.stringify([{ id: 77, email: 'one@test.com' }]), { headers: { Link: '<https://byu.instructure.com/api/v1/courses/123/users?page=2>; rel="next"' } });
    }
    if (url.includes('/courses/123/users?page=2')) return new Response(JSON.stringify([{ id: 88, email: 'two@test.com' }]));
    if (url.includes('/courses/123/assignments?')) return new Response('[]');
    if (url.includes('/enrollments?type[]=StudentEnrollment')) return new Response('[]');
    return new Response(JSON.stringify({ error: 'unexpected request' }), { status: 500 });
  };
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'root-user', email: 'root@test.com' }, roles: [{ user: 'root-user', right: 'root' }] }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });
  const response = await handler(makeRequest({ mode: 'rosterGrades', courseId: '123', catalogId: 'course-id' }));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.studentCount, 2);
  assert.equal(calls.length, 4);
});

test('canvasgradebook grades mode returns overall and per-assignment breakdown for a mentor', async () => {
  const { fetchFn } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u-mentor', email: 'mentor@test.com' },
        roles: [{ user: 'u-mentor', right: 'mentor', object: 'catalog-1' }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(makeRequest({ mode: 'grades', courseId: '12345', catalogId: 'catalog-1', learnerEmail: 'learner@test.com' }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.found, true);
  assert.deepEqual(body.overall, { score: 88, grade: 'B+' });
  assert.equal(body.assignments.length, 3);
  assert.equal(body.assignments[0].name, 'HTML lab');
  assert.equal(body.assignments[2].grade, 'Excused');
});

test('canvasgradebook grades mode returns the exact learner effective due date and course date', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('/search_users?search_term=')) return new Response(JSON.stringify([{ id: 77, email: 'learner@test.com' }]));
    if (url.includes('/students/submissions')) return new Response(JSON.stringify([
      { score: 0, grade: '0', assignment: { id: 42, name: 'Phase 4: Chess Database', points_possible: 155, due_at: '2026-11-14T23:59:00-07:00' } },
    ]));
    if (url.includes('/enrollments?')) return new Response(JSON.stringify([{ grades: { current_score: 50, current_grade: 'E' } }]));
    if (url.includes('/courses/12345/assignments?')) return new Response(JSON.stringify([{
      id: 42,
      name: 'Phase 4: Chess Database',
      due_at: '2026-10-31T23:59:00-06:00',
      all_dates: [
        { base: true, due_at: '2026-10-31T23:59:00-06:00' },
        { base: false, title: 'Single student', due_at: '2026-11-14T23:59:00-07:00' },
      ],
    }]));
    if (url.includes('/courses/12345/effective_due_dates?')) return new Response(JSON.stringify({
      '42': {
        '77': { due_at: '2026-10-31T23:59:00-06:00' },
        '88': { due_at: '2026-11-14T23:59:00-07:00' },
      },
    }));
    return new Response(JSON.stringify({ error: 'unexpected request' }), { status: 500 });
  };
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'root-user', email: 'root@test.com' }, roles: [{ user: 'root-user', right: 'root' }] }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(makeRequest({ mode: 'grades', courseId: '12345', learnerEmail: 'learner@test.com', includeAssignmentDueDates: true }));
  const body = await response.json();
  assert.equal(body.assignments[0].dueAt, '2026-11-14T23:59:00-07:00', 'existing learner-specific grade date is preserved');
  assert.deepEqual(body.assignmentDueDates, [{
    id: 42,
    name: 'Phase 4: Chess Database',
    learnerDueAt: '2026-10-31T23:59:00-06:00',
    courseDueAt: '2026-10-31T23:59:00-06:00',
    baseDueAt: '2026-10-31T23:59:00-06:00',
  }]);
  assert.ok(calls.some((url) => url.includes('override_assignment_dates=false') && url.includes('include[]=all_dates')));
});

test('canvasgradebook grades mode returns found:false when the learner is not in the Canvas course', async () => {
  const { fetchFn } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u-root', email: 'root@test.com' },
        roles: [{ user: 'u-root', right: 'root', object: null }],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  // The search stub only knows learner@test.com, so a different email resolves to no Canvas user.
  const response = await handler(makeRequest({ mode: 'grades', courseId: '12345', learnerEmail: 'nobody@test.com' }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.found, false);
  assert.deepEqual(body.assignments, []);
});

test('canvasgradebook grades mode denies a non-staff user viewing another learner', async () => {
  const { fetchFn, calls } = buildFetchStub();
  const handler = createCanvasGradebookHandler({
    createSupabaseClientFromAuthHeader: () =>
      createMockSupabase({
        user: { id: 'u-other', email: 'other@test.com' },
        roles: [],
      }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y', CANVAS_API_KEY: 'z' })[key],
    fetchFn,
  });

  const response = await handler(makeRequest({ mode: 'grades', courseId: '12345', catalogId: 'catalog-1', learnerEmail: 'learner@test.com' }));
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});
