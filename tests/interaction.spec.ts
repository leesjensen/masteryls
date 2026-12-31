import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse, navigateToCourseNoLogin } from './testInit';

async function setMonacoModelValue(page: any, matcherText: string, nextValue: string) {
  await page.evaluate(
    ({ matcherText, nextValue }) => {
      const monaco = (window as any).monaco;
      const models = monaco?.editor?.getModels?.() || [];
      const model = models.find((candidate: any) => String(candidate.getValue()).includes(matcherText));
      if (!model) {
        throw new Error(`Unable to find Monaco model containing: ${matcherText}`);
      }
      model.setValue(nextValue);
    },
    { matcherText, nextValue },
  );
}

test('interaction multiple choice', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123456", "title":"Multiple choice", "type":"multiple-choice" }
Simple **multiple choice** question

- [ ] This is **not** the right answer
- [x] This is _the_ right answer
- [ ] This one has a [link](https://cow.com)
- [ ] This one has an image ![Stock Photo](https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=400&q=80)
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  await expect(page.getByRole('radio', { name: 'This is the right answer' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'This is not the right answer' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'This one has a link' })).toBeVisible();
  await expect(page.getByText('Simple multiple choice')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Stock Photo' })).toBeVisible();

  await page.getByRole('radio', { name: 'This is the right answer' }).check();
  await expect(page.getByRole('radio', { name: 'This is the right answer' })).toBeChecked();
  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(page.locator('pre')).toContainText('Fantastic job');
  await expect(page.getByRole('img', { name: 'Solid: You nailed it' })).toBeVisible();
  await expect(page.locator('[aria-label*="out of 5 stars"]')).toHaveCount(0);
});

test('interaction multiple choice uses authored feedback for a selected choice instead of calling AI', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123499", "title":"Authored feedback", "type":"multiple-choice" }
Pick the right answer

- [ ] Wrong answer

  Not quite - review the material and try again.

- [x] Right answer

  Nice work, that's correct!
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });

  // Prove the AI feedback call is skipped: fail the test loudly if it's ever reached.
  await page.context().route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
    throw new Error('AI feedback should not be called when a choice has authored feedback');
  });

  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  await page.getByRole('radio', { name: 'Right answer' }).check();
  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(page.getByText("Nice work, that's correct!")).toBeVisible();
  await expect(page.getByText('Not quite - review the material and try again.')).not.toBeVisible();
});

test('root users can review multiple choice response counts', async ({ page }) => {
  const interactionId = 'a1b2c3d4-e5f6-7890-1234-567890123457';
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"${interactionId}", "title":"Reviewable question", "type":"multiple-choice" }
Choose an answer

- [ ] Wrong answer
- [x] Right answer
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });

  await page.context().route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route: any) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    const url = new URL(route.request().url());
    if (url.searchParams.get('learnerId')) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: [
        { id: 'bud-enrollment', catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b', learnerId: '15cb92ef-d2d0-4080-8770-999516448960' },
        { id: 'sally-enrollment', catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b', learnerId: 'afcfefde-6cab-4d49-bdf8-375972c6de3e' },
      ],
    });
  });

  await page.context().route(/.*supabase.co\/rest\/v1\/user(\?.+)?/, async (route: any) => {
    // Only the roster lookup (id=in.(...)); the signed-in user's own lookup keeps the default mock.
    if (route.request().method() !== 'GET' || !(new URL(route.request().url()).searchParams.get('id') || '').startsWith('in.')) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: [
        { id: '15cb92ef-d2d0-4080-8770-999516448960', name: 'Bud', email: 'bud@cow.com', settings: {} },
        { id: 'afcfefde-6cab-4d49-bdf8-375972c6de3e', name: 'Sally', email: 'sally@bud.com', settings: {} },
      ],
    });
  });

  let responseFetches = 0;
  await page.context().route(/.*supabase.co\/rest\/v1\/progress(\?.+)?/, async (route: any) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    const url = new URL(route.request().url());
    const interactionFilter = url.searchParams.get('interactionId') || '';
    if (!interactionFilter.includes(interactionId)) {
      await route.fallback();
      return;
    }
    responseFetches += 1;
    await route.fulfill({
      json: [
        // Bud answers wrong first, then retries to the correct answer.
        { id: 'bud-first', createdAt: '2026-01-01T00:00:00Z', userId: '15cb92ef-d2d0-4080-8770-999516448960', interactionId, type: 'quizSubmit', details: { type: 'multiple-choice', selected: [0], correct: [1], percentCorrect: 0 } },
        { id: 'bud-retry', createdAt: '2026-01-02T00:00:00Z', userId: '15cb92ef-d2d0-4080-8770-999516448960', interactionId, type: 'quizSubmit', details: { type: 'multiple-choice', selected: [1], correct: [1], percentCorrect: 100 } },
        // Sally gets it right on her only attempt.
        { id: 'sally-first', createdAt: '2026-01-03T00:00:00Z', userId: 'afcfefde-6cab-4d49-bdf8-375972c6de3e', interactionId, type: 'quizSubmit', details: { type: 'multiple-choice', selected: [1], correct: [1], percentCorrect: 100 } },
      ],
      headers: { 'content-range': '0-2/3' },
    });
  });

  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const interaction = page.locator(`[data-plugin-masteryls-id="${interactionId}"]`);
  await interaction.getByRole('button', { name: 'Show learner responses' }).click();
  await expect(interaction.getByRole('button', { name: 'Hide learner responses' })).toBeVisible();
  await expect.poll(() => responseFetches).toBe(1);
  await expect(interaction.getByText('Choice summary')).toBeVisible();
  await expect(interaction.getByText(/2 learners.*first attempt/)).toBeVisible();

  // The distribution is first attempts: Bud's wrong first pick is counted, not his corrected retry.
  await expect(interaction.locator('tbody tr').filter({ hasText: 'Wrong answer' })).toContainText('1');
  await expect(interaction.locator('tbody tr').filter({ hasText: 'Right answer' })).toContainText('1');
  await expect(interaction.locator('tbody tr').filter({ hasText: 'Right answer' })).toContainText('(correct)');

  // Stats computed from the full attempt history.
  await expect(interaction.getByText('First-try correct')).toBeVisible();
  await expect(interaction.getByText('1 of 2')).toBeVisible(); // first-try correct: only Sally
  await expect(interaction.getByText('Eventually correct')).toBeVisible();
  await expect(interaction.getByText('2 of 2')).toBeVisible(); // both reach correct
  await expect(interaction.getByText('1.5')).toBeVisible(); // 3 attempts / 2 learners

  // With no learner filter: the summary only, with no paging, Observe, or refresh button.
  await expect(interaction.getByRole('button', { name: 'Next learner' })).toHaveCount(0);
  await expect(interaction.getByRole('link', { name: 'Observe' })).toHaveCount(0);
  await expect(interaction.getByRole('button', { name: 'Refresh responses' })).toHaveCount(0);

  // Typing part of a name or email keeps the matching learners and pages through their latest responses.
  const learnerFilter = interaction.getByRole('searchbox', { name: 'Filter by learner' });
  await learnerFilter.fill('BU'); // case-insensitive; matches Bud by name (and Sally's email, sally@bud.com)
  await expect(interaction.getByText('Choice summary')).toHaveCount(0);
  await expect(interaction.getByText('1 of 2')).toBeVisible();
  await learnerFilter.fill('bud@');
  await expect(interaction.getByTestId('review-learner-name')).toHaveText('Bud');
  await expect(interaction.getByText('1 of 1')).toBeVisible();
  await expect(interaction.getByText('Score: 100%')).toBeVisible(); // his latest attempt, not the first
  await expect(interaction.getByRole('link', { name: 'Observe' })).toBeVisible();

  // No match keeps the same controls (and focus) and shows 0 of 0.
  await learnerFilter.fill('zzz');
  await expect(interaction.getByText('No matching learners.')).toBeVisible();
  await expect(interaction.getByText('0 of 0')).toBeVisible();
  await expect(learnerFilter).toBeFocused();
  await learnerFilter.fill('');
  await expect(interaction.getByText('Choice summary')).toBeVisible();

  // Reopening the panel reloads the responses (this replaced the refresh button).
  await interaction.getByRole('button', { name: 'Hide learner responses' }).click();
  await expect(interaction.getByRole('button', { name: 'Show learner responses (2)' })).toBeVisible();
  await expect(interaction.getByText('Choice summary')).toHaveCount(0);
  await interaction.getByRole('button', { name: 'Show learner responses (2)' }).click();
  await expect.poll(() => responseFetches).toBe(2);
  await expect(interaction.getByText('Choice summary')).toBeVisible();

  // Observe drops into the shown learner on this topic.
  await interaction.getByRole('searchbox', { name: 'Filter by learner' }).fill('sally');
  await interaction.getByRole('link', { name: 'Observe' }).click();
  await expect(page.getByText(/Observe mode is active for/)).toBeVisible();
});

