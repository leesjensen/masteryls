import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse, navigateToCourseNoLogin } from './testInit';

test('toc toggling', async ({ page }) => {
  await initBasicCourse({ page });
  await navigateToCourseNoLogin(page);

  await expect(page.getByText('topic 1')).toBeVisible();
  await expect(page.getByText('topic 2')).not.toBeVisible();
  await page.getByRole('button', { name: 'Module 2' }).click();
  await expect(page.getByText('topic 2')).toBeVisible();
  await page.getByRole('button', { name: 'Module 1' }).click();
  await expect(page.getByText('topic 1')).not.toBeVisible();
});

test('clicking a topic on mobile collapses a full-screen sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'uiSettings-14602d77-0ff3-4267-b25e-4a7c3c47848b',
      JSON.stringify({
        tocIndexes: [0],
        sidebarVisible: 'end',
        sidebarWidth: 300,
        currentTopic: null,
        selectedSidebarTab: 'topics',
      })
    );
  });
  await initBasicCourse({ page });
  await navigateToCourseNoLogin(page);

  await expect(page.locator('main > #content')).toHaveCount(0);

  await page.getByRole('link', { name: 'topic 1' }).click();

  await expect(page).toHaveURL(/\/topic\/3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f$/);
  await expect(page.locator('main > #content')).toBeVisible();
});

test('editor contents actions are visible', async ({ page }) => {
  await initBasicCourse({ page });
  await navigateToCourse(page);

  await page.locator('.absolute.left-0\\.5').click();

  await expect(page.getByRole('button', { name: '+ Add New Module' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete schedule' })).toBeVisible();
  await expect(page.getByText('+ Generate all stubbed topics')).not.toBeVisible();
});

test('toc hides unpublished topics for learners', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'Module 1',
          topics: [
            { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
            { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'topic 1', type: 'instruction', path: 'something/more/topic1.md' },
          ],
        },
        {
          title: 'Module 2',
          topics: [
            { id: '5e6f7a8b-9c0d-1e2f-3a4b-5c6d7e8f9a0b', title: 'topic 2', state: 'unpublished', path: 'something/more/topic2.md' },
            { id: '6f7a8b9c-0d1e-2f3a-4b5c-6d7e8f9a0b1c', title: 'topic 3', type: 'embedded', path: 'https://www.youtube.com/embed/HXNx_Gp0jyM' },
          ],
        },
      ],
    },
  });
  await navigateToCourseNoLogin(page);

  await page.getByRole('button', { name: 'Module 2' }).click();
  await expect(page.getByText('topic 2')).not.toBeVisible();
  await expect(page.getByText('topic 3')).toBeVisible();
});

test('editing contents keeps topic actions fixed for long topic titles', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'The React Event-Driven State Model With a Very Long Module Title',
          topics: [
            { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Overview', path: 'README.md' },
            { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'Understanding useState as an Event Listener With a Title Too Long for the Sidebar', type: 'instruction', state: 'stub', path: 'something/more/topic1.md' },
            { id: '5e6f7a8b-9c0d-1e2f-3a4b-5c6d7e8f9a0b', title: 'Short Topic', type: 'instruction', state: 'stub', path: 'something/more/topic2.md' },
          ],
        },
      ],
    },
  });
  await navigateToCourse(page);

  await page.locator('.absolute.left-0\\.5').click();
  await expect(page.getByTitle('Understanding useState as an Event Listener With a Title Too Long for the Sidebar')).toBeVisible();

  const sidebarBox = await page.getByRole('complementary').boundingBox();
  expect(sidebarBox).toBeTruthy();

  const actionControls = page.locator('[title="Edit this topic"], [title="Remove this topic"], [title="Drag to reorder"]');
  await expect(actionControls).toHaveCount(9);

  for (let index = 0; index < (await actionControls.count()); index += 1) {
    const box = await actionControls.nth(index).boundingBox();
    expect(box).toBeTruthy();
    expect(box!.x + box!.width).toBeLessThanOrEqual(sidebarBox!.x + sidebarBox!.width);
  }

  const editButtons = page.locator('[title="Edit this topic"]');
  const firstEditBox = await editButtons.nth(0).boundingBox();
  const longTitleEditBox = await editButtons.nth(1).boundingBox();
  expect(firstEditBox).toBeTruthy();
  expect(longTitleEditBox).toBeTruthy();
  expect(Math.abs(firstEditBox!.x - longTitleEditBox!.x)).toBeLessThan(2);
});

