import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse, installTopicStateStore } from './testInit';

const INTERVIEW_REPO_PATH = 'instruction/mock-interview/mock-interview.md';

function interviewMarkdown(overrides: Record<string, unknown> = {}) {
  const model = {
    title: 'Mock Interview',
    discipline: 'Software Engineering',
    jobTitle: 'Backend Engineer',
    jobDescription: 'Build and operate backend services.',
    difficulty: 3,
    practiceMode: true,
    finalMode: false,
    learningOutcomes: 'Demonstrate readiness for a backend engineering role.',
    ...overrides,
  };

  return `# ${model.title}\n\n## Assessment Definition\n\n\`\`\`json\n${JSON.stringify(model, null, 2)}\n\`\`\`\n`;
}

function interviewCourseOverride() {
  return {
    externalRefs: { canvasCourseId: '12345' },
    modules: [
      {
        title: 'Module 1',
        topics: [
          { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
          { id: '4c5d6e7f-8a9b-0c1d-2e3f-4a5b6c7d8e9f', title: 'Mock Interview', path: INTERVIEW_REPO_PATH, type: 'interview', points: 100, externalRefs: { canvasAssignmentId: 777 } },
        ],
      },
    ],
  };
}

// A course with no Canvas link at all, for tests that only care about the interview UI/flow
// and would otherwise need to mock the Canvas eligibility check for no reason.
function plainCourseOverride() {
  return {
    modules: [
      {
        title: 'Module 1',
        topics: [
          { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
          { id: '4c5d6e7f-8a9b-0c1d-2e3f-4a5b6c7d8e9f', title: 'Mock Interview', path: INTERVIEW_REPO_PATH, type: 'interview' },
        ],
      },
    ],
  };
}

function installInterviewRoutes(page: any, initialMarkdown: string) {
  const context = page.context();
  let currentMarkdown = initialMarkdown;

  context.route(/https:\/\/raw\.githubusercontent\.com\/.*\/instruction\/mock-interview\/.*\.md$/, async (route: any) => {
    await route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: currentMarkdown });
  });

  context.route(/https:\/\/api\.github\.com\/repos\/ghAccount\/ghRepo\/contents\/instruction\/mock-interview\/.*\.md$/, async (route: any) => {
    const method = route.request().method();
    const url = route.request().url();
    const repoPath = url.match(/\/contents\/(instruction\/mock-interview\/[^?]+)/)?.[1] || INTERVIEW_REPO_PATH;

    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        json: { path: repoPath, sha: 'fake-interview-sha', download_url: `https://raw.githubusercontent.com/ghAccount/ghRepo/main/${repoPath}`, type: 'file' },
      });
      return;
    }

    if (method === 'PUT') {
      const body = route.request().postDataJSON();
      currentMarkdown = Buffer.from(body.content, 'base64').toString('utf8');
      await route.fulfill({ status: 201, json: { commit: { sha: 'interview-commit-sha' } } });
      return;
    }

    await route.continue();
  });
}

const SCENARIO = {
  scenario: { title: 'Backend Engineer Interview', company: 'Riverton Systems', summary: 'A multi-stage interview loop.', description: 'Riverton Systems is hiring a backend engineer.', roleContext: 'The team owns core services.' },
  interviewers: [{ key: 'recruiter', name: 'Amina Farouk', role: 'Recruiter', seniority: 'mid', personality: 'friendly', objectives: 'assess communication' }],
  sessions: [{ title: 'Recruiter Screen', objective: 'Assess communication', interviewerKeys: ['recruiter'], targetQuestionCount: 3 }],
};