test('interaction multiple choice is disabled when not logged in', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123401", "title":"Multiple choice", "type":"multiple-choice" }
Simple **multiple choice** question

- [ ] This is **not** the right answer
- [x] This is _the_ right answer
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourseNoLogin(page);

  await page.getByText('topic 1').click();

  await expect(page.getByText('This interaction is disabled.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Login' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'This is the right answer' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeDisabled();
});

test('interaction multiple select', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123499", "title":"Multiple select", "type":"multiple-select"}
Simple **multiple select** question

- [x] Good 1
- [ ] Bad 1
- [ ] Bad 2
- [x] Good 2
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  await expect(page.getByRole('checkbox', { name: 'Good 1' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Bad 1' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Bad 2' })).toBeVisible();
  await expect(page.getByText('Simple multiple select')).toBeVisible();

  await page.getByRole('checkbox', { name: 'Good 1' }).check();
  await expect(page.getByRole('checkbox', { name: 'Good 1' })).toBeChecked();
  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(page.locator('pre')).toContainText('Fantastic job');
});

test('interaction prompt renders fenced code without invalid paragraph nesting', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });

  const interactionMarkdown = `
# Prompt
\`\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123498", "title":"Prompt", "type":"prompt"}
Explain this HTML:

\`\`\`html
<pre>code sample</pre>
\`\`\`
\`\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  await expect(page.locator('[data-plugin-masteryls-body] pre code')).toContainText('<pre>code sample</pre>');
  expect(consoleErrors.some((error) => error.includes('<pre> cannot be a descendant of <p>'))).toBe(false);
});

test('interaction web page renders relative html file', async ({ page }) => {
  const interactionMarkdown = `
# Web Page
\`\`\`masteryls
{"id":"a3b2a9f8-25e3-4ca4-8cca-42f3eb20537e", "title":"Web page", "type":"web-page" "file":"index.html", "height":520}
\`\`\`
`;

  await page.route(/https:\/\/raw\.githubusercontent\.com\/ghAccount\/ghRepo\/main\/(something\/more\/)?index\.html/, async (route) => {
    await route.fulfill({
      body: '<!doctype html><html><body style="margin:24px"><h1>Embedded Web Page</h1><div style="width:2000px;height:2000px"></div></body></html>',
      contentType: 'text/html; charset=utf-8',
    });
  });

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();
  await expect(page).toHaveURL(/\/topic\/3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f/);

  const iframe = page.locator('iframe[title="Web page"]');
  const frameContainer = page.locator('[data-plugin-masteryls-web-page]');
  const resizeHandle = page.locator('[data-plugin-masteryls-web-page-resize-handle]');
  await expect(iframe).toBeVisible();
  await expect(page.getByText('Web page', { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-plugin-masteryls-root][data-plugin-masteryls-type="web-page"]')).toHaveCount(0);
  await expect(frameContainer).toHaveCSS('height', '520px');
  await expect(frameContainer).toHaveCSS('border-top-width', '0px');
  await expect(frameContainer).toHaveCSS('resize', 'vertical');
  await expect(iframe).toHaveAttribute('data-src', 'https://raw.githubusercontent.com/ghAccount/ghRepo/main/something/more/index.html');
  await expect(page.frameLocator('iframe[title="Web page"]').getByRole('heading', { name: 'Embedded Web Page' })).toBeVisible();

  const iframeHandle = await iframe.elementHandle();
  const frame = await iframeHandle?.contentFrame();
  if (!frame) throw new Error('Expected web page iframe to have a frame');
  const frameSizing = await frame.evaluate(() => ({
    bodyMargin: getComputedStyle(document.body).margin,
    bodyOverflow: getComputedStyle(document.body).overflow,
    clientHeight: document.documentElement.clientHeight,
    clientWidth: document.documentElement.clientWidth,
    htmlOverflow: getComputedStyle(document.documentElement).overflow,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
  }));
  expect(frameSizing.bodyMargin).toBe('0px');
  expect(frameSizing.bodyOverflow).toBe('auto');
  expect(frameSizing.htmlOverflow).toBe('auto');
  expect(Math.abs(frameSizing.innerHeight - frameSizing.clientHeight)).toBeLessThanOrEqual(1);
  expect(Math.abs(frameSizing.innerWidth - frameSizing.clientWidth)).toBeLessThanOrEqual(1);

  const box = await frameContainer.boundingBox();
  if (!box) throw new Error('Expected web page frame to have a bounding box');
  await resizeHandle.hover();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 80);
  await page.mouse.up();

  await expect
    .poll(async () => {
      const resizedBox = await frameContainer.boundingBox();
      return resizedBox?.height || 0;
    })
    .toBeGreaterThan(580);

  const expandedBox = await frameContainer.boundingBox();
  if (!expandedBox) throw new Error('Expected resized web page frame to have a bounding box');
  await resizeHandle.hover();
  await page.mouse.down();
  await page.mouse.move(expandedBox.x + expandedBox.width / 2, expandedBox.y + 120);
  await expect(iframe).toHaveCSS('pointer-events', 'none');
  await page.mouse.up();
  await expect(iframe).toHaveCSS('pointer-events', 'auto');

  await expect
    .poll(async () => {
      const resizedBox = await frameContainer.boundingBox();
      return resizedBox?.height || 0;
    })
    .toBeLessThan(expandedBox.height - 100);
});

