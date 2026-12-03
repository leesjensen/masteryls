import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse } from './testInit';

// A learner opening an external VIDEO link in topic content records a `videoLinkView` progress
// row (click only — not watch time). Non-video external links record nothing. The learner sees
// no change in how the link behaves.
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