const EVALUATION = {
  version: 2,
  summary: 'You communicated clearly and showed real enthusiasm for the role.',
  competency: {
    summary: 'Shows foundational knowledge.',
    components: [
      { name: 'Role Knowledge', summary: 'Some gaps.', tip: 'When asked about caching, name the trade-off you chose.', evidence: [{ detail: 'Explained a past project well', polarity: 'positive', impact: 'strong' }] },
      { name: 'Communication', summary: 'Clear answers.', evidence: [{ detail: 'Structured answers clearly', polarity: 'positive', impact: 'strong' }, { detail: 'Summarized the project concisely', polarity: 'positive', impact: 'moderate' }] },
    ],
  },
  disposition: {
    summary: 'Engaged and curious.',
    components: [
      { name: 'Curiosity', summary: 'Asked good questions.', evidence: [{ detail: 'Asked about the team roadmap', polarity: 'positive', impact: 'moderate' }] },
      { name: 'Demeanor', summary: 'Calm.', tip: 'When Amina pushed back on your estimate, you went quiet; acknowledge the concern and explain your reasoning.', evidence: [{ detail: 'Stayed composed', polarity: 'positive', impact: 'light' }] },
    ],
  },
  concerns: [],
};

function installInterviewGemini(page: any, scenario: any = SCENARIO, evaluation: any = EVALUATION, { closeAfterAnswer = false } = {}) {
  page.context().route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const body = route.request().postDataJSON()?.body;
    const promptText = body?.contents?.[0]?.parts?.[0]?.text || '';
    let text: string;
    if (/evaluating a candidate's performance/i.test(promptText)) {
      text = JSON.stringify(evaluation);
    } else if (/supportive coach/i.test(promptText)) {
      text = JSON.stringify({ feedback: 'Keep practicing.', hints: [], suggestions: [] });
    } else if (/role-playing as the interviewer/i.test(promptText)) {
      // With closeAfterAnswer, the interviewer signs off once the candidate has replied.
      const answered = /I build backend services/.test(promptText);
      text = closeAfterAnswer && answered
        ? JSON.stringify({ replies: [{ speakerKey: 'recruiter', speakerName: 'Amina Farouk', speakerRole: 'Recruiter', text: 'Thanks, we will be in touch.' }], sessionComplete: true, interviewTerminated: false, sessionSummary: 'Went well.' })
        : JSON.stringify({ replies: [{ speakerKey: 'recruiter', speakerName: 'Amina Farouk', speakerRole: 'Recruiter', text: 'Tell me about yourself.' }], sessionComplete: false, interviewTerminated: false, sessionSummary: '' });
    } else {
      text = JSON.stringify(scenario);
    }
    await route.fulfill({ json: { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }] } });
  });
}

function installGradebookRoute(page: any, calls: any[]) {
  page.context().route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const body = await route.request().postDataJSON();
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }
    calls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, postedGrade: null } });
  });
}

test('interview final assessment completion posts a non-autograded suggestion to canvasgradebook', async ({ page }) => {
  const gradebookCalls: any[] = [];

  await initBasicCourse({ page, courseJsonOverride: interviewCourseOverride() });
  installGradebookRoute(page, gradebookCalls);
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: false, finalMode: true }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  await page.getByRole('button', { name: 'Start final interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();

  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();

  await expect.poll(() => gradebookCalls.length).toBe(1);
  const payload = gradebookCalls[0];
  expect(payload.topicType).toBe('interview');
  expect(payload.autoGrade).toBe(false);
  expect(payload.canvasAssignmentId).toBe(777);
  expect(payload.pointsPossible).toBe(100);
  expect(typeof payload.percentCorrect).toBe('number');
  // One score in the comment, the same as the grade, plus the summary and actions.
  expect(payload.feedback).toContain(`Score: ${payload.percentCorrect}/100`);
  expect(payload.feedback.match(/\/100/g)).toHaveLength(1);
  expect(payload.feedback).toContain('You communicated clearly');
  expect(payload.feedback).toContain('When Amina pushed back on your estimate');

  // How to improve: interview-grounded tips for the weakest components first, labeled by component.
  await expect(page.getByTestId('interview-feedback')).toContainText('How to improve');
  const tips = page.getByTestId('interview-improvement-tip');
  await expect(tips).toHaveCount(2);
  await expect(tips.first()).toContainText('Demeanor');
  await expect(tips.first()).toContainText('Beginning');
  await expect(tips.nth(1)).toContainText('Role Knowledge');
  await expect(page.getByTestId('interview-category-competency')).toBeVisible();
  await expect(page.getByTestId('interview-category-disposition')).toBeVisible();
  await expect(page.getByTestId('interview-component')).toHaveCount(7);
  await page.getByTestId('interview-component').filter({ hasText: 'Communication' }).getByRole('button').click();
  await expect(page.getByText('+34 strong')).toBeVisible();
  await expect(page.getByText('Session multiplier')).toHaveCount(0);
});

test('interview evaluation shows concerns such as asking to end the interview', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: false, finalMode: true }));
  installInterviewGemini(page, SCENARIO, { ...EVALUATION, concerns: [{ name: 'Asked to end the interview', severity: 'Major', description: 'Said they did not want to continue.' }] });

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start final interview' }).click();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();

  const concerns = page.getByTestId('interview-concerns');
  await expect(concerns).toContainText('Asked to end the interview');
  await expect(concerns).toContainText('Major');
});

