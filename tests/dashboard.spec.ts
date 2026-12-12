import { test, expect } from './fixtures';
import { initBasicCourse, register } from './testInit';
import { Enrollment } from '../src/model';

test('account registration requires given and last names and sends both with the OTP request', async ({ page }) => {
  await initBasicCourse({ page });
  await page.goto('http://localhost:5173/');
  await page.getByRole('button', { name: "Don't have an account? Create" }).click();

  const sendCode = page.getByRole('button', { name: 'Send Code' });
  await page.getByRole('textbox', { name: 'Email' }).fill('ada@byu.edu');
  await expect(sendCode).toBeDisabled();
  await page.getByRole('textbox', { name: 'Given name' }).fill('  Ada  ');
  await expect(sendCode).toBeDisabled();
  await page.getByRole('textbox', { name: 'Last name' }).fill('  Lovelace  ');
  await expect(sendCode).toBeEnabled();

  const otpRequestPromise = page.waitForRequest((request) => request.url().endsWith('/auth/v1/otp') && request.method() === 'POST');
  await sendCode.click();
  const otpRequest = await otpRequestPromise;
  expect(otpRequest.postDataJSON().data).toEqual({ name: 'Ada Lovelace', given_name: 'Ada', family_name: 'Lovelace' });
});

test('dashboard one time password error', async ({ page }) => {
  await page.route('**/auth/v1/verify', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'otp_expired', message: 'Token has expired or is invalid' }),
      });
      return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  await initBasicCourse({ page });

  await register(page);

  await expect(page.locator('#root')).toContainText('Login failed. Please try again.');
});

test('dashboard join/leave course', async ({ page }) => {
  let enrollments: Enrollment[] = [];
  await initBasicCourse({ page });

  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        await route.fulfill({ status: 201, json: enrollments.length > 0 ? enrollments[0] : {} });
        break;
      case 'GET':
        await route.fulfill({
          json: enrollments,
        });
        break;
      case 'DELETE':
        await route.fulfill({ status: 204 });
        break;
    }
  });

  await register(page);

  await expect(page.getByRole('heading', { name: 'Find a new course' })).toBeVisible();

  await expect(page.locator('#root')).toContainText('You are not enrolled in any courses');

  enrollments = [
    {
      id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5',
      catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
      learnerId: '15cb92ef-d2d0-4080-8770-999516448960',
      settings: {},
      progress: {
        mastery: 0,
      },
    },
  ];

  await page.getByRole('button', { name: 'R Rocket Science' }).click();
  // Enrolling converts the course card from a button into a card whose title is a link into the
  // course (courseCard.jsx), so wait for that link rather than racing the clicked button's removal.
  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  // Progress sits on the card (alongside the stretched title link), not inside the link text.
  await expect(page.locator('#root')).toContainText('Progress');
  await expect(page.locator('#root')).toContainText('0%');

  enrollments = [];

  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('#root')).toContainText('You are not enrolled in any courses');
});

test('dashboard shows the latest learner pulse summary with a link to the Pulses tab', async ({ page }) => {
  const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  const ENROLLMENT_ID = 'aa000000-0000-4000-8000-000000000001';
  await initBasicCourse({ page });

  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [{ id: ENROLLMENT_ID, catalogId: COURSE_ID, learnerId: '15cb92ef-d2d0-4080-8770-999516448960', settings: {}, progress: { mastery: 30 } }] });
      return;
    }
    await route.fulfill({ status: 204 });
  });

  // Override the default empty pulse route with one learner pulse for this enrollment.
  await page.route(/.*supabase.co\/rest\/v1\/pulse(\?.+)?/, async (route) => {
    await route.fulfill({
      json: [{ id: 'p1', enrollmentId: ENROLLMENT_ID, catalogId: COURSE_ID, termId: 't1', pulseType: 'pulse', markdown: '# Weekly Pulse\n\nYou are making steady progress on the project this week. Keep going!', createdAt: '2026-11-07T00:00:00Z' }],
    });
  });

  await register(page);

  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  await expect(page.getByText(/steady progress on the project/)).toBeVisible();
  // The "Latest pulse" label itself links to the learner's Pulses tab; the title is not shown.
  await expect(page.getByRole('link', { name: 'Latest pulse' })).toHaveAttribute('href', `/course/${COURSE_ID}/mastery?tab=pulses`);
  await expect(page.getByText(/Weekly Pulse/)).toHaveCount(0);
});

test('dashboard annotates the card when the latest learner pulse is feedback', async ({ page }) => {
  const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  const ENROLLMENT_ID = 'aa000000-0000-4000-8000-000000000001';
  await initBasicCourse({ page });

  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [{ id: ENROLLMENT_ID, catalogId: COURSE_ID, learnerId: '15cb92ef-d2d0-4080-8770-999516448960', settings: {}, progress: { mastery: 30 } }] });
      return;
    }
    await route.fulfill({ status: 204 });
  });

  await page.route(/.*supabase.co\/rest\/v1\/pulse(\?.+)?/, async (route) => {
    await route.fulfill({
      json: [{ id: 'p1', enrollmentId: ENROLLMENT_ID, catalogId: COURSE_ID, termId: 't1', pulseType: 'feedback', markdown: '# Reflecting on your progress\n\nYou have been consistently working through the material. Keep it up!', createdAt: '2026-11-07T00:00:00Z' }],
    });
  });

  await register(page);

  await expect(page.getByRole('link', { name: 'Latest pulse' })).toBeVisible();
  await expect(page.getByText('Feedback')).toBeVisible();
  await expect(page.getByText(/consistently working through the material/)).toBeVisible();
});