test('adding a plain instruction topic creates the topic file and course entry', async ({ page }) => {
  await initBasicCourse({ page });

  const context = page.context();
  const courseJsonPuts: any[] = [];
  const topicFilePuts: { url: string; body: any; content: string }[] = [];

  await context.route('https://api.github.com/**/contents/course.json', async (route: any) => {
    if (route.request().method() === 'PUT') {
      const postData = route.request().postDataJSON();
      const decoded = Buffer.from(postData.content, 'base64').toString('utf8');
      courseJsonPuts.push(JSON.parse(decoded));
      await route.fulfill({ status: 201, json: { commit: { sha: 'coursejson-plain-topic-sha' } } });
      return;
    }

    await route.fallback();
  });

  await context.route(/https:\/\/api\.github\.com\/repos\/ghAccount\/ghRepo\/contents\/instruction\/fresh-instruction-topic(?:\/fresh-instruction-topic\.md)?/, async (route: any) => {
    if (route.request().method() === 'PUT') {
      const postData = route.request().postDataJSON();
      topicFilePuts.push({
        url: route.request().url(),
        body: postData,
        content: Buffer.from(postData.content, 'base64').toString('utf8'),
      });
      await route.fulfill({ status: 201, json: { commit: { sha: 'plain-topic-commit-sha' } } });
      return;
    }

    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, json: [] });
      return;
    }

    await route.fallback();
  });

  await navigateToCourse(page);
  await page.locator('.absolute.left-0\\.5').click();

  await page.getByRole('button', { name: '+ Add New Topic' }).first().click();
  await page.getByPlaceholder('Topic title').fill('Fresh Instruction Topic');
  await page.getByRole('combobox').selectOption('instruction');
  await page.getByRole('button', { name: 'Generate', exact: true }).click();

  await expect.poll(() => topicFilePuts.length).toBe(1);
  await expect.poll(() => courseJsonPuts.length).toBeGreaterThan(0);

  expect(topicFilePuts[0].url).toContain('/instruction/fresh-instruction-topic/fresh-instruction-topic.md');
  expect(topicFilePuts[0].body.message).toBe('Bud - add(topic) Fresh Instruction Topic');
  expect(topicFilePuts[0].content).toContain('# Fresh Instruction Topic');
  expect(topicFilePuts[0].content).toContain('overview content placeholder');

  const latestCourseJson = courseJsonPuts[courseJsonPuts.length - 1];
  const topics = (latestCourseJson.modules || []).flatMap((m: any) => m.topics || []);
  const addedTopic = topics.find((t: any) => t.title === 'Fresh Instruction Topic');

  expect(addedTopic).toMatchObject({
    title: 'Fresh Instruction Topic',
    type: 'instruction',
    path: 'instruction/fresh-instruction-topic/fresh-instruction-topic.md',
  });
  expect(addedTopic.id).toBeTruthy();
});