test('interaction prompt', async ({ page }) => {
  const markdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123459", "title":"Prompt", "type":"prompt" }
Simple **prompt** question
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: markdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  const geminiRequest = page.waitForRequest((request) => /functions\/v1\/gemini/.test(request.url()) && request.method() === 'POST');

  await expect(page.getByText('Prompt', { exact: true })).toBeVisible();
  await expect(page.getByText('Simple prompt question')).toBeVisible();

  await page.getByRole('textbox').click();
  await page.getByRole('textbox').fill('example prompt');

  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('pre')).toContainText('Fantastic job on this question!');

  // The AI sees the author's activity instructions and course context, not just the learner's prompt.
  const payload = (await geminiRequest).postData() || '';
  expect(payload).toContain('START OF ACTIVITY INSTRUCTIONS');
  expect(payload).toContain('Simple prompt question');
  expect(payload).toContain('Audience level: University student');
  expect(payload).toContain('example prompt');
});

test('interaction ai web page stores generated html submission', async ({ page }) => {
  const generatedHtml = '<!doctype html><html><body><main><h1>Generated AI Page</h1><p>Responsive layout submitted.</p></main></body></html>';
  const interactionMarkdown = `
# AI Web Page
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123460", "title":"AI web page", "type":"ai-web-page", "height":420}
Create an HTML page from your prompt.
\`\`\`
`;

  const feedbackText = 'Great work! Your page matches the prompt well.';
  let geminiCallCount = 0;
  await page.route(/.*supabase\.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    if (route.request().method() === 'POST') {
      geminiCallCount++;
      const text = geminiCallCount === 1 ? `\`\`\`html\n${generatedHtml}\n\`\`\`` : `{"percentCorrect": 85}\n${feedbackText}`;
      await route.fulfill({ json: { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP', index: 0 }] } });
      return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();
  await expect(page).toHaveURL(/\/topic\/3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f/);
  await expect(page.getByText('AI web page', { exact: true })).toBeVisible();
  await expect(page.getByText('Create an HTML page from your prompt.')).toBeVisible();

  await page.getByRole('button', { name: /AI assistance/ }).click();

  const promptInput = page.getByPlaceholder('Describe the web page you want to generate ...');
  const generateButton = page.getByRole('button', { name: 'Generate page' });
  await promptInput.click();
  await promptInput.fill('Make a responsive page about CSS grid.');
  await expect(generateButton).toBeEnabled();
  await generateButton.click();

  const iframe = page.locator('iframe[title="AI web page"]');
  await expect(iframe).toBeVisible();
  await expect(page.frameLocator('iframe[title="AI web page"]').getByRole('heading', { name: 'Generated AI Page' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Execute prompt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();

  const progressPost = page.waitForRequest((request) => request.method() === 'POST' && /supabase\.co\/functions\/v1\/progressrecord/.test(request.url()));
  await page.getByRole('button', { name: 'Submit' }).click();

  const progressRequest = await progressPost;
  const progressBody = progressRequest.postDataJSON();
  expect(progressBody.type).toBe('quizSubmit');
  expect(progressBody.interactionId).toBe('a1b2c3d4-e5f6-7890-1234-567890123460');
  expect(progressBody.details.prompt).toBe('Make a responsive page about CSS grid.');
  expect(progressBody.details.html).toContain('Generated AI Page');
  expect(progressBody.details.percentCorrect).toBe(100);
  expect(progressBody.details.feedback).toBe('Submission received. Full credit awarded.');
  await expect(page.getByRole('button', { name: 'Submit' })).toBeDisabled();

  // Newly submitted work should appear in history immediately.
  await page.getByRole('button', { name: /Submission history/ }).click();
  await expect(page.locator('[data-plugin-masteryls-history-item]').first()).toBeVisible();
  await expect(
    page
      .locator('[data-plugin-masteryls-history-item]')
      .first()
      .getByRole('img', { name: /^Solid:/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: /Submission history/ }).click();

  await page.getByRole('button', { name: /Source code/ }).click();
  const sourceEditor = page.locator('[data-plugin-masteryls-ai-web-page-source]');
  await expect(sourceEditor).toBeVisible();
  await expect(sourceEditor).toHaveCSS('resize', 'vertical');
  await expect(sourceEditor).toContainText('Generated AI Page');

  const sourceResizeHandle = page.locator('[data-plugin-masteryls-ai-web-page-source-resize-handle]');
  const sourceBox = await sourceEditor.boundingBox();
  if (!sourceBox) throw new Error('Expected source editor to have a bounding box');
  await sourceResizeHandle.hover();
  await page.mouse.down();
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height + 80);
  await page.mouse.up();

  await expect
    .poll(async () => {
      const resizedBox = await sourceEditor.boundingBox();
      return resizedBox?.height || 0;
    })
    .toBeGreaterThan(sourceBox.height + 50);

  const editedHtml = generatedHtml.replace('Generated AI Page', 'Edited AI Page');
  const sourceEditorInput = sourceEditor.getByRole('textbox', { name: 'Editor content' });
  await sourceEditorInput.click({ force: true });
  await setMonacoModelValue(page, 'Generated AI Page', editedHtml);
  await expect(page.getByRole('button', { name: 'Apply HTML changes' })).toBeEnabled();
  await page.getByRole('button', { name: 'Apply HTML changes' }).click();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeEnabled();

  await expect(page.frameLocator('iframe[title="AI web page"]').getByRole('heading', { name: 'Edited AI Page' })).toBeVisible();

  // Set up history GET mock (page-level overrides context-level for future requests)
  const historicalHtml = '<!doctype html><html><body><main><h1>Historical Page</h1></main></body></html>';
  await page.route(/.*supabase\.co\/rest\/v1\/progress(\?.+)?/, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        json: [
          {
            id: 'history-1',
            createdAt: '2025-11-30T15:00:00.000Z',
            details: { type: 'ai-web-page', prompt: 'Build a CSS grid demo', html: historicalHtml, percentCorrect: 60, feedback: 'Excellent CSS grid implementation!' },
          },
        ],
      });
      return;
    }
    await route.fulfill({ status: 200, json: {} });
  });

  await page.getByRole('button', { name: /Submission history/ }).click();
  await expect(page.locator('[data-plugin-masteryls-history-item]').first()).toBeVisible();
  const historicalItem = page.locator('[data-plugin-masteryls-history-item]').filter({ has: page.getByRole('img', { name: /^Building:/ }) });
  await expect(historicalItem).toBeVisible();

  await historicalItem.click();
  await expect(page.frameLocator('iframe[title="AI web page"]').getByRole('heading', { name: 'Historical Page' })).toBeVisible();
});

test('interaction submission file', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123451", "title":"File submission", "type":"file-submission" }
Simple **file submission** question
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  await expect(page.getByText('File submission', { exact: true })).toBeVisible();
  await expect(page.getByText('Simple file submission question')).toBeVisible();

  // Set the files using a file chooser interception
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByText('Click to upload').click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'test.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('test file content'),
  });

  // Wait for the file to be processed and displayed in the UI
  await expect(page.locator('text=Selected files')).toBeVisible();
  await expect(page.locator('text=test.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Submit files' }).click();
  await expect(page.locator('pre')).toContainText('Submission received. 1 file, 17 Bytes.');
});

test('interaction submission url', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123457", "title":"URL submission", "type":"url-submission" }
Simple **url submission** question
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  await expect(page.getByText('URL submission', { exact: true })).toBeVisible();
  await expect(page.getByText('Simple url submission question')).toBeVisible();

  const urlInput = page.locator('input[type="url"]');
  await urlInput.click();
  await urlInput.clear();
  await urlInput.fill('https://cow.com');
  await expect(urlInput).toHaveValue('https://cow.com');

  await page.getByRole('button', { name: 'Submit URL' }).click();

  //await page.getByText('Submission received.').waitFor({ timeout: 10000 });
  await expect(page.getByText('Submission received.')).toBeVisible();
});

