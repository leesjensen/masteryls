import { test, expect } from './fixtures';
import { courseJson, initBasicCourse, navigateToCourseNoLogin } from './testInit';

// A course whose catalog settings name a content mirror reads course.json and topic Markdown from
// <mirror>/<account>/<repository>/<path> instead of raw.githubusercontent.com.

const MIRROR = 'https://mirror.test';

async function serveMirror(page: any) {
  const requests: string[] = [];
  await page.route(`${MIRROR}/**`, async (route: any) => {
    const url = route.request().url();
    requests.push(url);
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (url.endsWith('/course.json')) {
      await route.fulfill({ headers, json: { ...courseJson, title: 'Mirrored Science' } });
    } else if (url.endsWith('.md')) {
      await route.fulfill({ headers, body: '# Home\n\nmirrored markdown!\n', contentType: 'text/plain; charset=utf-8' });
    } else {
      await route.fulfill({ status: 404, headers, body: 'not found' });
    }
  });
  return requests;
}

async function countGitHubContent(page: any) {
  const seen = { count: 0 };
  await page.route(/raw\.githubusercontent\.com\/.*\.(md|json)$/, async (route: any) => {
    seen.count += 1;
    await route.fallback();
  });
  return seen;
}

test('a course with a content mirror reads its content from the mirror, not GitHub', async ({ page }) => {
  await initBasicCourse({ page, catalogSettingsOverride: { contentMirror: `${MIRROR}/` } });
  const github = await countGitHubContent(page);
  const mirrorRequests = await serveMirror(page);
  await navigateToCourseNoLogin(page);

  await expect(page.getByText('mirrored markdown!')).toBeVisible();
  expect(mirrorRequests).toContain(`${MIRROR}/ghAccount/ghRepo/course.json`);
  expect(mirrorRequests).toContain(`${MIRROR}/ghAccount/ghRepo/README.md`);
  expect(github.count).toBe(0);
});

test('a course without a content mirror still reads from GitHub', async ({ page }) => {
  await initBasicCourse({ page });
  const github = await countGitHubContent(page);
  const mirrorRequests = await serveMirror(page);
  await navigateToCourseNoLogin(page);

  await expect(page.getByText('markdown!', { exact: true })).toBeVisible();
  expect(mirrorRequests).toHaveLength(0);
  expect(github.count).toBeGreaterThan(0);
});
