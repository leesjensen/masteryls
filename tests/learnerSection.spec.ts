import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse, navigateToDashboard } from './testInit';

// A learner sees which section they are in, labelled with its term (section names repeat across
// terms), in the classroom table of contents and on their dashboard course card. Staff, who aren't
// in sections, see neither.

const COURSE_ID = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
const ENROLLMENT_ID = '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5';
const LEARNER_ID = '15cb92ef-d2d0-4080-8770-999516448960';

async function setupSection(page: any, { sectionId = 'sec-2', roles = [] }: { sectionId?: string | null; roles?: any[] } = {}) {
  await page.route(/.*supabase.co\/rest\/v1\/role(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: roles });
    await route.fulfill({ status: 201, json: {} });
  });
  await page.route(/.*supabase.co\/rest\/v1\/term(\?.+)?/, (route: any) =>
    route.fulfill({
      json: [
        { id: 'fall', catalogId: COURSE_ID, title: 'Fall 2026', startDate: '2026-09-01', endDate: '2026-12-18' },
        { id: 'winter', catalogId: COURSE_ID, title: 'Winter 2027', startDate: '2027-01-05', endDate: '2027-04-20' },
      ],
    }),
  );
  // Both terms have a "Section 1 online", so the term is what tells them apart.
  await page.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, (route: any) =>
    route.fulfill({
      json: [
        { id: 'sec-1', catalogId: COURSE_ID, termId: 'fall', scheduleId: null, title: 'Section 1 online', state: 'active' },
        { id: 'sec-2', catalogId: COURSE_ID, termId: 'winter', scheduleId: null, title: 'Section 1 online', state: 'active' },
      ],
    }),
  );
  await page.route(/.*supabase.co\/rest\/v1\/schedule(\?.+)?/, (route: any) => route.fulfill({ json: [] }));
  await page.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [{ id: ENROLLMENT_ID, catalogId: COURSE_ID, learnerId: LEARNER_ID, sectionId, settings: {}, progress: { mastery: 0 } }] });
      return;
    }
    await route.fulfill({ status: 204 });
  });
}

test('a learner sees their term and section in the table of contents', async ({ page }) => {
  await initBasicCourse({ page });
  await setupSection(page);
  await navigateToCourse(page);

  const section = page.getByTestId('learner-section');
  await expect(section).toHaveText('Your section: Winter 2027 · Section 1 online');
  await expect(section).toHaveAttribute('title', 'Your section: Winter 2027 · Section 1 online');
});

test('a learner sees their section on the dashboard course card', async ({ page }) => {
  await initBasicCourse({ page });
  await setupSection(page);
  await navigateToDashboard(page);

  await expect(page.getByTestId('course-card-section')).toHaveText('Your section: Winter 2027 · Section 1 online');
});

test('a learner in an unsectioned course sees no section', async ({ page }) => {
  await initBasicCourse({ page });
  await setupSection(page, { sectionId: null });
  await navigateToCourse(page);

  await expect(page.getByRole('heading', { name: 'Rocket Science' }).first()).toBeVisible();
  await expect(page.getByTestId('learner-section')).toHaveCount(0);
});

test('course staff left in a section by older data are not shown a learner section', async ({ page }) => {
  await initBasicCourse({ page });
  await setupSection(page, { roles: [{ user: LEARNER_ID, right: 'mentor', object: COURSE_ID, settings: {} }] });
  await navigateToCourse(page);

  await expect(page.getByRole('heading', { name: 'Rocket Science' }).first()).toBeVisible();
  await expect(page.getByTestId('learner-section')).toHaveCount(0);
});