test('interaction submission url validates through urlvalidator when enabled', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123458", "title":"URL submission", "type":"url-submission", "validateUrl":true }
Simple **url submission** question
\`\`\`
`;

  const validationCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/urlvalidator(?:\/)?(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    validationCalls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, status: 200 } });
  });

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();
  await expect(page.locator('input[type="url"]')).toBeVisible();

  const urlInput = page.locator('input[type="url"]');
  await urlInput.click();
  await urlInput.clear();
  await urlInput.fill('https://cow.com');
  await expect(urlInput).toHaveValue('https://cow.com');

  await page.getByRole('button', { name: 'Submit URL' }).click();

  await expect.poll(() => validationCalls.length).toBe(1);
  expect(validationCalls[0].url).toBe('https://cow.com/');
  await expect(page.getByText('URL verified successfully.', { exact: false })).toBeVisible();
});

test('interaction submission url uses urlPrompt and gradingCriteria for AI grading', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123459", "title":"URL submission", "type":"url-submission", "urlPrompt":"Convert the user provided URL to create a URL that is the path to the raw GitHub content for the README.md file.", "gradingCriteria":"- the content contains a section named HTML Deliverable" }
Simple **url submission** question
\`\`\`
`;

  const geminiCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    geminiCalls.push(body);

    if (geminiCalls.length === 1) {
      await route.fulfill({
        status: 200,
        json: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'https://raw.githubusercontent.com/byucsstudent/startup/main/README.md',
                  },
                ],
                role: 'model',
              },
              finishReason: 'STOP',
              index: 0,
            },
          ],
        },
      });
      return;
    }

    await route.fulfill({
      status: 200,
      json: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"percentCorrect": 88}\n## Summary\nGreat work. You covered the HTML Deliverable section and most rubric items clearly.',
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    });
  });

  const urlValidatorCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/urlvalidator(?:\/)?(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    urlValidatorCalls.push(body);
    await route.fulfill({
      status: 200,
      json: {
        ok: true,
        status: 200,
        title: 'Startup README',
        contentExcerpt: '# HTML Deliverable\n- [x] item 1\n- [ ] item 2',
      },
    });
  });

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  await expect(page.locator('input[type="url"]')).toBeVisible();

  const urlInput = page.locator('input[type="url"]');
  await urlInput.click();
  await urlInput.clear();
  await urlInput.fill('https://raw.githubusercontent.com/byucsstudent/startup');
  await expect(urlInput).toHaveValue('https://raw.githubusercontent.com/byucsstudent/startup');

  await page.getByRole('button', { name: 'Submit URL' }).click();

  await expect.poll(() => geminiCalls.length).toBe(2);
  await expect.poll(() => urlValidatorCalls.length).toBe(1);
  expect(urlValidatorCalls[0].url).toBe('https://raw.githubusercontent.com/byucsstudent/startup/main/README.md');
  await expect(page.getByRole('heading', { level: 2, name: 'Summary' })).toBeVisible();
  await expect(page.getByText('Great work. You covered the HTML Deliverable section and most rubric items clearly.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Solid: You nailed it' })).toBeVisible();
});