test('adding an instruction topic with a description uses AI generated content', async ({ page }) => {
  await initBasicCourse({ page });

  const context = page.context();
  const courseJsonPuts: any[] = [];
  const topicFilePuts: { url: string; body: any; content: string }[] = [];
  let geminiPromptPayload = '';

  await context.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    if (route.request().method() === 'POST') {
      geminiPromptPayload = route.request().postData() || '';
      await route.fulfill({
        json: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '# AI Generated Topic\n\nThis body came from the mocked AI topic generator.\n\n## Worked Example\n\nA concise generated example.',
                  },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          modelVersion: 'gemini-2.5-flash',
          responseId: 'ai-topic-generation-test-response',
        },
      });
      return;
    }

    await route.fallback();
  });

  await context.route('https://api.github.com/**/contents/course.json', async (route: any) => {
    if (route.request().method() === 'PUT') {
      const postData = route.request().postDataJSON();
      const decoded = Buffer.from(postData.content, 'base64').toString('utf8');
      courseJsonPuts.push(JSON.parse(decoded));
      await route.fulfill({ status: 201, json: { commit: { sha: 'coursejson-ai-topic-sha' } } });
      return;
    }

    await route.fallback();
  });

  await context.route(/https:\/\/api\.github\.com\/repos\/ghAccount\/ghRepo\/contents\/instruction\/ai-generated-topic(?:\/ai-generated-topic\.md)?/, async (route: any) => {
    if (route.request().method() === 'PUT') {
      const postData = route.request().postDataJSON();
      topicFilePuts.push({
        url: route.request().url(),
        body: postData,
        content: Buffer.from(postData.content, 'base64').toString('utf8'),
      });
      await route.fulfill({ status: 201, json: { commit: { sha: 'ai-topic-commit-sha' } } });
      return;
    }

    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, json: [] });
      return;
    }

    await route.continue();
  });

  await navigateToCourse(page);
  await page.locator('.absolute.left-0\\.5').click();

  await page.getByRole('button', { name: '+ Add New Topic' }).first().click();
  await page.getByPlaceholder('Topic title').fill('AI Generated Topic');
  await page.getByRole('combobox').selectOption('instruction');
  await page.getByRole('textbox', { name: 'Description' }).fill('Teach orbital staging with a short worked example.');
  await page.getByRole('button', { name: 'Generate', exact: true }).click();

  await expect.poll(() => topicFilePuts.length).toBe(1);
  await expect.poll(() => courseJsonPuts.length).toBeGreaterThan(0);

  expect(geminiPromptPayload).toContain('Create comprehensive markdown content for an instructional topic titled');
  expect(geminiPromptPayload).toContain('AI Generated Topic');
  expect(geminiPromptPayload).toContain('Teach orbital staging with a short worked example.');

  expect(topicFilePuts[0].url).toContain('/instruction/ai-generated-topic/ai-generated-topic.md');
  expect(topicFilePuts[0].body.message).toBe('Bud - add(topic) AI Generated Topic');
  expect(topicFilePuts[0].content).toContain('This body came from the mocked AI topic generator.');
  expect(topicFilePuts[0].content).toContain('## Worked Example');
  expect(topicFilePuts[0].content).not.toContain('overview content placeholder');

  const latestCourseJson = courseJsonPuts[courseJsonPuts.length - 1];
  const topics = (latestCourseJson.modules || []).flatMap((m: any) => m.topics || []);
  const addedTopic = topics.find((t: any) => t.title === 'AI Generated Topic');

  expect(addedTopic).toMatchObject({
    title: 'AI Generated Topic',
    type: 'instruction',
    path: 'instruction/ai-generated-topic/ai-generated-topic.md',
    description: 'Teach orbital staging with a short worked example.',
  });
  expect(addedTopic.id).toBeTruthy();
});

test('adding a topic with an existing slug generates a unique path', async ({ page }) => {
  test.setTimeout(15000);

  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'Module 1',
          topics: [
            { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
            { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'Topic 1', type: 'instruction', path: 'instruction/topic-1/topic-1.md' },
          ],
        },
      ],
    },
  });

  const context = page.context();
  const courseJsonPuts: any[] = [];

  await context.route('https://api.github.com/**/contents/course.json', async (route: any) => {
    if (route.request().method() === 'PUT') {
      const postData = route.request().postDataJSON();
      const decoded = Buffer.from(postData.content, 'base64').toString('utf8');
      courseJsonPuts.push(JSON.parse(decoded));
      await route.fulfill({ status: 201, json: { commit: { sha: 'coursejson-unique-topic-sha' } } });
      return;
    }

    await route.continue();
  });

  await context.route(/https:\/\/api\.github\.com\/repos\/ghAccount\/ghRepo\/contents\/instruction\/.*/, async (route: any) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill({ status: 201, json: { commit: { sha: 'topic-commit-sha' } } });
      return;
    }

    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 404, json: { message: 'Not Found' } });
      return;
    }

    await route.continue();
  });

  await navigateToCourse(page);
  await page.locator('.absolute.left-0\\.5').click();

  await page.getByRole('button', { name: '+ Add New Topic' }).first().click();
  await page.getByPlaceholder('Topic title').fill('Topic 1');
  await page.getByRole('button', { name: 'Generate', exact: true }).click();

  await expect.poll(() => courseJsonPuts.length).toBeGreaterThan(0);
  const latestCourseJson = courseJsonPuts[courseJsonPuts.length - 1];
  const topics = (latestCourseJson.modules || []).flatMap((m: any) => m.topics || []);
  const duplicateTitleTopics = topics.filter((t: any) => t.title === 'Topic 1');

  expect(duplicateTitleTopics).toHaveLength(2);
  expect(duplicateTitleTopics.some((t: any) => t.path === 'instruction/topic-1/topic-1.md')).toBeTruthy();
  expect(duplicateTitleTopics.some((t: any) => t.path === 'instruction/topic-1-2/topic-1-2.md')).toBeTruthy();
});