test('interview final ended after the first session warns first and scales the score by sessions completed', async ({ page }) => {
  const gradebookCalls: any[] = [];
  const threeSessions = {
    ...SCENARIO,
    sessions: [
      { title: 'Recruiter Screen', objective: 'Assess communication', interviewerKeys: ['recruiter'], targetQuestionCount: 3 },
      { title: 'Technical Deep Dive', objective: 'Assess depth', interviewerKeys: ['recruiter'], targetQuestionCount: 3 },
      { title: 'Hiring Manager', objective: 'Assess fit', interviewerKeys: ['recruiter'], targetQuestionCount: 3 },
    ],
  };

  await initBasicCourse({ page, courseJsonOverride: interviewCourseOverride() });
  installGradebookRoute(page, gradebookCalls);
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: false, finalMode: true }));
  installInterviewGemini(page, threeSessions);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start final interview' }).click();
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(page.getByText('Tell me about yourself.')).toBeVisible();
  const responseBox = page.getByPlaceholder('Type your response…');
  await responseBox.fill('I build backend services.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('I build backend services.')).toBeVisible();

  // Leaving after the first session warns that the score will be scaled down.
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  const confirmDialog = page.getByRole('dialog');
  await expect(confirmDialog.getByText(/not finished 2 of the 3 interview sessions/)).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Complete', exact: true }).click();

  await expect(page.getByTestId('assessment-coverage-notice')).toContainText('1 of 3 sessions completed');
  // The evidence scores 17; one of three sessions done scales it to 6, and Canvas gets that score.
  await expect(page.getByTestId('interview-total-score')).toHaveText('6 / 100');
  await expect.poll(() => gradebookCalls.length).toBe(1);
  expect(gradebookCalls[0].feedback).toContain('Score: 6/100');
  expect(gradebookCalls[0].percentCorrect).toBe(6);
});

test('interview final with author instructions requires acknowledgment before starting', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: false, finalMode: true, finalInstructions: 'Complete the final **in one sitting**.' }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  // Starting the final shows the instructions instead of starting immediately.
  await page.getByRole('button', { name: 'Start final interview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Final interview instructions' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('final-instructions-content')).toContainText('Complete the final in one sitting.');

  // Cancel leaves without starting; the start button stays disabled until acknowledged.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Start final interview' }).click();
  await expect(dialog).toBeVisible();
  const start = dialog.getByRole('button', { name: 'Start final interview' });
  await expect(start).toBeDisabled();
  await dialog.getByLabel('I have read and understand these instructions.').check();
  await start.click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
});