test('interaction submission url uses gradingCriteria directly when urlPrompt is missing', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123460", "title":"URL submission", "type":"url-submission", "gradingCriteria":"- the content contains a section named HTML Deliverable" }
Simple **url submission** question
\`\`\`
`;

  const geminiCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    geminiCalls.push(await route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      json: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"percentCorrect": 77}\nGood progress. You included part of the expected deliverable checklist.',
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      },
    });
  });

  const urlValidatorCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/urlvalidator(?:\/)?(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    urlValidatorCalls.push(await route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      json: {
        ok: true,
        status: 200,
        title: 'Startup README',
        contentExcerpt: '# HTML Deliverable\n- [x] item 1\n- [ ] item 2',
      },
    });
  });

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  await expect(page.locator('input[type="url"]')).toBeVisible();

  const urlInput = page.locator('input[type="url"]');
  await urlInput.click();
  await urlInput.clear();
  await urlInput.fill('https://raw.githubusercontent.com/byucsstudent/startup/main/README.md');
  await expect(urlInput).toHaveValue('https://raw.githubusercontent.com/byucsstudent/startup/main/README.md');

  await page.getByRole('button', { name: 'Submit URL' }).click();

  await expect.poll(() => geminiCalls.length).toBe(1);
  await expect.poll(() => urlValidatorCalls.length).toBe(1);
  expect(urlValidatorCalls[0].url).toBe('https://raw.githubusercontent.com/byucsstudent/startup/main/README.md');
  expect(urlValidatorCalls[0].maxChars).toBe(100000);
  // A page that fit within the limit gets no partial-submission notice.
  expect(geminiCalls[0].body.contents[0].parts[0].text).not.toContain('partial submission');
  await expect(page.getByText('Good progress. You included part of the expected deliverable checklist.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Building: You have the main idea' })).toBeVisible();
});

test('interaction submission url tells the AI when the fetched page was truncated', async ({ page }) => {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123461", "title":"URL submission", "type":"url-submission", "gradingCriteria":"- the content contains a section named HTML Deliverable" }
Simple **url submission** question
\`\`\`
`;

  const geminiPrompts: string[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    geminiPrompts.push((await route.request().postDataJSON()).body.contents[0].parts[0].text);
    await route.fulfill({ status: 200, json: { candidates: [{ content: { parts: [{ text: '{"percentCorrect": 90}\nLooks good.' }], role: 'model' }, finishReason: 'STOP', index: 0 }] } });
  });

  await page.route(/.*supabase.co\/functions\/v1\/urlvalidator(?:\/)?(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    await route.fulfill({ status: 200, json: { ok: true, status: 200, title: 'Startup README', contentExcerpt: '# HTML Deliverable\n- [x] item 1', truncated: true, contentChars: 83412 } });
  });

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const urlInput = page.locator('input[type="url"]');
  await urlInput.fill('https://raw.githubusercontent.com/byucsstudent/startup/main/README.md');
  await page.getByRole('button', { name: 'Submit URL' }).click();

  await expect.poll(() => geminiPrompts.length).toBe(1);
  expect(geminiPrompts[0]).toContain('IMPORTANT — partial submission');
  expect(geminiPrompts[0]).toContain('of 83,412 characters');
  expect(geminiPrompts[0]).toContain('Do NOT report an expected section');
  // The learner sees the AI feedback plus a fixed note saying only part of the page was reviewed.
  await expect(page.getByText('Looks good.')).toBeVisible();
  await expect(page.getByText(/only the first 31 of its 83,412 characters were reviewed/)).toBeVisible();
});

test('project submission requires manual sync button to post grade via canvasgradebook', async ({ page }) => {
  const interactionMarkdown = `
# Project Submission
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123470", "title":"URL submission", "type":"url-submission", "syncGrade":true }
Submit your project URL.
\`\`\`
`;

  const gradebookCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/canvas(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    await route.fulfill({
      status: 200,
      json: [{ id: 42, email: 'bud@cow.com', login_id: 'bud@cow.com' }],
    });
  });
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }
    gradebookCalls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, postedGrade: 100 } });
  });

  await initBasicCourse({
    page,
    topicMarkdown: interactionMarkdown,
    courseJsonOverride: {
      externalRefs: {
        canvasCourseId: '12345',
        canvasScheduleFileId: 'default',
      },
      modules: [
        {
          title: 'Projects',
          topics: [
            {
              id: 'project-topic-1',
              title: 'Project Topic',
              type: 'project',
              points: 100,
              path: 'something/more/topic1.md',
              externalRefs: { canvasAssignmentId: 999 },
            },
          ],
        },
      ],
    },
  });
  // The Canvas due-date schedule is a DB schedule row (externalRefs.canvasScheduleFileId = its id).
  await page.route(/.*supabase.co\/rest\/v1\/schedule(\?.+)?/, async (route: any) => {
    await route.fulfill({
      json: [{ id: 'default', catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b', title: 'Schedule', contentPath: 'https://raw.githubusercontent.com/ghAccount/ghRepo/main/schedule/schedule.md', createdAt: '2026-01-01T00:00:00Z' }],
    });
  });
  await page.context().route('https://raw.githubusercontent.com/**/schedule/schedule.md', async (route: any) => {
    await route.fulfill({
      body: `# Schedule

| Week | Date | Module | Due | Topics Covered | Slides |
| :--: | ---- | ------ | --- | -------------- | ------ |
| 1 | 2026-09-24 | Projects | [Project Topic](../something/more/topic1.md) | | |
`,
      contentType: 'text/plain; charset=utf-8',
    });
  });

  await navigateToCourse(page);
  await expect(page).toHaveURL(/\/topic\/project-topic-1/);

  await page.locator('input[type="url"]').fill('https://example.com/my-project');
  await expect(page.getByRole('button', { name: 'Get feedback' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit URL' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Get feedback' }).click();

  await expect(page.getByText('Submission received.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit to Gradebook' })).toBeVisible();
  await expect.poll(() => gradebookCalls.length).toBe(0);

  const gradebookProgressPost = page.waitForRequest((request) => {
    return request.method() === 'POST' && /supabase\.co\/functions\/v1\/progressrecord/.test(request.url()) && request.postDataJSON()?.type === 'canvasGradebookSubmit';
  });
  await page.getByRole('button', { name: 'Submit to Gradebook' }).click();
  const gradebookProgressRequest = await gradebookProgressPost;
  const gradebookProgressBody = gradebookProgressRequest.postDataJSON();
  expect(gradebookProgressBody.interactionId).toBe('a1b2c3d4-e5f6-7890-1234-567890123470');
  expect(gradebookProgressBody.details.canvasSubmittedAt).toEqual(expect.any(String));
  expect(gradebookProgressBody.details.canvasSyncState).toBe('success');

  await expect(page.getByText(/Submitted to Gradebook on/)).toBeVisible();
  await expect(page.getByText('Grade submitted to Gradebook.')).toHaveCount(0);
  await expect.poll(() => gradebookCalls.length).toBe(1);
  const payload = gradebookCalls[0];
  expect(payload.courseId).toBe('12345');
  expect(payload.topicType).toBe('project');
  expect(payload.percentCorrect).toBe(100);
  expect(payload.pointsPossible).toBe(100);
  expect(payload.canvasAssignmentId).toBe(999);
  expect(typeof payload.learnerEmail).toBe('string');
  expect(payload.learnerEmail.length).toBeGreaterThan(0);
  expect(payload.autoGrade).toBe(false);
  expect(payload.submissionUrl).toBe('https://example.com/my-project');
  expect(typeof payload.feedback).toBe('string');
  expect(payload.feedback).toMatch(/^Due date delta [+-]?\d+/);
  expect(payload.feedback).toContain('Submission received.');
  expect(payload.feedback.length).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByText('Submission received.')).toBeVisible();
  await expect(page.getByText(/Submitted to Gradebook on/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit again to Gradebook' })).toBeVisible();
});

test('project submission sends autoGrade true when configured', async ({ page }) => {
  const interactionMarkdown = `
# Project Submission
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123474", "title":"URL submission", "type":"url-submission", "syncGrade":true, "autoGrade":true }
Submit your project URL.
\`\`\`
`;

  const gradebookCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/canvas(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    await route.fulfill({
      status: 200,
      json: [{ id: 42, email: 'bud@cow.com', login_id: 'bud@cow.com' }],
    });
  });
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }
    gradebookCalls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, postedGrade: 100 } });
  });

  await initBasicCourse({
    page,
    topicMarkdown: interactionMarkdown,
    courseJsonOverride: {
      externalRefs: {
        canvasCourseId: '12345',
      },
      modules: [
        {
          title: 'Projects',
          topics: [
            {
              id: 'project-topic-4',
              title: 'Project Topic',
              type: 'project',
              points: 100,
              path: 'something/more/topic1.md',
              externalRefs: { canvasAssignmentId: 1003 },
            },
          ],
        },
      ],
    },
  });

  await navigateToCourse(page);
  await expect(page).toHaveURL(/\/topic\/project-topic-4/);

  await page.locator('input[type="url"]').fill('https://example.com/my-autograded-project');
  await page.getByRole('button', { name: 'Get feedback' }).click();
  await page.getByRole('button', { name: 'Submit to Gradebook' }).click();

  await expect.poll(() => gradebookCalls.length).toBe(1);
  const payload = gradebookCalls[0];
  expect(payload.autoGrade).toBe(true);
  expect(payload.submissionUrl).toBe('https://example.com/my-autograded-project');
});

