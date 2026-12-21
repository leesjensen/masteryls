import { test, expect } from './fixtures';
import { initBasicCourse, register } from './testInit';

const courseId = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
const enrollment = {
  id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5',
  catalogId: courseId,
  learnerId: '15cb92ef-d2d0-4080-8770-999516448960',
  settings: {},
  progress: { mastery: 0 },
};

const quizMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123456", "title":"Multiple choice", "type":"multiple-choice" }
Pick one

- [ ] Wrong answer
- [x] Right answer
\`\`\`
`;

// The classroom asks for one learner's enrollment in one course (learnerId + catalogId filters);
// the dashboard lists every enrollment by learnerId only. Override only the classroom lookup.
function isCourseEnrollmentLookup(url: string) {
  return url.includes('catalogId=eq.') && url.includes('learnerId=eq.');
}

// Records every course progress write: the progressrecord edge function and direct inserts. The
// account-level userLogin/accountCreation rows (no course) are allowed and ignored here; registering
// writes one without waiting for it, so it can arrive after the watcher starts.
function watchProgressWrites(page: any) {
  const writes: any[] = [];
  page.on('request', (request: any) => {
    const url = request.url();
    if (request.method() !== 'POST') return;
    if (!url.includes('/functions/v1/progressrecord') && !url.includes('/rest/v1/progress')) return;
    const body = JSON.parse(request.postData() || 'null');
    const rows = Array.isArray(body) ? body : [body];
    for (const row of rows) {
      if (row?.catalogId) writes.push({ url, type: row.type, enrollmentId: row.enrollmentId ?? null });
    }
  });
  return writes;
}

test('a signed-in viewer who is not enrolled sees the course read-only and records no progress', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: quizMarkdown });
  await register(page);
  await page.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET' && isCourseEnrollmentLookup(route.request().url())) {
      await route.fulfill({ json: [] });
      return;
    }
    await route.fallback();
  });
  const writes = watchProgressWrites(page);

  await page.goto(`http://localhost:5173/course/${courseId}`);
  await page.getByText('topic 1').click();

  await expect(page.getByTestId('not-enrolled-notice')).toContainText("You're not enrolled in this course");
  await expect(page.getByRole('link', { name: 'Enroll from your dashboard' })).toHaveAttribute('href', '/dashboard');
  await expect(page.getByText('Enroll in this course to submit.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Right answer' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeDisabled();

  // Leaving the topic closes its view window, which would write a time row if anything were recorded.
  await page.goto(`http://localhost:5173/course/${courseId}/topic/5e6f7a8b-9c0d-1e2f-3a4b-5c6d7e8f9a0b`);
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);
});

test('an enrolled learner never sees the not-enrolled notice and can submit', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: quizMarkdown });
  await register(page);
  await page.goto(`http://localhost:5173/course/${courseId}`);
  await page.getByText('topic 1').click();

  await expect(page.getByRole('radio', { name: 'Right answer' })).toBeEnabled();
  await expect(page.getByTestId('not-enrolled-notice')).toHaveCount(0);
});

test('a failed enrollment lookup is retried once before the course loads', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: quizMarkdown });
  await register(page);
  let lookups = 0;
  await page.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET' && isCourseEnrollmentLookup(route.request().url())) {
      lookups += 1;
      if (lookups === 1) {
        await route.fulfill({ status: 500, json: { message: 'Internal error' } });
        return;
      }
      await route.fulfill({ json: [enrollment] });
      return;
    }
    await route.fallback();
  });

  await page.goto(`http://localhost:5173/course/${courseId}`);
  await page.getByText('topic 1').click();

  await expect(page.getByRole('radio', { name: 'Right answer' })).toBeEnabled();
  await expect(page.getByTestId('service-unavailable')).toHaveCount(0);
  await expect(page.getByTestId('not-enrolled-notice')).toHaveCount(0);
  expect(lookups).toBeGreaterThanOrEqual(2);
});

test('an enrollment lookup that keeps failing shows the unavailable page, and Try again recovers', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: quizMarkdown });
  await register(page);
  let failing = true;
  await page.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'GET' && isCourseEnrollmentLookup(route.request().url())) {
      if (failing) {
        await route.fulfill({ status: 500, json: { message: 'Internal error' } });
        return;
      }
      await route.fulfill({ json: [enrollment] });
      return;
    }
    await route.fallback();
  });
  const writes = watchProgressWrites(page);

  await page.goto(`http://localhost:5173/course/${courseId}`);

  const unavailable = page.getByTestId('service-unavailable');
  await expect(unavailable).toContainText('MasteryLS is currently unavailable');
  await expect(unavailable).toContainText('Please try again later.');
  await expect(page.getByTestId('not-enrolled-notice')).toHaveCount(0);
  expect(writes).toEqual([]);

  failing = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(unavailable).toHaveCount(0);
  await page.getByText('topic 1').click();
  await expect(page.getByRole('radio', { name: 'Right answer' })).toBeEnabled();
});