test('interview practice completion does not sync to canvasgradebook', async ({ page }) => {
  const gradebookCalls: any[] = [];

  await initBasicCourse({ page, courseJsonOverride: interviewCourseOverride() });
  installGradebookRoute(page, gradebookCalls);
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();

  // Give any (incorrect) async sync a moment to fire before asserting it never did.
  await page.waitForTimeout(300);
  expect(gradebookCalls.length).toBe(0);
});

test('interview complete assessment asks for confirmation and Cancel aborts', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();

  // Completing prompts for confirmation instead of finishing immediately.
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  const confirmDialog = page.getByRole('dialog');
  await expect(confirmDialog.getByRole('heading', { name: 'Complete assessment' })).toBeVisible();
  await expect(confirmDialog.getByText(/complete this practice assessment/i)).toBeVisible();

  // Cancelling leaves the run in progress - no evaluation is produced.
  await confirmDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByText('Evaluation Snapshot')).toHaveCount(0);
});

test('interview: after finishing, the chat offers View evaluation (no completion page) and no new practice run', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();

  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  const resultsButton = page.getByRole('button', { name: 'View evaluation' }).first();
  await expect(resultsButton).toBeVisible();
  // Scoped to the chat footer itself (not page-wide) since the persistent top action bar
  // legitimately still offers "New practice run" here - practice mode remains available and
  // the final hasn't been taken. Only the chat footer's own copy should be gone.
  await expect(resultsButton.locator('..').getByRole('button', { name: 'New practice run' })).toHaveCount(0);

  // There is no intermediate "Interview complete" page: the button opens the evaluation directly.
  await resultsButton.click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await expect(page.getByText('Interview complete', { exact: true })).toHaveCount(0);
});

test('interview: when the interviewer closes the last session the learner goes straight to the evaluation', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page, SCENARIO, EVALUATION, { closeAfterAnswer: true });

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(page.getByText('Tell me about yourself.')).toBeVisible();
  const responseBox = page.getByPlaceholder('Type your response…');
  await responseBox.fill('I build backend services.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  // No "Interview complete" page in between: the Evaluation tab opens on its own.
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await expect(page.getByText('Interview complete', { exact: true })).toHaveCount(0);
});

async function completePracticeWithPaste(page: any) {
  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(page.getByText('Tell me about yourself.')).toBeVisible();
  const responseBox = page.getByPlaceholder('Type your response…');
  await responseBox.focus();
  await responseBox.evaluate((el: HTMLTextAreaElement) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'backend services and');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await responseBox.fill('I build backend services and APIs');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('I build backend services and APIs')).toBeVisible();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
}

test('interview: staff see the paste summary on a practice evaluation', async ({ page }) => {
  // The default test user is staff (root).
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);
  await completePracticeWithPaste(page);
  await expect(page.getByTestId('interview-paste-chip')).toHaveText('1 paste · 3 of 6 words');
});

test('interview: a learner never sees the paste summary on their evaluation', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  // Strip the default staff roles so the user is a plain learner.
  await page.route(/.*supabase.co\/rest\/v1\/role(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] });
    await route.fulfill({ status: 201, json: {} });
  });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);
  await completePracticeWithPaste(page);
  await expect(page.getByRole('button', { name: 'All evaluations' })).toHaveCount(0);
  await expect(page.getByTestId('interview-paste-chip')).toHaveCount(0);
});

test('interview: completing the final removes new-practice-run and retake-final options everywhere', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  // Complete a practice run first so there is history to review later.
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();

  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Start final interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();

  // Once the final is complete, neither option should be offered in the action bar.
  await expect(page.getByRole('button', { name: 'New practice run' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start final interview' })).toHaveCount(0);

  // Both runs should now be listed and reviewable - the final one labeled distinctly.
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Final: Backend Engineer Interview/ })).toBeVisible();

  // Reviewing the earlier practice run must not resurrect the start options.
  await page.getByRole('button', { name: /^Backend Engineer Interview/ }).click();
  await expect(page.getByText('Evaluation Snapshot')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'New practice run' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start final interview' })).toHaveCount(0);

  // The final run itself must still be reviewable after viewing a practice run - this is
  // the literal reported bug: only the practice run could be reviewed after the final.
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: /^Final: Backend Engineer Interview/ }).click();
  await page.getByRole('button', { name: 'Evaluation', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
});