test('exam completion posts grade via canvasgradebook', async ({ page }) => {
  const examMarkdown = `
# Exam
\`\`\`masteryls
{"id":"exam-q1", "title":"Q1", "type":"multiple-choice" }
Pick the right answer.

- [ ] No
- [x] Yes
\`\`\`
`;

  const gradebookCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    // The course-level gradebook eligibility check also hits this endpoint (mode: 'check')
    // when a course is Canvas-linked. Only count actual grade posts.
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }

    gradebookCalls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, postedGrade: 200 } });
  });

  await initBasicCourse({
    page,
    topicMarkdown: examMarkdown,
    courseJsonOverride: {
      externalRefs: {
        canvasCourseId: '12345',
      },
      modules: [
        {
          title: 'Exams',
          topics: [
            {
              id: 'exam-topic-1',
              title: 'Exam Topic',
              type: 'exam',
              points: 200,
              path: 'something/more/topic1.md',
              externalRefs: { canvasQuizId: 701 },
            },
          ],
        },
      ],
    },
  });

  await navigateToCourse(page);
  await expect(page).toHaveURL(/\/topic\/exam-topic-1/);

  await page.getByRole('button', { name: 'Start exam' }).click();
  await page.getByRole('radio', { name: 'Yes' }).check();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Submit exam' }).click();

  await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
  await expect.poll(() => gradebookCalls.length).toBe(1);
  const payload = gradebookCalls[0];
  expect(payload.courseId).toBe('12345');
  expect(payload.topicType).toBe('exam');
  expect(payload.pointsPossible).toBe(200);
  expect(payload.canvasQuizId).toBe(701);
});

test('project submission still succeeds when canvasgradebook denies request', async ({ page }) => {
  const interactionMarkdown = `
# Project Submission
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123471", "title":"URL submission", "type":"url-submission", "syncGrade":true }
Submit your project URL.
\`\`\`
`;

  await page.route(/.*supabase.co\/functions\/v1\/canvas(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    await route.fulfill({
      status: 200,
      json: [{ id: 42, email: 'bud@cow.com', login_id: 'bud@cow.com' }],
    });
  });
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const body = await route.request().postDataJSON();
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }
    await route.fulfill({ status: 403, json: { error: 'User is not authorized to update this grade' } });
  });

  await initBasicCourse({
    page,
    topicMarkdown: interactionMarkdown,
    courseJsonOverride: {
      externalRefs: {
        canvasCourseId: '12345',
      },
      modules: [
        {
          title: 'Projects',
          topics: [
            {
              id: 'project-topic-2',
              title: 'Project Topic',
              type: 'project',
              points: 100,
              path: 'something/more/topic1.md',
              externalRefs: { canvasAssignmentId: 1001 },
            },
          ],
        },
      ],
    },
  });

  await navigateToCourse(page);
  await expect(page).toHaveURL(/\/topic\/project-topic-2/);

  await page.locator('input[type="url"]').fill('https://example.com/my-project');
  await page.getByRole('button', { name: 'Get feedback' }).click();

  await expect(page.getByText('Submission received.')).toBeVisible();
  await page.getByRole('button', { name: 'Submit to Gradebook' }).click();
  await expect(page.getByText('User is not authorized to update this grade')).toBeVisible();
});

test('project submission without syncGrade does not show sync button or post canvas grade', async ({ page }) => {
  const interactionMarkdown = `
# Project Submission
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123473", "title":"URL submission", "type":"url-submission" }
Submit your project URL.
\`\`\`
`;

  const gradebookCalls: any[] = [];
  await page.route(/.*supabase.co\/functions\/v1\/canvas(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    await route.fulfill({
      status: 200,
      json: [{ id: 42, email: 'bud@cow.com', login_id: 'bud@cow.com' }],
    });
  });
  await page.route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    const body = await route.request().postDataJSON();
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }
    gradebookCalls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, postedGrade: 100 } });
  });

  await initBasicCourse({
    page,
    topicMarkdown: interactionMarkdown,
    courseJsonOverride: {
      externalRefs: {
        canvasCourseId: '12345',
      },
      modules: [
        {
          title: 'Projects',
          topics: [
            {
              id: 'project-topic-3',
              title: 'Project Topic',
              type: 'project',
              points: 100,
              path: 'something/more/topic1.md',
              externalRefs: { canvasAssignmentId: 1002 },
            },
          ],
        },
      ],
    },
  });

  await navigateToCourse(page);
  await expect(page).toHaveURL(/\/topic\/project-topic-3/);

  await page.locator('input[type="url"]').fill('https://example.com/no-sync-project');
  await page.getByRole('button', { name: 'Submit URL' }).click();

  await expect(page.getByText('Submission received.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit to Gradebook' })).toHaveCount(0);
  await expect.poll(() => gradebookCalls.length).toBe(0);
});

