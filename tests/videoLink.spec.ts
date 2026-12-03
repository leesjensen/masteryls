import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse } from './testInit';

// A learner opening an external VIDEO link in topic content records a `videoLinkView` progress
// row (click only — not watch time). Non-video external links record nothing. The learner sees
// no change in how the link behaves.
const TOPIC1_ID = '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f'; // "topic 1" (Module 1)
const HOME_ID = '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e'; // "Home" (Module 1)

const TOPIC_MD = `
# Course videos

Watch the [intro on YouTube](https://www.youtube.com/watch?v=HXNx_Gp0jyM).

Review the [Panopto lecture](https://byu.hosted.panopto.com/Panopto/Pages/Viewer.aspx?id=363561fc-a6f6-49ad-8d10-b19a0149fe26).

Read the [syllabus PDF](https://example.com/syllabus.pdf).
`;

test('external video links record a videoLinkView progress row; non-video links do not', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: TOPIC_MD });

  // Keep popups (window.open) and the external hosts from hitting the real network.
  await page.context().route(/youtube\.com|youtu\.be|panopto\.com|example\.com/, (route) => route.fulfill({ status: 200, body: '' }));
  page.on('popup', (popup) => popup.close().catch(() => {}));

  // Collect every videoLinkView progress POST so we can assert exactly which links recorded.
  const videoViews: Array<{ url: string; provider: string }> = [];
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !req.url().includes('progressrecord')) return;
    try {
      const body = JSON.parse(req.postData() || '{}');
      if (body?.type === 'videoLinkView') videoViews.push({ url: body?.details?.url, provider: body?.details?.provider });
    } catch { /* ignore non-JSON */ }
  });

  await navigateToCourse(page);
  await page.getByText('topic 1').click();
  await expect(page.getByRole('link', { name: 'intro on YouTube' })).toBeVisible();

  // Clicking the YouTube link records one videoLinkView with provider 'youtube'.
  await page.getByRole('link', { name: 'intro on YouTube' }).click();
  await expect.poll(() => videoViews.length).toBe(1);
  expect(videoViews[0].provider).toBe('youtube');
  expect(videoViews[0].url).toContain('youtube.com');

  // The non-video (PDF) link records nothing.
  await page.getByRole('link', { name: 'syllabus PDF' }).click();
  await page.waitForTimeout(300);
  expect(videoViews.length).toBe(1);

  // The Panopto link records a second row, tagged provider 'panopto'.
  await page.getByRole('link', { name: 'Panopto lecture' }).click();
  await expect.poll(() => videoViews.length).toBe(2);
  expect(videoViews[1].provider).toBe('panopto');
});

test('video-link recording attributes to the CURRENTLY viewed topic after in-SPA navigation', async ({ page }) => {
  // Regression: the topic renderer memoizes its link handler, so a click used to record the topic
  // that was active when the renderer first mounted, not the one being viewed after navigating.
  await initBasicCourse({ page, topicMarkdown: TOPIC_MD });
  await page.context().route(/youtube\.com|youtu\.be|panopto\.com|example\.com/, (route) => route.fulfill({ status: 200, body: '' }));
  page.on('popup', (popup) => popup.close().catch(() => {}));

  const recorded: Array<{ topicId: string; url: string }> = [];
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !req.url().includes('progressrecord')) return;
    try {
      const body = JSON.parse(req.postData() || '{}');
      if (body?.type === 'videoLinkView') recorded.push({ topicId: body.topicId, url: body?.details?.url });
    } catch { /* ignore non-JSON */ }
  });

  await navigateToCourse(page);
  // Mount the renderer on topic 1, then navigate IN-SPA (sidebar click, no reload) to Home.
  await page.getByText('topic 1').click();
  await expect(page.getByRole('link', { name: 'intro on YouTube' })).toBeVisible();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(new RegExp(HOME_ID));
  await expect(page.getByRole('link', { name: 'intro on YouTube' })).toBeVisible();

  // The click must record Home (currently viewed), not topic 1 (where the renderer mounted).
  await page.getByRole('link', { name: 'intro on YouTube' }).click();
  await expect.poll(() => recorded.length).toBe(1);
  expect(recorded[0].topicId).toBe(HOME_ID);
  expect(recorded[0].topicId).not.toBe(TOPIC1_ID);
});