// Returns two learners' completed-final interviewUpdate rows for the interview topic so the
// staff "All evaluations" navigator has multiple learners to page through. Other progress
// queries fall through to the default harness handler.
const INTERVIEW_TOPIC_ID = '4c5d6e7f-8a9b-0c1d-2e3f-4a5b6c7d8e9f';
function installFinalEvaluationRows(page: any) {
  page.context().route(/.*supabase.co\/rest\/v1\/progress(\?.+)?/, async (route: any) => {
    const url = route.request().url();
    if (route.request().method() === 'GET' && url.includes('interviewUpdate')) {
      const row = (userId: string, createdAt: string, pasteCount?: number, startedAt?: number) => ({
        id: `iv-${userId}`,
        createdAt,
        userId,
        enrollmentId: 'enroll-' + userId,
        catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
        topicId: INTERVIEW_TOPIC_ID,
        interactionId: null,
        duration: 0,
        type: 'interviewUpdate',
        details: { mode: 'final', interviewState: 'completed', difficulty: 3, masteryScore: 71, evaluation: EVALUATION, ...(pasteCount != null ? { pasteCount, pastedWords: 120, responseWords: 400 } : {}), ...(startedAt != null ? { startedAt } : {}) },
      });
      const rows = [
        // Bud (the current root user) and Sally; the navigator sorts by learner name (Bud, Sally).
        // Bud's final carries a paste count; Sally's row omits the field (legacy → no chip).
        // Bud's final records a start 30 minutes before completion (→ "Total time 30m").
        row('15cb92ef-d2d0-4080-8770-999516448960', '2026-01-02T00:00:00.000Z', 2, Date.parse('2026-01-01T23:30:00.000Z')),
        row('afcfefde-6cab-4d49-bdf8-375972c6de3e', '2026-01-03T00:00:00.000Z'),
      ];
      await route.fulfill({ status: 200, json: rows, headers: { 'content-range': `0-1/2` } });
      return;
    }
    await route.fallback();
  });
}

const BUD_ID = '15cb92ef-d2d0-4080-8770-999516448960';
const SALLY_ID = 'afcfefde-6cab-4d49-bdf8-375972c6de3e';

// Two terms (Fall is current for the test's clock), each with a section; Bud is enrolled in the
// current (Fall) term, Sally in the (future) Winter term. Lets the term filter be exercised:
// default shows only the current-term learner, "All terms" shows both, Winter shows only Sally.
function installTermRoutes(page: any) {
  const catalogId = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  const future = new Date(Date.now() + 30 * 864e5);
  const past = new Date(Date.now() - 30 * 864e5);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  page.context().route(/.*supabase.co\/rest\/v1\/term(\?.+)?/, async (route: any) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ json: [
      { id: 'term-fall', catalogId, title: 'Fall', startDate: iso(past), endDate: iso(future) },
      { id: 'term-winter', catalogId, title: 'Winter', startDate: iso(new Date(Date.now() + 60 * 864e5)), endDate: iso(new Date(Date.now() + 120 * 864e5)) },
    ] });
  });
  page.context().route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ json: [
      { id: 'sec-fall', catalogId, termId: 'term-fall', title: 'Fall section', scheduleId: null, attendanceEnabled: false },
      { id: 'sec-winter', catalogId, termId: 'term-winter', title: 'Winter section', scheduleId: null, attendanceEnabled: false },
    ] });
  });
  page.context().route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    const url = route.request().url();
    // Only the course-wide roster query (catalogId filter, no learnerId filter) returns both
    // learners with their sections; the per-learner lookup used during course load falls through.
    if (route.request().method() === 'GET' && !url.includes('learnerId=eq.')) {
      await route.fulfill({ json: [
        { id: 'enroll-bud', catalogId, learnerId: BUD_ID, sectionId: 'sec-fall', settings: {}, progress: { mastery: 0 } },
        { id: 'enroll-sally', catalogId, learnerId: SALLY_ID, sectionId: 'sec-winter', settings: {}, progress: { mastery: 0 } },
      ] });
      return;
    }
    await route.fallback();
  });
}