test('interaction essay', async ({ page }) => {
  await verifyAiEssayResponse(page, 'Good job joe', 'Good job joe');
});

test('interaction essay with student name', async ({ page }) => {
  await verifyAiEssayResponse(page, 'Hi [Student Name]\nwell done', 'Hi Bud well done');
});

test('interaction essay with student name possessive', async ({ page }) => {
  await verifyAiEssayResponse(page, "Hi [Student's Name]\nwell done", 'Hi Bud well done');
});

test('interaction teaching submit session', async ({ page }) => {
  const interactionMarkdown = `
# Teaching
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123472", "title":"Teach me", "type":"teaching" }
Help the learner understand testing.
\`\`\`
`;

  await setAiResponse(page, 'Nice explanation.\n\nUnderstanding Score: 82%');
  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  const respondButton = page.getByRole('button', { name: 'Respond' });
  const submitSession = page.getByRole('button', { name: 'Submit session' });
  const clearButton = page.getByRole('button', { name: 'Clear' });
  const input = page.getByPlaceholder('As a teacher, respond to the learner ...');

  await expect(submitSession).toBeDisabled();
  await expect(clearButton).toBeDisabled();

  await input.fill('I would explain testing with small examples.');
  await expect(respondButton).toBeEnabled();
  await respondButton.click();

  await expect(page.getByRole('img', { name: /^Solid:/ })).toBeVisible();
  await expect(submitSession).toBeEnabled();
  await expect(clearButton).toBeEnabled();

  await submitSession.click();
  await expect(page.getByText('Session submitted')).toBeVisible();
});

test('interaction teaching sends the surrounding topic content and course context to the AI student', async ({ page }) => {
  const interactionMarkdown = `
# Teaching

Unit tests verify one small behavior in isolation.

\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123474", "title":"Teach me testing", "type":"teaching" }
Why should I write unit tests?
\`\`\`
`;

  let geminiBody: any = null;
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    geminiBody = route.request().postDataJSON();
    await route.fulfill({ json: { candidates: [{ content: { parts: [{ text: 'Good point.\n\nUnderstanding Score: 70%' }], role: 'model' }, finishReason: 'STOP', index: 0 }] } });
  });
  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  await page.getByPlaceholder('As a teacher, respond to the learner ...').fill('They catch regressions early.');
  await page.getByRole('button', { name: 'Respond' }).click();
  await expect(page.getByRole('img', { name: /^Building:/ })).toBeVisible();

  const instructions = JSON.stringify(geminiBody);
  expect(instructions).toContain('Teaching activity: Teach me testing');
  expect(instructions).toContain('Unit tests verify one small behavior in isolation.');
  expect(instructions).toContain('Audience level: University student');
  expect(instructions).not.toMatch(/CONTENT: \\n/);
});

test('interaction teaching shows ai error message', async ({ page }) => {
  const interactionMarkdown = `
# Teaching
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123473", "title":"Teach me", "type":"teaching" }
Help the learner understand testing.
\`\`\`
`;

  await setAiErrorResponse(page, 'service down');
  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();
  const input = page.getByPlaceholder('As a teacher, respond to the learner ...');
  const respondButton = page.getByRole('button', { name: 'Respond' });
  await input.fill('A response that will fail.');
  await expect(respondButton).toBeEnabled();
  await respondButton.click();

  await expect(page.getByText('Sorry, I encountered an error: service down')).toBeVisible();
});