// The card's schedule icon appears only when the learner's section resolves to a schedule.
async function setupScheduledEnrollment(page: any, { scheduleId }: { scheduleId: string | null }) {
  const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  await initBasicCourse({ page });
  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [{ id: 'aa000000-0000-4000-8000-000000000001', catalogId: COURSE_ID, learnerId: '15cb92ef-d2d0-4080-8770-999516448960', sectionId: 'sec-1', settings: {}, progress: { mastery: 30 } }] });
      return;
    }
    await route.fulfill({ status: 204 });
  });
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, (route: any) => route.fulfill({ json: [{ id: 'sec-1', catalogId: COURSE_ID, title: 'Section 1', scheduleId }] }));
  await page.route(/.*supabase.co\/rest\/v1\/schedule(\?.+)?/, (route: any) => route.fulfill({ json: scheduleId ? [{ id: scheduleId, catalogId: COURSE_ID, title: 'Fall', startDate: '2026-09-01', endDate: '2026-12-18' }] : [] }));
}

test('dashboard shows the schedule icon when the learner section has a schedule', async ({ page }) => {
  await setupScheduledEnrollment(page, { scheduleId: 'sch-1' });
  await register(page);

  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open schedule' })).toBeVisible();
});

test('dashboard hides the schedule icon when the learner section has no schedule', async ({ page }) => {
  await setupScheduledEnrollment(page, { scheduleId: null });
  await register(page);

  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  // The section has no schedule, so the gate stays false and the icon never appears.
  await expect(page.getByRole('link', { name: 'Open schedule' })).toHaveCount(0);
});

test('dashboard enroll prompts for a section when the course has more than one', async ({ page }) => {
  const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  let enrollments: Enrollment[] = [];
  const enrollPosts: any[] = [];
  await initBasicCourse({ page });
  await asLearnerOnly(page);

  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route) => {
    await route.fulfill({
      json: [
        { id: 'b1111111-0000-4000-8000-000000000001', catalogId: COURSE_ID, title: 'Morning Section' },
        { id: 'b1111111-0000-4000-8000-000000000002', catalogId: COURSE_ID, title: 'Evening Section' },
      ],
    });
  });

  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        enrollPosts.push(route.request().postDataJSON());
        await route.fulfill({ status: 201, json: enrollments.length > 0 ? enrollments[0] : {} });
        break;
      case 'GET':
        await route.fulfill({ json: enrollments });
        break;
      case 'DELETE':
        await route.fulfill({ status: 204 });
        break;
    }
  });

  await register(page);
  await expect(page.getByRole('heading', { name: 'Find a new course' })).toBeVisible();

  enrollments = [{ id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5', catalogId: COURSE_ID, learnerId: '15cb92ef-d2d0-4080-8770-999516448960', settings: {}, progress: { mastery: 0 } }];

  await page.getByRole('button', { name: 'R Rocket Science' }).click();

  // The section picker appears for a multi-section course; pick the evening section and enroll.
  await expect(page.getByRole('heading', { name: 'Choose a section' })).toBeVisible();
  await page.locator('dialog').getByRole('combobox').selectOption({ label: 'Evening Section' });
  await page.getByRole('button', { name: 'Enroll', exact: true }).click();

  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  const lastPost = enrollPosts.at(-1);
  const row = Array.isArray(lastPost) ? lastPost[0] : lastPost;
  expect(row.sectionId).toBe('b1111111-0000-4000-8000-000000000002');
});

test('dashboard enroll offers only sections whose schedule is currently active', async ({ page }) => {
  const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  let enrollments: Enrollment[] = [];
  const enrollPosts: any[] = [];
  await initBasicCourse({ page });
  await asLearnerOnly(page);

  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route) => {
    await route.fulfill({
      json: [
        { id: 'sec-active', catalogId: COURSE_ID, title: 'Active Section', scheduleId: 'sch-active' },
        { id: 'sec-past', catalogId: COURSE_ID, title: 'Past Section', scheduleId: 'sch-past' },
      ],
    });
  });
  await page.route(/.*supabase.co\/rest\/v1\/schedule(\?.+)?/, async (route) => {
    await route.fulfill({
      json: [
        { id: 'sch-active', catalogId: COURSE_ID, startDate: '2000-01-01', endDate: '2099-12-31' },
        { id: 'sch-past', catalogId: COURSE_ID, startDate: '2000-01-01', endDate: '2000-12-31' },
      ],
    });
  });
  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        enrollPosts.push(route.request().postDataJSON());
        await route.fulfill({ status: 201, json: enrollments.length > 0 ? enrollments[0] : {} });
        break;
      case 'GET':
        await route.fulfill({ json: enrollments });
        break;
      case 'DELETE':
        await route.fulfill({ status: 204 });
        break;
    }
  });

  await register(page);
  await expect(page.getByRole('heading', { name: 'Find a new course' })).toBeVisible();
  enrollments = [{ id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5', catalogId: COURSE_ID, learnerId: '15cb92ef-d2d0-4080-8770-999516448960', settings: {}, progress: { mastery: 0 } }];

  await page.getByRole('button', { name: 'R Rocket Science' }).click();

  // Only the active section is open, so no picker appears and the learner enrolls into it directly.
  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose a section' })).toHaveCount(0);
  const lastPost = enrollPosts.at(-1);
  const row = Array.isArray(lastPost) ? lastPost[0] : lastPost;
  expect(row.sectionId).toBe('sec-active');
});