test('interview: a staff member can page through every learner\'s final evaluation', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  installFinalEvaluationRows(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  // The staff-only tab is present even before this staff member starts a run of their own.
  const reviewTab = page.getByRole('button', { name: 'All evaluations' });
  await expect(reviewTab).toBeVisible();
  await reviewTab.click();

  // First learner (Bud) shows, with navigation reflecting two learners.
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await expect(page.getByTestId('review-learner-name')).toHaveText('Bud');
  await expect(page.getByText('1 of 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous learner' })).toBeDisabled();
  // Staff-only paste count: Bud's final recorded 2 pastes.
  await expect(page.getByText('2 pastes · 120 of 400 words')).toBeVisible();
  // Completion date + total time live in the shared Evaluation Snapshot (learners see it too).
  await expect(page.getByTestId('interview-evaluation-completion')).toContainText('Completed');
  await expect(page.getByTestId('interview-evaluation-completion')).toContainText('Total time 30m');

  // Advance to the second learner (Sally); Next then disables at the end.
  await page.getByRole('button', { name: 'Next learner' }).click();
  await expect(page.getByText('2 of 2')).toBeVisible();
  // Sally's legacy row has no recorded or derivable start → completion shown, no total time.
  await expect(page.getByTestId('interview-evaluation-completion')).not.toContainText('Total time');
  await expect(page.getByTestId('review-learner-name')).toHaveText('Sally');
  await expect(page.getByRole('button', { name: 'Next learner' })).toBeDisabled();
  // Sally's row predates the field → no paste chip shown.
  await expect(page.getByText('pastes')).toHaveCount(0);

  // Previous returns to the first learner.
  await page.getByRole('button', { name: 'Previous learner' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await expect(page.getByTestId('review-learner-name')).toHaveText('Bud');
});

test('interview: Observe from the evaluation review drops into that learner and hides the review tab', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  installFinalEvaluationRows(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'All evaluations' }).click();

  // Move to Sally, then observe her from the review affordance.
  await page.getByRole('button', { name: 'Next learner' }).click();
  await expect(page.getByTestId('review-learner-name')).toHaveText('Sally');
  await page.getByRole('button', { name: 'Observe' }).click();

  // The classroom enters observe mode for that learner, and the staff-only review tab is
  // gone (the staff member is now scoped to the single observed learner).
  await expect(page.getByText(/Observe mode is active for/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exit observe' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All evaluations' })).toHaveCount(0);

  // Exiting observe restores the staff view and the review tab.
  await page.getByRole('button', { name: 'Exit observe' }).click();
  await expect(page.getByText(/Observe mode is active for/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'All evaluations' })).toBeVisible();
});

test('interview: the evaluation review filters by term, defaulting to the current term', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  installFinalEvaluationRows(page);
  installTermRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'All evaluations' }).click();

  // Default is the current term (Fall) → only Bud (enrolled in Fall) is shown.
  const termSelect = page.getByRole('combobox', { name: 'Filter by term' });
  await expect(termSelect).toHaveValue('term-fall');
  await expect(page.getByTestId('review-learner-name')).toHaveText('Bud');
  await expect(page.getByText('1 of 1')).toBeVisible();

  // All terms → both learners.
  await termSelect.selectOption('');
  await expect(page.getByText('1 of 2')).toBeVisible();

  // Winter term → only Sally.
  await termSelect.selectOption('term-winter');
  await expect(page.getByTestId('review-learner-name')).toHaveText('Sally');
  await expect(page.getByText('1 of 1')).toBeVisible();
});