test('sidebar annotates topics with due dates from selected schedule', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      schedule: {
        id: 'a7db85a9-da40-4623-bce2-b99162b416f9',
        files: [{ id: 'default', title: 'Winter', path: 'instruction/schedule/schedule.md', default: true, state: 'published' }],
      },
      modules: [
        {
          title: 'Module 1',
          topics: [
            { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
            { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'Topic 1', type: 'instruction', path: 'instruction/topic-1.md' },
          ],
        },
      ],
    },
  });

  const context = page.context();
  await context.route(/https:\/\/raw\.githubusercontent\.com\/.*\/instruction\/schedule\/schedule\.md$/, async (route: any) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      body: `# Winter 2026 Schedule\n\n| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   | Sat Apr 4, 2026 | Intro | [Topic 1](../topic-1.md) | | |\n`,
    });
  });

  await navigateToCourseNoLogin(page);

  await expect(page.getByRole('button', { name: 'Module 1' })).toBeVisible();
  await expect(page.getByText('Topic 1')).toBeVisible();
  await expect(page.getByText('Apr 4')).toBeVisible();
});

test('sidebar highlights topics covered today and next from selected schedule', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      schedule: {
        id: 'a7db85a9-da40-4623-bce2-b99162b416f9',
        files: [{ id: 'default', title: 'Winter', path: 'instruction/schedule/schedule.md', default: true, state: 'published' }],
      },
      modules: [
        {
          title: 'Module 1',
          topics: [
            { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
            { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'Topic 1', type: 'instruction', path: 'instruction/topic-1.md' },
            { id: '4d5e6f7a-8b9c-0d1e-2f3a-4b5c6d7e8f90', title: 'Topic 2', type: 'instruction', path: 'instruction/topic-2.md' },
          ],
        },
      ],
    },
  });

  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const context = page.context();
  await context.route(/https:\/\/raw\.githubusercontent\.com\/.*\/instruction\/schedule\/schedule\.md$/, async (route: any) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      body: `# Winter 2026 Schedule\n\n| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   | ${iso(today)} | Intro |  | Topic 1 | |\n|  1   | ${iso(tomorrow)} | Intro |  | Topic 2 | |\n`,
    });
  });

  await navigateToCourseNoLogin(page);

  const topic1Row = page.getByRole('link', { name: 'Topic 1' }).locator('xpath=ancestor::li[1]');
  const topic2Row = page.getByRole('link', { name: 'Topic 2' }).locator('xpath=ancestor::li[1]');

  await expect(topic1Row).toHaveClass(/bg-orange-50/);
  await expect(topic2Row).toHaveClass(/bg-blue-50/);

  // The module heading reflects the strongest status among its topics ('today' wins over 'next').
  const moduleHeading = page.getByRole('button', { name: 'Module 1' });
  await expect(moduleHeading).toHaveClass(/text-orange-500/);
  await expect(moduleHeading).toHaveClass(/font-bold/);
});

test('the sidebar toggle sits beside the sidebar tabs and floats over the content when collapsed', async ({ page }) => {
  await initBasicCourse({ page });
  await navigateToCourse(page);

  await expect(page.getByRole('button', { name: 'Course', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Course', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Course', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
});
