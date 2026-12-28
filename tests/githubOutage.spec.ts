import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourseNoLogin } from './testInit';

// GitHub's raw-file servers (raw.githubusercontent.com) sometimes answer a cache miss with a 503 that
// succeeds a moment later. Course content comes from there, so brief failures are retried, and one
// that persists is reported as unavailable (with Try again) rather than as a missing course.

// Answers requests whose URL matches `pattern` with a 503: the first `times` of them, or every one
// while `outage.down` is true. Other requests fall through to the normal fixture routes.
async function failGitHubRaw(page: any, pattern: RegExp, times = Infinity) {
  const seen = { count: 0, down: true };
  await page.route(pattern, async (route: any) => {
    seen.count += 1;
    if (seen.down && seen.count <= times) {
      await route.fulfill({ status: 503, body: '503: Service Unavailable' });
      return;
    }
    await route.fallback();
  });
  return seen;
}

const courseJson = /raw\.githubusercontent\.com\/.*\/course\.json/;
const topicMarkdown = /raw\.githubusercontent\.com\/.*\.md/;

test('a brief GitHub 503 on course.json and the topic is retried and the course loads', async ({ page }) => {
  await initBasicCourse({ page });
  const courseRequests = await failGitHubRaw(page, courseJson, 1);
  const topicRequests = await failGitHubRaw(page, topicMarkdown, 1);
  await navigateToCourseNoLogin(page);

  await expect(page.getByRole('banner')).toContainText('Rocket Science');
  await expect(page.getByText('markdown!')).toBeVisible();
  expect(courseRequests.count).toBeGreaterThanOrEqual(2);
  expect(topicRequests.count).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId('content-load-error')).toHaveCount(0);
  // The error page's body is never shown as the topic.
  await expect(page.getByText('503: Service Unavailable')).toHaveCount(0);
});

test('course.json that keeps failing shows the unavailable page, not "course not found", and Try again recovers', async ({ page }) => {
  await initBasicCourse({ page });
  const outage = await failGitHubRaw(page, courseJson);
  await navigateToCourseNoLogin(page);

  await expect(page.getByTestId('service-unavailable')).toBeVisible({ timeout: 10000 });
  // It says what is failing: GitHub, its answer, and that it isn't the learner's connection.
  await expect(page.getByRole('heading', { name: "This course couldn't be loaded" })).toBeVisible();
  await expect(page.getByText(/isn't responding \(503 Service Unavailable\)/)).toBeVisible();
  await expect(page.getByText(/not with MasteryLS or your connection/)).toBeVisible();
  await expect(page.getByRole('link', { name: "Check GitHub's status" })).toHaveAttribute('href', 'https://www.githubstatus.com');
  await expect(page.getByText('Course or topic not found')).toHaveCount(0);

  outage.down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('banner')).toContainText('Rocket Science');
  await expect(page.getByText('markdown!')).toBeVisible();
});

test('a topic that keeps failing shows a load error instead of the error page, and Try again recovers', async ({ page }) => {
  await initBasicCourse({ page });
  const outage = await failGitHubRaw(page, topicMarkdown);
  await navigateToCourseNoLogin(page);

  await expect(page.getByTestId('content-load-error')).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId('content-load-error')).toContainText("This topic couldn't be loaded");
  await expect(page.getByTestId('content-load-error')).toContainText('503 Service Unavailable');
  await expect(page.getByText('503: Service Unavailable')).toHaveCount(0);

  outage.down = false;
  await page.getByTestId('content-load-error').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('markdown!')).toBeVisible();
  await expect(page.getByTestId('content-load-error')).toHaveCount(0);
});