test('interview: the evaluation review filters by learner', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  installFinalEvaluationRows(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'All evaluations' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();

  // Typing part of a name or email keeps only matching learners; there is no refresh button.
  const learnerFilter = page.getByRole('searchbox', { name: 'Filter by learner' });
  await learnerFilter.fill('sal');
  await expect(page.getByTestId('review-learner-name')).toHaveText('Sally');
  await expect(page.getByText('1 of 1')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Observe' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh evaluations' })).toHaveCount(0);

  // No match keeps the filter bar in place (focus stays in the box) and shows 0 of 0.
  await learnerFilter.fill('nobody');
  await expect(page.getByText('No matching learners.')).toBeVisible();
  await expect(page.getByText('0 of 0')).toBeVisible();
  await expect(learnerFilter).toBeFocused();

  // Clearing the filter pages through both again.
  await learnerFilter.fill('');
  await expect(page.getByText('1 of 2')).toBeVisible();
});

test('interview: Enter adds a line instead of sending; Send or Ctrl/Cmd+Enter sends', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(page.getByText('Tell me about yourself.')).toBeVisible();

  const responseBox = page.getByPlaceholder('Type your response…');
  await responseBox.fill('First line');
  await responseBox.press('Enter');
  await responseBox.pressSequentially('second line');
  // The regression: a stray Enter sent a half-written answer (and could finish the session).
  // Sending clears the box, so the text still being there means nothing was sent.
  await expect(responseBox).toHaveValue('First line\nsecond line');

  await responseBox.press('ControlOrMeta+Enter');
  await expect(responseBox).toHaveValue('');
  await expect(page.getByText(/First line\s*second line/)).toBeVisible();
});

test('interview: an unsent response survives switching tabs and is cleared once sent', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(page.getByText('Tell me about yourself.')).toBeVisible();

  const responseBox = page.getByPlaceholder('Type your response…');
  // Simulate pasting three words, then finish typing around them.
  await responseBox.focus();
  await responseBox.evaluate((el: HTMLTextAreaElement) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'backend services and');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await responseBox.fill('I build backend services and');

  // Viewing the scenario unmounts the chat; coming back must restore the half-written response.
  await page.getByRole('button', { name: 'Scenario', exact: true }).click();
  await expect(responseBox).toHaveCount(0);
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(responseBox).toHaveValue('I build backend services and');

  // The draft is kept in localStorage so it would also survive a reload / closed browser.
  const storedDraft = async () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('masteryls:chatDraft:')).map((k) => JSON.parse(localStorage.getItem(k) || '{}').text));
  expect(await storedDraft()).toEqual(['I build backend services and']);
  // The paste tally (count + pasted words) rides along with the saved draft.
  const storedTally = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('masteryls:chatDraft:')).map((k) => { const d = JSON.parse(localStorage.getItem(k) || '{}'); return [d.pasteCount, d.pastedWords]; }));
  expect(storedTally).toEqual([[1, 3]]);

  await responseBox.fill('I build backend services and APIs.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('I build backend services and APIs.')).toBeVisible();
  await expect(responseBox).toHaveValue('');
  await expect.poll(storedDraft).toEqual([]);
});

test('interview: an in-progress final is restored after leaving the topic and cannot be restarted', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  const store = installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  // A completed practice run, then a final that is still in progress.
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Start final interview' }).click();
  await expect(page.getByText('Final interview', { exact: true })).toBeVisible();
  const finalRunFile = () => [...store.files.keys()].filter((k) => k.includes('interview-run-')).length;
  await expect.poll(finalRunFile).toBe(2);

  // Leave the topic and come back: the regression restored the completed practice run instead,
  // whose "Start final interview" button then replaced the in-progress final.
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mock Interview', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Mock Interview', exact: true }).click();
  await expect(page.getByText('Final interview', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start final interview' })).toHaveCount(0);

  // Reviewing the old practice run must not offer to start another final either.
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: /^Backend Engineer Interview/ }).click();
  await expect(page.getByRole('button', { name: 'Start final interview' })).toHaveCount(0);
  const index = JSON.parse(store.files.get([...store.files.keys()].find((k) => k.endsWith('/interview.json'))!)!);
  expect(index.finalRunId).toBeTruthy();
  expect(index.selectedPracticeRunId).toBeNull();
});