test('dashboard logout', async ({ page }) => {
  await initBasicCourse({ page });
  await register(page);

  await page.getByRole('button', { name: 'User Menu' }).click();
  await page.getByRole('button', { name: 'Logout' }).click();

  await expect(page.getByRole('heading', { name: 'MasteryLS', exact: true })).toBeVisible();
});

// The default test user is root (and an editor of the course); these make them a plain learner.
async function asLearnerOnly(page: any) {
  await page.route(/.*supabase.co\/rest\/v1\/role(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') await route.fulfill({ json: [] });
    else await route.fallback();
  });
}

async function installSectionEnrollRoutes(page: any, sections: any[]) {
  const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  const state = { enrollments: [] as Enrollment[], posts: [] as any[] };
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route: any) => {
    await route.fulfill({ json: sections.map((s) => ({ catalogId: COURSE_ID, ...s })) });
  });
  await page.route(/.*\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    switch (route.request().method()) {
      case 'POST':
        state.posts.push(route.request().postDataJSON());
        await route.fulfill({ status: 201, json: state.enrollments[0] || {} });
        break;
      case 'GET':
        await route.fulfill({ json: state.enrollments });
        break;
      default:
        await route.fulfill({ status: 204 });
    }
  });
  return {
    state,
    enrolled: () => { state.enrollments = [{ id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5', catalogId: COURSE_ID, learnerId: '15cb92ef-d2d0-4080-8770-999516448960', settings: {}, progress: { mastery: 0 } } as any]; },
    lastRow: () => { const last = state.posts.at(-1); return Array.isArray(last) ? last[0] : last; },
  };
}

test('dashboard enroll lets course staff join without a section, even when the course has only one', async ({ page }) => {
  await initBasicCourse({ page });
  // One open section: a learner would be placed into it automatically.
  const routes = await installSectionEnrollRoutes(page, [{ id: 'sec-only', title: 'Only Section' }]);

  await register(page);
  await expect(page.getByRole('heading', { name: 'Find a new course' })).toBeVisible();
  routes.enrolled();
  await page.getByRole('button', { name: 'R Rocket Science' }).click();

  // Staff always choose, with "No section" offered first and selected.
  await expect(page.getByRole('heading', { name: 'Choose a section' })).toBeVisible();
  await expect(page.locator('dialog[open]')).toContainText('you can join without a section');
  const picker = page.locator('dialog').getByRole('combobox', { name: 'Section' });
  await expect(picker).toHaveValue('__no-section__');
  await expect(picker.locator('option')).toHaveText(['No section', 'Only Section']);
  await page.getByRole('button', { name: 'Enroll', exact: true }).click();

  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  expect(routes.lastRow().sectionId).toBeUndefined();
});

test('dashboard enroll lets course staff pick a section to join as a learner', async ({ page }) => {
  await initBasicCourse({ page });
  const routes = await installSectionEnrollRoutes(page, [
    { id: 'sec-morning', title: 'Morning Section' },
    { id: 'sec-evening', title: 'Evening Section' },
  ]);

  await register(page);
  await expect(page.getByRole('heading', { name: 'Find a new course' })).toBeVisible();
  routes.enrolled();
  await page.getByRole('button', { name: 'R Rocket Science' }).click();

  await page.locator('dialog').getByRole('combobox', { name: 'Section' }).selectOption({ label: 'Evening Section' });
  await page.getByRole('button', { name: 'Enroll', exact: true }).click();

  await expect(page.getByRole('link', { name: /Rocket Science/ })).toBeVisible();
  expect(routes.lastRow().sectionId).toBe('sec-evening');
});

test('dashboard enroll gives a learner no "No section" option', async ({ page }) => {
  await initBasicCourse({ page });
  await asLearnerOnly(page);
  const routes = await installSectionEnrollRoutes(page, [
    { id: 'sec-morning', title: 'Morning Section' },
    { id: 'sec-evening', title: 'Evening Section' },
  ]);

  await register(page);
  await expect(page.getByRole('heading', { name: 'Find a new course' })).toBeVisible();
  routes.enrolled();
  await page.getByRole('button', { name: 'R Rocket Science' }).click();

  await expect(page.locator('dialog').getByRole('combobox', { name: 'Section' }).locator('option')).toHaveText(['Morning Section', 'Evening Section']);
});
