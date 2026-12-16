import { test, expect } from './fixtures';
import { initBasicCourse, navigateToDashboard } from './testInit';

const LEARNER_ID = '15cb92ef-d2d0-4080-8770-999516448960';
const KYLE_LEARNER_ID = '34df7526-484c-41d9-b905-7a4d0d92c14c';
const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';

// The edge function returns identity + progress (trimmed for the list, full for a single learner)
// and does no sorting/search/pagination - the client derives metrics and does all of that locally.
// `staffIds` mirrors the edge function marking enrolled course staff (root/editor/mentor) isStaff.
function mockGradebookOverview(page: any, { staffIds = [] as string[] } = {}) {
  const requests: any[] = [];
  return page.route(/.*supabase.co\/functions\/v1\/masteryoverview(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    if (route.request().method() !== 'POST') {
      throw new Error(`Unexpected masteryoverview method ${route.request().method()}`);
    }

    const payload = await route.request().postDataJSON();
    requests.push(payload);
    const learnerId = String(payload?.learnerId || '');
    // Mirror the edge function: attendedCount is only returned when the roster asks for it.
    const attendance = payload?.includeAttendance === true ? { [LEARNER_ID]: 3, [KYLE_LEARNER_ID]: 0 } : null;
    const allRows = [
      {
        enrollmentId: 'enroll-bud',
        learnerId: LEARNER_ID,
        learnerName: 'Bud',
        learnerEmail: 'bud@cow.com',
        progress: { 'topic-a': { completedCount: 0, timeSpent: 100 }, 'topic-b': { completedCount: 0, timeSpent: 48, examCompleted: true } },
      },
      {
        enrollmentId: 'enroll-kyle',
        learnerId: KYLE_LEARNER_ID,
        learnerName: 'Kyle Robinson',
        learnerEmail: 'krobin37@byu.edu',
        sectionId: 'sec-kyle',
        progress: {},
      },
    ]
      .map((row) => ({ ...row, isStaff: staffIds.includes(row.learnerId) }))
      .map((row) => (attendance ? { ...row, attendedCount: attendance[row.learnerId] ?? 0 } : row));
    const rows = learnerId ? allRows.filter((row) => row.learnerId === learnerId) : allRows;

    await route.fulfill({
      status: 200,
      json: { rows, totalCount: rows.length },
    });
  }).then(() => requests);
}

// Builds a two-page dataset (60 rows; the view paginates locally at 50/page). The globally
// alphabetically-first learner ("Aaron Aardvark") is placed LAST, and also given the globally
// SMALLEST time-spent, so that in default order it lands on page 2 - letting a test prove that
// sorting reorders the whole dataset rather than just the rows already on the current page.
// Each row carries a progress blob so the client derives a distinct Time Spent (course-independent).
function buildSortableRows() {
  const rows: any[] = [];
  const makeRow = (i: number, name: string, email: string, timeSpent: number) => ({
    enrollmentId: `enroll-${i}`,
    learnerId: `aaaaaaaa-aaaa-aaaa-aaaa-${String(i).padStart(12, '0')}`,
    learnerName: name,
    learnerEmail: email,
    progress: { 'topic-a': { completedCount: 0, timeSpent } },
  });

  rows.push(makeRow(0, 'Zelda Zimmerman', 'zelda@test.edu', 1000));
  for (let i = 1; i <= 58; i++) {
    rows.push(makeRow(i, `Learner ${String(i).padStart(2, '0')}`, `learner${String(i).padStart(2, '0')}@test.edu`, 1000 + i));
  }
  // Aaron: alphabetically first AND smallest time-spent, but last in default order (page 2).
  rows.push(makeRow(59, 'Aaron Aardvark', 'aaron@test.edu', 1));
  return rows;
}

// The edge function returns the whole roster unsorted/unpaginated; the client does both locally.
function mockSortableOverview(page: any) {
  const requests: any[] = [];
  const allRows = buildSortableRows();
  return page.route(/.*supabase.co\/functions\/v1\/masteryoverview(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    if (route.request().method() !== 'POST') {
      throw new Error(`Unexpected masteryoverview method ${route.request().method()}`);
    }

    const payload = await route.request().postDataJSON();
    requests.push(payload);

    await route.fulfill({
      status: 200,
      json: { rows: allRows, totalCount: allRows.length },
    });
  }).then(() => requests);
}