test('interview: a failed state read shows an error and never overwrites the saved runs', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  const store = installTopicStateStore(page, { failReads: true });

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  await expect(page.getByRole('alert')).toContainText("Your interview couldn't be loaded");
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start practice interview' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start final interview' })).toHaveCount(0);
  expect(store.uploads).toEqual([]);
});

test('interview: an unfinished practice run has no Cancel and blocks every other start until completed', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start practice interview' }).click();

  // Same header as a final: a mode label and Complete assessment, no Cancel.
  await expect(page.getByText('Practice interview', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);

  // No other interview can start while this one is open, and the overview says why.
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page.getByText(/Finish your in-progress practice interview/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Start practice interview|New practice run/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start final interview' })).toHaveCount(0);

  // Leaving and returning lands on the unfinished run.
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mock Interview', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Mock Interview', exact: true }).click();
  await expect(page.getByText('Practice interview', { exact: true })).toBeVisible();

  // Completing it unlocks both starts again.
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New practice run' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start final interview' })).toBeVisible();
});

test('interview: a brief connection drop while saving is retried without the learner noticing', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);
  const store = installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  store.failNextUploads = 1;
  await page.getByRole('button', { name: 'Start practice interview' }).click();

  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(store.failedUploads.length).toBe(1);
  await expect.poll(() => [...store.files.keys()].some((k) => k.endsWith('/interview.json'))).toBe(true);
  expect(store.danglingIndexEntries).toEqual([]);
});

test('interview: a failed save keeps the conversation on screen, warns, and saves on Try again', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: false }));
  installInterviewGemini(page);
  const store = installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();
  await page.getByRole('button', { name: 'Start practice interview' }).click();
  await page.getByRole('button', { name: 'Interview', exact: true }).click();
  await expect(page.getByText('Tell me about yourself.')).toHaveCount(1);

  // The connection drops for longer than the retries cover.
  store.offline = true;
  const responseBox = page.getByPlaceholder('Type your response…');
  await responseBox.fill('I build backend services.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  // The regression: the interviewer's reply was generated but never shown, with no warning.
  await expect(page.getByText('Tell me about yourself.')).toHaveCount(2);
  const warning = page.getByRole('alert');
  await expect(warning).toContainText("Couldn't save your latest work");

  store.offline = false;
  await warning.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const runFile = [...store.files.entries()].find(([k]) => k.includes('/interview-run-'))?.[1] || '';
  expect(runFile).toContain('I build backend services.');
  expect(store.danglingIndexEntries).toEqual([]);
});

test('interview: starting or completing only happens once it is saved', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: plainCourseOverride() });
  installInterviewRoutes(page, interviewMarkdown({ practiceMode: true, finalMode: true }));
  installInterviewGemini(page);
  const store = installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Mock Interview').click();

  // Start fails: nothing opens, and no index is written that points at the unsaved run.
  store.offline = true;
  await page.getByRole('button', { name: 'Start final interview' }).click();
  await expect(page.getByRole('alert')).toContainText("Couldn't start the interview");
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toHaveCount(0);
  expect([...store.files.keys()].some((k) => k.endsWith('/interview.json'))).toBe(false);
  expect(store.danglingIndexEntries).toEqual([]);

  store.offline = false;
  await page.getByRole('button', { name: 'Start final interview' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Complete fails: the run stays in progress so the learner can complete it again.
  store.offline = true;
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText("Couldn't complete the assessment");
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByText('Evaluation Snapshot')).toHaveCount(0);

  store.offline = false;
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(store.danglingIndexEntries).toEqual([]);
});