test('interaction survey single-select', async ({ page }) => {
  const interactionMarkdown = `
# Survey
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123470", "title":"Survey", "type":"survey"}
How do you feel about this topic?

- [ ] Great
- [ ] Okay
- [ ] Needs work
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  const submit = page.getByRole('button', { name: 'Submit' });
  const great = page.getByRole('radio', { name: 'Great' });
  const okay = page.getByRole('radio', { name: 'Okay' });

  await expect(submit).toBeDisabled();
  await great.check();
  await expect(submit).toBeEnabled();
  await expect(great).toBeChecked();

  await okay.check();
  await expect(okay).toBeChecked();
  await expect(great).not.toBeChecked();

  await submit.click();
  await expect(page.getByText('Submission recorded', { exact: true })).toBeVisible();
  await expect(page.getByText('Total respondents:')).toBeVisible();
});

test('interaction survey multi-select', async ({ page }) => {
  const interactionMarkdown = `
# Survey
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123471", "title":"Survey Multi", "type":"survey", "multipleSelect":"true"}
Pick all that apply.

- [ ] Great
- [ ] Helpful
- [ ] Confusing
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();

  const submit = page.getByRole('button', { name: 'Submit' });
  const great = page.getByRole('checkbox', { name: 'Great' });
  const helpful = page.getByRole('checkbox', { name: 'Helpful' });

  await expect(submit).toBeEnabled();
  await great.check();
  await helpful.check();
  await expect(great).toBeChecked();
  await expect(helpful).toBeChecked();

  await submit.click();
  await expect(page.getByText('Submission recorded', { exact: true })).toBeVisible();
  await expect(page.getByText('Total respondents:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
});

test('interaction likert results stay scoped to their own interaction when multiple are present', async ({ page }) => {
  const idA = 'a1b2c3d4-e5f6-7890-1234-567890123481';
  const idB = 'a1b2c3d4-e5f6-7890-1234-567890123482';
  const interactionMarkdown = `
# Feedback

\`\`\`masteryls
{"id":"${idA}", "title":"Session A Feedback", "type":"likert"}
Rate session A.

Scale: Disagree | Neutral | Agree

| qid | item |
|-----|------|
| q1 | I found session A useful. |
\`\`\`

\`\`\`masteryls
{"id":"${idB}", "title":"Session B Feedback", "type":"likert"}
Rate session B.

Scale: Disagree | Neutral | Agree

| qid | item |
|-----|------|
| q1 | I found session B useful. |
\`\`\`
`;

  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const widgetA = page.locator(`[data-plugin-masteryls-id="${idA}"]`);
  const widgetB = page.locator(`[data-plugin-masteryls-id="${idB}"]`);

  // Submit different answers to each interaction: A = Disagree, B = Agree.
  await widgetA.getByRole('radio', { name: 'Disagree', exact: true }).check();
  await widgetA.locator(`#submit-${idA}`).click();
  await expect(widgetA.getByText('Submission received')).toBeVisible();

  await widgetB.getByRole('radio', { name: 'Agree', exact: true }).check();
  await widgetB.locator(`#submit-${idB}`).click();
  await expect(widgetB.getByText('Submission received')).toBeVisible();

  const resultsA = widgetA.locator('details');
  const resultsB = widgetB.locator('details');

  // Expand A's results first and confirm it shows only its own question/data.
  await widgetA.getByText('Results', { exact: true }).click();
  await expect(resultsA.getByText('I found session A useful.')).toBeVisible();
  await expect(resultsA.getByText('I found session B useful.')).toHaveCount(0);

  // Expand B's results and refresh it - this is the reported trigger for the bug.
  await widgetB.getByText('Results', { exact: true }).click();
  await expect(resultsB.getByText('I found session B useful.')).toBeVisible();
  await widgetB.getByRole('button', { name: 'Refresh' }).click();
  await expect(resultsB.getByText('I found session B useful.')).toBeVisible();
  await expect(resultsB.getByText('I found session A useful.')).toHaveCount(0);

  // Refreshing B must not have clobbered A's already-displayed results.
  await expect(resultsA.getByText('I found session A useful.')).toBeVisible();
  await expect(resultsA.getByText('I found session B useful.')).toHaveCount(0);

  // Now refresh A explicitly and confirm it still shows its own data.
  await widgetA.getByRole('button', { name: 'Refresh' }).click();
  await expect(resultsA.getByText('I found session A useful.')).toBeVisible();
  await expect(resultsA.getByText('I found session B useful.')).toHaveCount(0);
});

test('interaction likert results stay scoped to their own interaction across different topics', async ({ page }) => {
  const idA = 'a1b2c3d4-e5f6-7890-1234-567890123483';
  const idB = 'a1b2c3d4-e5f6-7890-1234-567890123484';

  const markdownA = `
# Topic A

\`\`\`masteryls
{"id":"${idA}", "title":"Session A Feedback", "type":"likert"}
Rate session A.

Scale: Disagree | Neutral | Agree

| qid | item |
|-----|------|
| q1 | I found session A useful. |
\`\`\`
`;

  const markdownB = `
# Topic B

\`\`\`masteryls
{"id":"${idB}", "title":"Session B Feedback", "type":"likert"}
Rate session B.

Scale: Disagree | Neutral | Agree

| qid | item |
|-----|------|
| q1 | I found session B useful. |
\`\`\`
`;

  await initBasicCourse({ page });
  // Override the default topic1/topic2 markdown with distinct content per topic - the
  // generic `**/*.md` route installed by initBasicCourse returns the same body for every
  // topic, so these more specific routes (registered after) take priority per URL.
  await page.context().route('https://raw.githubusercontent.com/**/something/more/topic1.md', async (route) => {
    await route.fulfill({ body: markdownA, contentType: 'text/plain; charset=utf-8' });
  });
  await page.context().route('https://raw.githubusercontent.com/**/something/more/topic2.md', async (route) => {
    await route.fulfill({ body: markdownB, contentType: 'text/plain; charset=utf-8' });
  });

  await navigateToCourse(page);
  await page.getByText('topic 1', { exact: true }).click();

  const widgetA = page.locator(`[data-plugin-masteryls-id="${idA}"]`);
  await widgetA.getByRole('radio', { name: 'Disagree', exact: true }).check();
  await widgetA.locator(`#submit-${idA}`).click();
  await expect(widgetA.getByText('Submission received')).toBeVisible();
  await widgetA.getByText('Results', { exact: true }).click();
  const resultsA = widgetA.locator('details');
  await expect(resultsA.getByText('I found session A useful.')).toBeVisible();

  await page.getByRole('button', { name: 'Module 2' }).click();
  await page.getByText('topic 2', { exact: true }).click();

  const widgetB = page.locator(`[data-plugin-masteryls-id="${idB}"]`);
  await widgetB.getByRole('radio', { name: 'Agree', exact: true }).check();
  await widgetB.locator(`#submit-${idB}`).click();
  await expect(widgetB.getByText('Submission received')).toBeVisible();
  await widgetB.getByText('Results', { exact: true }).click();
  const resultsB = widgetB.locator('details');
  await expect(resultsB.getByText('I found session B useful.')).toBeVisible();
  await expect(resultsB.getByText('I found session A useful.')).toHaveCount(0);
  await widgetB.getByRole('button', { name: 'Refresh' }).click();
  await expect(resultsB.getByText('I found session B useful.')).toBeVisible();
  await expect(resultsB.getByText('I found session A useful.')).toHaveCount(0);

  // Navigating back to topic 1 must show its own results, not the just-refreshed topic 2 data.
  await page.getByText('topic 1', { exact: true }).click();
  const widgetA2 = page.locator(`[data-plugin-masteryls-id="${idA}"]`);
  await expect(widgetA2.getByText('Results', { exact: true })).toBeVisible();
  await widgetA2.getByText('Results', { exact: true }).click();
  const resultsA2 = widgetA2.locator('details');
  await expect(resultsA2.getByText('I found session A useful.')).toBeVisible();
  await expect(resultsA2.getByText('I found session B useful.')).toHaveCount(0);
});

async function verifyAiEssayResponse(page, generatedResponse, expectedResponse) {
  const interactionMarkdown = `
# Quiz
\`\`\`masteryls
{"id":"a1b2c3d4-e5f6-7890-1234-567890123452", "title":"Essay", "type":"essay" }
Simple **essay** question
\`\`\`
`;

  await setAiResponse(page, generatedResponse);
  await initBasicCourse({ page, topicMarkdown: interactionMarkdown });
  await navigateToCourse(page);

  await page.getByText('topic 1').click();
  await page.getByRole('textbox').click();
  await page.getByRole('textbox').fill('example text');

  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(page.locator('pre')).toContainText(expectedResponse);
}

async function setAiResponse(page, response) {
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'OPTIONS':
        await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
        return;
      case 'POST':
        await route.fulfill({
          json: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: response,
                    },
                  ],
                  role: 'model',
                },
                finishReason: 'STOP',
                index: 0,
              },
            ],
          },
        });
        return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });
}

async function setAiErrorResponse(page, message) {
  await page.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'OPTIONS':
        await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
        return;
      case 'POST':
        await route.fulfill({ json: { error: { message } } });
        return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });
}