test('masteryview sorts across the full dataset, not just the current page', async ({ page }) => {
  await initBasicCourse({ page });
  const overviewRequests = await mockSortableOverview(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  await expect(page.getByLabel('Filter learner')).toBeVisible();

  // The whole roster is fetched in a single request; sorting and paging never fetch again.
  await expect.poll(() => overviewRequests.length).toBe(1);

  // Default (unsorted) page 1 shows the default-first learner; the global alphabetical first
  // ("Aaron Aardvark") is on page 2, so it must NOT be visible yet.
  await expect(page.getByRole('cell', { name: 'Zelda Zimmerman', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Aaron Aardvark', exact: true })).toHaveCount(0);

  // Click the Learner header -> ascending by name. The client sorts the whole dataset it holds,
  // so the page-2 learner is pulled to the top of page 1. A current-page-only sort could not.
  await page.getByRole('button', { name: 'Learner', exact: true }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Aaron Aardvark');
  await expect(page.getByRole('cell', { name: 'Zelda Zimmerman', exact: true })).toHaveCount(0);

  // Click again -> descending. The global last name now leads page 1.
  await page.getByRole('button', { name: 'Learner', exact: true }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Zelda Zimmerman');
  await expect(page.getByRole('cell', { name: 'Aaron Aardvark', exact: true })).toHaveCount(0);

  // Still just the one fetch after all that sorting.
  await expect.poll(() => overviewRequests.length).toBe(1);
});

test('mastery roster tabs reflect the active tab in the URL (and a tab deep-link opens it)', async ({ page }) => {
  await initBasicCourse({ page });
  await mockGradebookOverview(page);
  await page.route(/.*supabase.co\/rest\/v1\/rpc\/topic_views_evidence(\?.+)?/, (route: any) => route.fulfill({ status: 200, json: { status: 'available', topics: [], total: 0, totalSeconds: 0 } }));

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  // Default is the roster; switching tabs writes ?tab to the URL.
  await expect(page.getByLabel('Filter learner')).toBeVisible();
  await page.getByRole('button', { name: 'Metrics' }).click();
  await expect(page).toHaveURL(/[?&]tab=metrics/);
  await page.getByRole('button', { name: 'Pulses' }).click();
  await expect(page).toHaveURL(/[?&]tab=pulses/);

  // A direct ?tab deep-link opens that tab on load.
  await page.goto(`/course/${COURSE_ID}/mastery?tab=metrics`);
  await expect(page.getByTestId('metrics-panel')).toBeVisible();
});

test('masteryview numeric sort spans all pages and resets to page one', async ({ page }) => {
  await initBasicCourse({ page });
  await mockSortableOverview(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  await expect(page.getByLabel('Filter learner')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Zelda Zimmerman', exact: true })).toBeVisible();

  // Pagination controls appear both above and below the list.
  await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(2);

  // Advance to page 2 so we can prove sorting snaps back to page 1 (either Next button works).
  await page.getByRole('button', { name: 'Next' }).first().click();
  await expect(page.getByText('Page 2').first()).toBeVisible();

  // Ascending Time Spent: Aaron has the globally smallest time (and sits on page 2 by default),
  // so sorting pulls it to the top of page 1 - and paging resets to page 1.
  await page.getByRole('button', { name: 'Time Spent' }).click();
  await expect(page.getByText('Page 1').first()).toBeVisible();
  await expect(page.locator('tbody tr').first()).toContainText('Aaron Aardvark');
});

// The course has two sections; the overview mock emulates the edge function's server-side section
// scope by filtering on the sectionId the client sends. Registers the section-table read (so the
// Section dropdown appears) and the roster edge function. Returns the captured roster requests.
async function mockSectionRoster(page: any) {
  const requests: any[] = [];
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({
      json: [
        { id: 'sec-a', title: 'Section A', scheduleId: 'sch-a' },
        { id: 'sec-b', title: 'Section B', scheduleId: 'sch-b' },
      ],
    });
  });
  await page.route(/.*supabase.co\/functions\/v1\/masteryoverview(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const payload = await route.request().postDataJSON();
    requests.push(payload);
    const allRows = [
      { enrollmentId: 'e-a', learnerId: 'l-a', learnerName: 'Alpha Learner', learnerEmail: 'alpha@test.edu', sectionId: 'sec-a', progress: {} },
      { enrollmentId: 'e-b', learnerId: 'l-b', learnerName: 'Beta Learner', learnerEmail: 'beta@test.edu', sectionId: 'sec-b', progress: {} },
    ];
    let rows = allRows;
    if (payload?.sectionId) rows = rows.filter((r) => r.sectionId === payload.sectionId);
    await route.fulfill({ status: 200, json: { rows, totalCount: rows.length } });
  });
  return requests;
}

test('masteryview filters the roster by section (server-side)', async ({ page }) => {
  await initBasicCourse({ page });
  const requests = await mockSectionRoster(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  await expect(page.getByLabel('Filter learner')).toBeVisible();
  // Default is "All sections": both learners show.
  await expect(page.getByText('Total learners: 2')).toBeVisible();

  // Scope to Section B: the server returns only that section's learner, and the client sends the
  // sectionId (refetch) rather than filtering locally.
  await page.getByLabel('Section').selectOption({ label: 'Section B' });
  await expect(page.getByText('Total learners: 1')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Beta Learner', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Alpha Learner', exact: true })).toHaveCount(0);
  await expect.poll(() => requests.some((r) => r.sectionId === 'sec-b')).toBe(true);

  // Back to all sections refetches the whole roster.
  await page.getByLabel('Section').selectOption({ label: 'All sections' });
  await expect(page.getByText('Total learners: 2')).toBeVisible();
});

test('masteryview reads a section filter from the URL', async ({ page }) => {
  await initBasicCourse({ page });
  const requests = await mockSectionRoster(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery?section=sec-b`);

  await expect(page.getByLabel('Section')).toHaveValue('sec-b');
  await expect(page.getByText('Total learners: 1')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Beta Learner', exact: true })).toBeVisible();
  await expect.poll(() => requests.some((request) => request.sectionId === 'sec-b')).toBe(true);
});

test('masteryview loads learner overview for accessible course', async ({ page }) => {
  await initBasicCourse({ page });
  const overviewRequests = await mockGradebookOverview(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  await expect(page.getByLabel('Filter learner')).toBeVisible();
  // The whole roster arrives in one request; both learners are listed and counted locally.
  await expect(page.getByText('bud@cow.com')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Kyle Robinson', exact: true })).toBeVisible();
  await expect(page.getByText('Total learners: 2')).toBeVisible();

  // Filtering is client-side: no extra request, just a local filter + recount.
  await page.getByLabel('Filter learner').fill('kyle');
  await expect(page.getByRole('cell', { name: 'Kyle Robinson', exact: true })).toBeVisible();
  await expect(page.getByText('bud@cow.com')).toHaveCount(0);
  await expect(page.getByText('Matching learners: 1')).toBeVisible();
  await expect.poll(() => overviewRequests.filter((r) => !r.learnerId).length).toBe(1);

  // Navigate to learner gradebook (this issues the single-learner full-blob request).
  await page.getByRole('cell', { name: 'Kyle Robinson', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Instruction Item' })).toBeVisible();
});

test('roster enrollment dialog moves a learner to another section', async ({ page }) => {
  await initBasicCourse({ page });
  await mockGradebookOverview(page);
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [
      { id: 'sec-kyle', catalogId: COURSE_ID, title: 'Section A' },
      { id: 'sec-b', catalogId: COURSE_ID, title: 'Section B' },
    ] });
  });
  let sectionUpdate: any = null;
  let enrollmentDeleted = false;
  await page.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'PATCH') {
      sectionUpdate = route.request().postDataJSON();
      await route.fulfill({ status: 204 });
      return;
    }
    if (route.request().method() === 'DELETE') {
      enrollmentDeleted = true;
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fallback();
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);
  const optionsButton = page.getByRole('button', { name: 'Manage enrollment for Kyle Robinson' });
  await expect(optionsButton).toBeVisible();
  await optionsButton.click();

  const dialog = page.getByRole('dialog', { name: 'Manage enrollment' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Unenroll' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Move learner' })).toBeDisabled();
  await expect(dialog.getByLabel('Move to section').locator('option[value="sec-kyle"]')).toHaveCount(0);
  // Kyle is a learner (not course staff), so he can't be taken out of every section.
  await expect(dialog.getByLabel('Move to section').locator('option', { hasText: 'No section' })).toHaveCount(0);
  await dialog.getByLabel('Move to section').selectOption('sec-b');
  await dialog.getByRole('button', { name: 'Move learner' }).click();

  await expect(dialog).not.toBeVisible();
  expect(sectionUpdate).toEqual({ sectionId: 'sec-b' });
  await expect(page.getByRole('cell', { name: 'Kyle Robinson', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Manage enrollment for Kyle Robinson' }).click();
  await page.getByRole('dialog', { name: 'Manage enrollment' }).getByRole('button', { name: 'Unenroll' }).click();
  await expect(page.getByRole('cell', { name: 'Kyle Robinson', exact: true })).toHaveCount(0);
  expect(enrollmentDeleted).toBe(true);
});

test('staff get Canvas grades and can save learner feedback as a pulse', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: { externalRefs: { canvasCourseId: '12345' } } });
  await mockGradebookOverview(page);

  await page.route(/.*supabase.co\/rest\/v1\/term(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [{ id: 'term-fall', catalogId: COURSE_ID, title: 'Fall 2026', startDate: '2026-09-01', endDate: '2026-12-18', createdAt: '2026-09-01T00:00:00Z' }] });
  });
  // The learner pulse view locks to the learner's enrollment term, resolved via their section.
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [{ id: 'sec-kyle', catalogId: COURSE_ID, termId: 'term-fall', title: 'Section A' }] });
  });
  const savedPulses: any[] = [];
  let insertedPulse: any = null;
  await page.route(/.*supabase.co\/rest\/v1\/pulse(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: savedPulses });
      return;
    }
    if (route.request().method() === 'POST') {
      const values = route.request().postDataJSON()[0];
      insertedPulse = { id: 'feedback-pulse-1', createdAt: '2026-11-07T12:00:00Z', ...values };
      savedPulses.unshift(insertedPulse);
      await route.fulfill({ status: 201, json: insertedPulse });
      return;
    }
    throw new Error(`Unexpected pulse request: ${route.request().method()}`);
  });
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ subject: 'Checking in on your progress', body: 'Hello Kyle,\n\nYou have a clear next step in the course.\n\nBest,\nBud' }) }], role: 'model' } }] } });
  });

  // Resolve the learner's numeric Canvas user id for the grades link.
  let lookupPayload: any = null;
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const payload = await route.request().postDataJSON();
    if (payload?.mode === 'userLookup') {
      lookupPayload = payload;
      await route.fulfill({ status: 200, json: { ok: true, canvasUserId: 777 } });
      return;
    }
    await route.fulfill({ status: 200, json: { ok: true, eligible: false } });
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);
  await expect(page.getByLabel('Filter learner')).toBeVisible();
  await page.getByRole('cell', { name: 'Kyle Robinson', exact: true }).click();

  // The link is a real anchor (right-clickable / opens in a new tab) to the learner's Canvas grades.
  const gradesLink = page.getByRole('link', { name: 'Canvas', exact: true });
  await expect(gradesLink).toHaveAttribute('href', 'https://byu.instructure.com/courses/12345/grades/777');
  await expect(gradesLink).toHaveAttribute('target', '_blank');
  await expect(page.getByTestId('learner-overview-actions').getByRole('button', { name: 'Feedback' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Pulses', exact: true }).click();
  const feedbackButton = page.getByRole('button', { name: 'Feedback', exact: true });
  await expect(feedbackButton).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take pulse' })).toBeVisible();
  // Learner pulses lock to the enrollment term: a static label, not a chooser.
  await expect(page.getByText('Term: Fall 2026')).toBeVisible();
  await expect(page.getByLabel('Pulse term')).toHaveCount(0);
  await feedbackButton.click();
  await expect(page.getByRole('button', { name: /Pulse 1.*Feedback/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Checking in on your progress' })).toBeVisible();
  await expect(page.getByText('You have a clear next step in the course.')).toBeVisible();
  expect(insertedPulse?.pulseType).toBe('feedback');
  expect(insertedPulse?.targetType).toBe('learner');
  expect(insertedPulse?.targetId).toBe(KYLE_LEARNER_ID);

  // The lookup identified the learner by email and was scoped to the MasteryLS course (catalogId).
  expect(lookupPayload?.courseId).toBe('12345');
  expect(lookupPayload?.catalogId).toBe(COURSE_ID);
  expect(lookupPayload?.learnerEmail).toBe('krobin37@byu.edu');
});

test('no Canvas grades link when the course is not linked to Canvas', async ({ page }) => {
  await initBasicCourse({ page });
  await mockGradebookOverview(page);

  // Learner pulses lock to the learner's enrollment term (section → term), so provide both.
  await page.route(/.*supabase.co\/rest\/v1\/term(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [{ id: 'term-fall', catalogId: COURSE_ID, title: 'Fall 2026', startDate: '2026-09-01', endDate: '2026-12-18', createdAt: '2026-09-01T00:00:00Z' }] });
  });
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [{ id: 'sec-kyle', catalogId: COURSE_ID, termId: 'term-fall', title: 'Section A' }] });
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);
  await expect(page.getByLabel('Filter learner')).toBeVisible();
  await page.getByRole('cell', { name: 'Kyle Robinson', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Kyle Robinson' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Canvas', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Pulses', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Feedback', exact: true })).toBeVisible();
});

test('staff opens the Canvas tab to see the learner Canvas grade breakdown', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: { externalRefs: { canvasCourseId: '12345' } } });
  await mockGradebookOverview(page);

  let gradesPayload: any = null;
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const payload = await route.request().postDataJSON();
    if (payload?.mode === 'userLookup') {
      await route.fulfill({ status: 200, json: { ok: true, canvasUserId: 777 } });
      return;
    }
    if (payload?.mode === 'grades') {
      gradesPayload = payload;
      await route.fulfill({
        status: 200,
        json: {
          ok: true,
          found: true,
          overall: { score: 88, grade: 'B+' },
          assignments: [
            { name: 'HTML lab', score: 18, pointsPossible: 20, grade: '18' },
            { name: 'Midterm', score: 72, pointsPossible: 100, grade: '72' },
          ],
        },
      });
      return;
    }
    await route.fulfill({ status: 200, json: { ok: true } });
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery/learner/${LEARNER_ID}`);

  // The Canvas tab appears once the learner resolves in Canvas; opening it lazy-loads the grades.
  await page.getByRole('button', { name: 'Canvas', exact: true }).click();
  const panel = page.getByTestId('canvas-grades-panel');
  await expect(panel).toContainText('Overall:');
  await expect(panel).toContainText('88%');
  await expect(panel).toContainText('B+');
  await expect(panel).toContainText('HTML lab');
  await expect(panel).toContainText('18 / 20');
  await expect(panel).toContainText('Midterm');

  // The grades request is scoped to the Canvas course and identifies the learner by email.
  expect(gradesPayload?.courseId).toBe('12345');
  expect(gradesPayload?.catalogId).toBe(COURSE_ID);
  expect(gradesPayload?.learnerEmail).toBe('bud@cow.com');
});

test('mentor can view course mastery and observe learners without edit controls', async ({ page }) => {
  await initBasicCourse({ page });
  await page.context().route(/.*supabase.co\/rest\/v1\/role(\?.+)?/, async (route: any) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: [
        {
          user: LEARNER_ID,
          right: 'mentor',
          object: COURSE_ID,
          settings: {},
        },
      ],
    });
  });
  await mockGradebookOverview(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  await expect(page.getByLabel('Filter learner')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Observe Bud' })).toBeVisible();
  await page.getByRole('button', { name: 'User Menu' }).click();
  await expect(page.getByRole('button', { name: 'New course' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Link course' })).not.toBeVisible();
});

test('learner masteryview shows learner summary and topic detail', async ({ page }) => {
  await initBasicCourse({ page });
  await mockGradebookOverview(page);

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery/learner/${LEARNER_ID}`);

  const overview = page.getByTestId('learner-overview');
  await expect(page.getByText('bud@cow.com')).toBeVisible();
  await expect(overview.getByTestId('learner-overview-actions')).toHaveClass(/flex-wrap/);
  await expect(overview.getByText('bud@cow.com')).toHaveClass(/w-full/);
  await expect(page.getByRole('button', { name: 'Topic Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Instruction Item' })).toBeVisible();
  await expect(page.getByText('Last Interaction Timeline')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: /search learner/i })).not.toBeVisible();

  // A staff member can jump straight into observing this learner from the drill-down header.
  await expect(page.getByRole('button', { name: 'Observe' })).toBeVisible();
});

test('learner stays on the mastery view after a browser refresh', async ({ page }) => {
  await initBasicCourse({ page });
  await mockGradebookOverview(page);
  // A plain learner: enrolled in the course but not root/editor/mentor.
  await page.route(/.*supabase.co\/rest\/v1\/role(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [] });
      return;
    }
    await route.fulfill({ status: 201, json: {} });
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);
  // The learner sees their own mastery view (Topic Activity tab), not the roster.
  await expect(page.getByRole('button', { name: 'Topic Activity', exact: true })).toBeVisible();

  // Persist a collapsed classroom sidebar before refreshing the synthetic mastery route.
  await page.evaluate((courseId) => {
    const key = `uiSettings-${courseId}`;
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    localStorage.setItem(key, JSON.stringify({ ...saved, sidebarVisible: 'start' }));
  }, COURSE_ID);

  await page.reload();

  // Regression: a refresh must keep the learner on /mastery (the enrollment is resolved before the
  // mastery topic is gated), not fall through to the default topic view.
  await expect(page).toHaveURL(new RegExp(`/course/${COURSE_ID}/mastery$`));
  await expect(page.getByRole('button', { name: 'Topic Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Topics', exact: true })).toHaveCount(0);
});

test('masteryview shows course attendance and a learner attendance history when attendance is enabled', async ({ page }) => {
  await initBasicCourse({ page });
  // Attendance is enabled per section now (not course.settings.attendance).
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [{ id: 'b1111111-0000-4000-8000-000000000001', catalogId: COURSE_ID, title: 'Section A', scheduleId: null, attendanceEnabled: true }] });
  });
  await mockGradebookOverview(page);
  const sessions = [
    { id: 'a77e0da7-0000-4000-8000-000000000001', openedAt: '2026-10-06T15:00:00Z', closedAt: '2026-10-06T15:10:00Z', questions: [], attendeeCount: 2 },
    { id: 'a77e0da7-0000-4000-8000-000000000002', openedAt: '2026-10-08T15:00:00Z', closedAt: '2026-10-08T15:10:00Z', questions: [], attendeeCount: 1 },
  ];
  await page.route(/.*supabase.co\/rest\/v1\/rpc\/attendance_sessions(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: { enrolledCount: 2, sessions } });
  });
  await page.route(/.*supabase.co\/rest\/v1\/progress(\?.+)?/, async (route: any) => {
    if (decodeURIComponent(route.request().url()).includes('type=in.(attendance)')) {
      await route.fulfill({ json: [{ id: 'p1', userId: LEARNER_ID, interactionId: sessions[0].id, type: 'attendance', createdAt: sessions[0].openedAt, details: {} }] });
      return;
    }
    await route.fallback();
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  // The course attendance chart is NOT duplicated here - it lives on the Attendance view. The roster
  // still carries a per-learner attended-class count column when attendance is enabled.
  await expect(page.getByTestId('course-attendance-chart')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Classes Attended' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Bud/ })).toContainText('3');

  await page.goto(`/course/${COURSE_ID}/mastery/learner/${LEARNER_ID}`);
  await page.getByRole('button', { name: 'Attendance', exact: true }).click();
  await expect(page.getByTestId('learner-attendance-chart')).toContainText('Attended 1 class');
});

test('roster enrollment dialog can take course staff out of their section', async ({ page }) => {
  await initBasicCourse({ page });
  // The server marks Kyle as course staff (e.g. a mentor).
  await mockGradebookOverview(page, { staffIds: [KYLE_LEARNER_ID] });
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [
      { id: 'sec-kyle', catalogId: COURSE_ID, title: 'Section A' },
      { id: 'sec-b', catalogId: COURSE_ID, title: 'Section B' },
    ] });
  });
  let sectionUpdate: any = null;
  await page.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'PATCH') {
      sectionUpdate = route.request().postDataJSON();
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fallback();
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);
  await page.getByRole('button', { name: 'Manage enrollment for Kyle Robinson' }).click();
  const dialog = page.getByRole('dialog', { name: 'Manage enrollment' });
  const select = dialog.getByLabel('Move to section');
  await expect(select.locator('option', { hasText: 'No section (staff)' })).toHaveCount(1);
  await select.selectOption({ label: 'No section (staff)' });
  await dialog.getByRole('button', { name: 'Move learner' }).click();

  await expect(dialog).not.toBeVisible();
  expect(sectionUpdate).toEqual({ sectionId: null });
  await expect(page.getByRole('cell', { name: 'Kyle Robinson', exact: true })).toBeVisible();

  // Already without a section: there's nothing to remove them from.
  await page.getByRole('button', { name: 'Manage enrollment for Kyle Robinson' }).click();
  await expect(page.getByRole('dialog', { name: 'Manage enrollment' }).getByLabel('Move to section').locator('option', { hasText: 'No section' })).toHaveCount(0);
});

test('MasteryView is scoped to one term (default: the current term) across Roster and Metrics', async ({ page }) => {
  await initBasicCourse({ page });
  const requests = await mockGradebookOverview(page);
  const day = 24 * 60 * 60 * 1000;
  const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * day).toISOString().slice(0, 10);
  await page.route(/.*supabase.co\/rest\/v1\/term(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [
      { id: 'term-past', catalogId: COURSE_ID, title: 'Past term', startDate: iso(-200), endDate: iso(-100) },
      { id: 'term-now', catalogId: COURSE_ID, title: 'Current term', startDate: iso(-30), endDate: iso(30) },
    ] });
  });
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: [
      { id: 'sec-kyle', catalogId: COURSE_ID, termId: 'term-now', title: 'Now A' },
      { id: 'sec-now-b', catalogId: COURSE_ID, termId: 'term-now', title: 'Now B' },
      { id: 'sec-old', catalogId: COURSE_ID, termId: 'term-past', title: 'Old A' },
    ] });
  });
  const metricsCalls: any[] = [];
  await page.route(/.*supabase.co\/rest\/v1\/rpc\/topic_views_evidence(\?.+)?/, async (route: any) => {
    metricsCalls.push(route.request().postDataJSON());
    await route.fulfill({ json: { status: 'available', topics: [], total: 0, totalSeconds: 0, totalInteractionsCompleted: 0, totalVideoViews: 0 } });
  });

  await navigateToDashboard(page);
  await page.goto(`/course/${COURSE_ID}/mastery`);

  const termSelect = page.getByRole('combobox', { name: 'Term' });
  await expect(termSelect).toHaveValue('term-now');
  // No "all terms" view.
  await expect(termSelect.locator('option')).toHaveText(['Past term', 'Current term']);
  await expect.poll(() => requests.at(-1)?.termId).toBe('term-now');
  const sectionSelect = page.getByRole('combobox', { name: 'Section' });
  await expect(sectionSelect.locator('option')).toHaveText(['All sections', 'Now A', 'Now B']);

  await termSelect.selectOption('term-past');
  await expect.poll(() => requests.at(-1)?.termId).toBe('term-past');
  await expect(sectionSelect.locator('option')).toHaveText(['All sections', 'Old A']);
  await expect(page).toHaveURL(/term=term-past/);

  // Metrics follows the same term.
  await page.getByRole('button', { name: 'Metrics' }).click();
  await expect.poll(() => metricsCalls.at(-1)?.p_term_id).toBe('term-past');
});
