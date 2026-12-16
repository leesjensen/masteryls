import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse } from './testInit';

function scheduleCourseOverride() {
  return {
    schedule: {
      id: 'a7db85a9-da40-4623-bce2-b99162b416f9',
      files: [
        { id: 'default', title: 'Winter', path: 'instruction/schedule/schedule.md', default: true, state: 'published' },
        { id: 'joe', title: "Joe's schedule", path: 'instruction/schedule/joe-s-schedule.md', default: false, state: 'published' },
      ],
    },
    modules: [
      {
        title: 'Module 1',
        topics: [{ id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' }],
      },
    ],
  };
}

function installScheduleRoutes(page: any) {
  const context = page.context();

  const markdownByRepoPath = new Map<string, string>([
    ['instruction/schedule/schedule.md', `# Winter 2026 Schedule\n\n| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   | Thu Jan 8 | Intro | | [Introduction](../instruction/introduction.md) | |\n\n## Special days\n\n- Jan 7: First day of class\n`],
    ['instruction/schedule/joe-s-schedule.md', `# Joe's schedule\n\n| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   | Fri Jan 9 | Intro | | [Joe Intro](../instruction/introduction.md) | |\n\n## Special days\n\n- Jan 9: Joe starts\n`],
  ]);

  const schedulePuts: Array<{ path: string; markdown: string }> = [];
  const scheduleDeletes: string[] = [];
  const courseJsonPuts: any[] = [];

  context.route('https://api.github.com/**/contents/course.json', async (route: any) => {
    const method = route.request().method();
    if (method === 'PUT') {
      const body = route.request().postDataJSON();
      const decoded = Buffer.from(body.content, 'base64').toString('utf8');
      courseJsonPuts.push(JSON.parse(decoded));
      await route.fulfill({ status: 201, json: { commit: { sha: 'schedule-coursejson-commit-sha' } } });
      return;
    }

    await route.continue();
  });

  context.route(/https:\/\/raw\.githubusercontent\.com\/.*\/(instruction\/schedule|schedule)\/.*\.md$/, async (route: any) => {
    const url = route.request().url();
    const match = url.match(/\/(?:main|[A-Za-z0-9._-]+)\/((?:instruction\/schedule|schedule)\/[^?]+)/);
    const repoPath = match?.[1];
    if (repoPath && markdownByRepoPath.has(repoPath)) {
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        body: markdownByRepoPath.get(repoPath) || '',
      });
      return;
    }

    await route.continue();
  });

  context.route(/https:\/\/api\.github\.com\/repos\/ghAccount\/ghRepo\/contents\/(instruction\/schedule|schedule)\/.*\.md$/, async (route: any) => {
    const method = route.request().method();
    const url = route.request().url();
    const match = url.match(/\/contents\/((?:instruction\/schedule|schedule)\/[^?]+)/);
    const repoPath = match?.[1];

    if (!repoPath) {
      await route.continue();
      return;
    }

    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        json: {
          path: repoPath,
          sha: 'fake-sha',
          download_url: `https://raw.githubusercontent.com/ghAccount/ghRepo/main/${repoPath}`,
          type: 'file',
        },
      });
      return;
    }

    if (method === 'PUT') {
      const body = route.request().postDataJSON();
      const markdown = Buffer.from(body.content, 'base64').toString('utf8');
      markdownByRepoPath.set(repoPath, markdown);
      schedulePuts.push({ path: repoPath, markdown });
      await route.fulfill({ status: 201, json: { commit: { sha: 'schedule-commit-sha' } } });
      return;
    }

    if (method === 'DELETE') {
      markdownByRepoPath.delete(repoPath);
      scheduleDeletes.push(repoPath);
      await route.fulfill({ status: 200, json: { commit: { sha: 'schedule-delete-sha' } } });
      return;
    }

    await route.continue();
  });

  return { markdownByRepoPath, schedulePuts, scheduleDeletes, courseJsonPuts };
}

test('schedule read view lets learner switch files', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Schedule').click();

  await expect(page.getByRole('heading', { name: 'Winter 2026 Schedule' })).toBeVisible();
  await expect(page.locator('header h1')).toContainText('Rocket Science');
  await expect(page.locator('header h1')).toContainText('Winter');

  await page.locator('select').first().selectOption('joe');
  await expect(page.locator('.markdown-body').getByRole('heading', { name: "Joe's schedule" })).toBeVisible();
  await expect(page.locator('header h1')).toContainText("Joe's schedule");
});

test('schedule read view marks rows whose dates have passed', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  const { markdownByRepoPath } = installScheduleRoutes(page);

  markdownByRepoPath.set(
    'instruction/schedule/schedule.md',
    `# Date Status Schedule

| Week | Date | Module | Due | Topics Covered | Slides |
| :--: | ---- | ------ | --- | -------------- | ------ |
|  1   | Mon Jan 3 2000 | Past module | | [Old topic](../instruction/introduction.md) | |
|  2   | Mon Jan 3 2999 | Future module | | [Future topic](../instruction/introduction.md) | |
`,
  );

  await navigateToCourse(page);
  await page.getByText('Schedule').click();

  const pastRow = page.locator('.markdown-body table tbody tr').filter({ hasText: 'Past module' });
  const futureRow = page.locator('.markdown-body table tbody tr').filter({ hasText: 'Future module' });

  await expect(pastRow).toHaveAttribute('data-schedule-date-status', 'past');
  await expect(pastRow).toHaveClass(/schedule-row-past/);
  // The only future row is also the nearest upcoming one, so it's promoted to "next".
  await expect(futureRow).toHaveAttribute('data-schedule-date-status', 'next');
  await expect(futureRow).toHaveClass(/schedule-row-next/);
});

test('a stale in-flight schedule fetch cannot silently overwrite a newer explicit selection', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  installScheduleRoutes(page);

  let releaseWinterFetch: () => void = () => {};
  const winterFetchGate = new Promise<void>((resolve) => {
    releaseWinterFetch = resolve;
  });

  // Hold the default ("Winter") schedule's markdown response open. This simulates a slow
  // network response for whichever request - the page's own initial fetch, or the sidebar's
  // background due-date sync (contents.jsx), both of which read "the selected schedule" on
  // mount - is still in flight when the learner picks a different schedule from the
  // dropdown. Registered after installScheduleRoutes so it takes priority (Playwright runs
  // routes in reverse registration order).
  await page.context().route('https://raw.githubusercontent.com/**/instruction/schedule/schedule.md', async (route) => {
    await winterFetchGate;
    await route.fulfill({
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      body: '# Winter 2026 Schedule\n\n| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   | Thu Jan 8 | Intro | | [Introduction](../instruction/introduction.md) | |\n\n## Special days\n\n- Jan 7: First day of class\n',
    });
  });

  await navigateToCourse(page);
  await page.getByText('Schedule').click();

  // The dropdown's file list is computed synchronously, so it's already usable even while
  // the default schedule's content fetch is stuck.
  const fileSelect = page.locator('select').first();
  await expect(fileSelect).toBeVisible();
  await fileSelect.selectOption('joe');
  await expect(page.locator('.markdown-body').getByRole('heading', { name: "Joe's schedule" })).toBeVisible();

  // Now let the stale Winter fetch(es) resolve, well after the explicit "joe" selection.
  releaseWinterFetch();
  await page.waitForTimeout(300);

  // The learner's explicit selection must survive - both visibly right now (the rendered
  // schedule content, not just the dropdown/breadcrumb), and persisted so a refresh still
  // shows it. This is what previously regressed: the late-resolving stale request would
  // silently rewrite the displayed content (and/or the persisted selection) back to the
  // default, even while the dropdown kept showing the correct selection.
  await expect(page.locator('.markdown-body').getByRole('heading', { name: "Joe's schedule" })).toBeVisible();
  await page.reload();
  await expect(page.locator('.markdown-body').getByRole('heading', { name: "Joe's schedule" })).toBeVisible();
  await expect(page.locator('select').first()).toHaveValue('joe');
});

test('schedule table keeps its header row locked while scrolling', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Schedule').click();

  // The schedule table wrapper opts out of overflow clipping so the sticky
  // header can pin against the reading-pane scroll container.
  const wrapper = page.locator('.markdown-table-scroll--sticky-head');
  await expect(wrapper).toBeVisible();

  const headerCell = wrapper.locator('thead th').first();
  await expect(headerCell).toHaveCSS('position', 'sticky');

  // Schedules drop the centered 880px reading-column cap so the table fills the
  // full width and wide screens avoid horizontal scrolling.
  const body = page.locator('[data-editor-preview-scroll-container] .markdown-body');
  await expect(body).toHaveCSS('max-width', 'none');
});

test('schedule form editor commits content edits', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  const { schedulePuts } = installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Schedule').click();
  await page.locator('.absolute.left-0\\.5').click();

  await expect(page.getByRole('heading', { name: 'Editor' })).toBeVisible();

  // Edit the actual schedule content (a module name). The editor no longer edits the title -
  // that lives in the Terms & Sections view - so the H1 round-trips unchanged on commit.
  const moduleInput = page.getByPlaceholder('Module').first();
  await moduleInput.fill('Edited Module');

  await page.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Discard' })).toBeDisabled();

  await expect.poll(() => schedulePuts.length).toBeGreaterThan(0);
  const latest = schedulePuts[schedulePuts.length - 1];
  expect(latest.path).toContain('instruction/schedule/');
  expect(latest.markdown).toContain('Edited Module');
  // The schedule name lives in the DB now, so no `# ` title heading is written to the markdown.
  expect(latest.markdown).not.toMatch(/^#\s+/m);
});

test('adding a schedule creates schedule template markdown and course schedule metadata', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: { schedule: undefined } });
  const { schedulePuts, courseJsonPuts } = installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.locator('.absolute.left-0\\.5').click();

  await page.getByText('+ Create schedule').click();

  await expect.poll(() => schedulePuts.some((entry) => entry.path.endsWith('schedule/schedule.md'))).toBeTruthy();

  const createdScheduleMd = [...schedulePuts].reverse().find((entry) => entry.path.endsWith('schedule/schedule.md'));
  expect(createdScheduleMd?.markdown || '').not.toMatch(/^#\s+/m);
  expect(createdScheduleMd?.markdown || '').toContain('| Week | Date | Module | Due | Topics Covered | Slides |');

  await expect.poll(() => courseJsonPuts.length).toBeGreaterThan(0);
  const latestCourseJson = courseJsonPuts[courseJsonPuts.length - 1];

  expect(latestCourseJson.schedule).toBeTruthy();
  expect(Array.isArray(latestCourseJson.schedule.files)).toBeTruthy();
  expect(latestCourseJson.schedule.files).toHaveLength(1);
  expect(latestCourseJson.schedule.files[0].title).toBe('Schedule');
  expect(latestCourseJson.schedule.files[0].path).toBe('schedule/schedule.md');
  expect(latestCourseJson.schedule.files[0].default).toBe(true);
  expect(latestCourseJson.schedule.files[0].id).toMatch(/^[0-9a-f-]{36}$/i);
});

test('schedule editor confirms before switching files with unsaved changes', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Schedule').click();
  await page.locator('.absolute.left-0\\.5').click();

  const fileSelect = page.locator('select:has(option[value="joe"])').first();
  await expect(fileSelect).toHaveValue('default');

  // Make a schedule-content edit (the editor no longer edits title/dates - those live in the
  // Terms & Sections view - so dirty state comes from the actual schedule, e.g. a module name).
  const moduleInput = page.getByPlaceholder('Module').first();
  await expect(moduleInput).toHaveValue('Intro');
  await moduleInput.fill('Unsaved Module Change');

  await fileSelect.selectOption('joe');
  await page.locator('dialog:has-text("Discard unsaved schedule changes")').getByRole('button', { name: 'Cancel' }).click();

  await expect(fileSelect).toHaveValue('default');
  await expect(moduleInput).toHaveValue('Unsaved Module Change');

  await fileSelect.selectOption('joe');
  await page.locator('dialog:has-text("Discard unsaved schedule changes")').getByRole('button', { name: 'Discard', exact: true }).click();

  await expect(fileSelect).toHaveValue('joe');
  await expect(moduleInput).toHaveValue('Intro');
});


test('schedule editor starts an empty date picker on the previous date', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Schedule').click();
  await page.locator('.absolute.left-0\\.5').click();
  await expect(page.getByPlaceholder('Module').first()).toHaveValue('Intro');

  // A new session's empty picker fills with the previous session's date when activated.
  const sessionDates = page.locator('input[type="date"].text-xs');
  const firstSessionDate = await sessionDates.first().inputValue();
  expect(firstSessionDate).toMatch(/^\d{4}-01-08$/);
  await page.getByRole('button', { name: '+ Add session' }).click();
  await expect(sessionDates).toHaveCount(2);
  await expect(sessionDates.nth(1)).toHaveValue('');
  await sessionDates.nth(1).click();
  await expect(sessionDates.nth(1)).toHaveValue(firstSessionDate);

  // A picker that already has a date is left alone.
  await sessionDates.first().click();
  await expect(sessionDates.first()).toHaveValue(firstSessionDate);
});

test('schedule editor keeps a year being typed instead of rewriting it mid-entry', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  installScheduleRoutes(page);

  await navigateToCourse(page);
  await page.getByText('Schedule').click();
  await page.locator('.absolute.left-0\\.5').click();
  await expect(page.getByPlaceholder('Module').first()).toHaveValue('Intro');

  const firstDate = page.locator('input[type="date"].text-xs').first();
  // Typing "2027" into the year segment makes Chrome report each keystroke as a full date with a
  // partial year. Those used to be saved and re-rendered as 2002/2020/…, so the result was 2007.
  const typeAsChrome = (value: string) =>
    firstDate.evaluate((el: HTMLInputElement, v: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);

  await firstDate.focus();
  for (const partial of ['0002-01-08', '0020-01-08', '0202-01-08']) {
    await typeAsChrome(partial);
    await expect(firstDate).toHaveValue(partial);
  }
  await typeAsChrome('2027-01-08');
  await expect(firstDate).toHaveValue('2027-01-08');
  await page.getByPlaceholder('Module').first().click();
  await expect(firstDate).toHaveValue('2027-01-08');
});

test('clicking a schedule session highlights it and its TOC topics in green, and toggles off', async ({ page }) => {
  const introId = '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f';
  const secondId = '4d5e6f7a-8b9c-0d1e-2f3a-4b5c6d7e8f90';
  const override = scheduleCourseOverride();
  override.modules = [
    { title: 'Module 1', topics: [{ id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' }, { id: introId, title: 'Introduction', path: 'instruction/introduction.md' } as any] },
    { title: 'Module 2', topics: [{ id: secondId, title: 'Second topic', path: 'instruction/second.md' } as any] },
  ];
  await initBasicCourse({ page, courseJsonOverride: override });
  const { markdownByRepoPath } = installScheduleRoutes(page);
  markdownByRepoPath.set(
    'instruction/schedule/schedule.md',
    `# Winter 2026 Schedule\n\n| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   | Thu Jan 8 | Intro | | [Introduction](../introduction.md) | |\n|  2   | Thu Jan 15 | Next | | [Second topic](../second.md) | |\n`,
  );

  await navigateToCourse(page);
  await page.getByText('Schedule').click();
  await expect(page.getByRole('heading', { name: 'Winter 2026 Schedule' })).toBeVisible();

  const rows = page.locator('.markdown-body tbody tr');
  const tocItem = (title: string) => page.locator('li', { has: page.getByRole('link', { name: title, exact: true }) }).last(); // innermost li (the topic, not its module)

  // Select session 1 by clicking a non-link cell.
  await rows.nth(0).getByRole('cell', { name: 'Intro', exact: true }).click();
  await expect(rows.nth(0)).toHaveAttribute('data-schedule-selected', 'true');
  await expect(tocItem('Introduction')).toHaveAttribute('title', 'In the selected schedule session');

  // A different session moves the highlight, expanding the collapsed module that holds its topic.
  await rows.nth(1).getByRole('cell', { name: 'Next', exact: true }).click();
  await expect(rows.nth(0)).not.toHaveAttribute('data-schedule-selected', 'true');
  await expect(rows.nth(1)).toHaveAttribute('data-schedule-selected', 'true');
  await expect(tocItem('Second topic')).toHaveAttribute('title', 'In the selected schedule session');
  await expect(tocItem('Introduction')).not.toHaveAttribute('title', 'In the selected schedule session');

  // Clicking it again clears it (keyboard works too).
  await rows.nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(rows.nth(1)).not.toHaveAttribute('data-schedule-selected', 'true');
  await expect(tocItem('Second topic')).not.toHaveAttribute('title', 'In the selected schedule session');
});

const DRAG_SCHEDULE_MARKDOWN = `| Week | Date | Module | Due | Topics Covered | Slides |
| :--: | ---- | ------ | --- | -------------- | ------ |
| 1 | Mon Jan 5 | Alpha | | Alpha topic<br>Moved topic | |
|  | Wed Jan 7 | Beta | | Beta topic | |
| 2 | Mon Jan 12 | Gamma | | Gamma topic | |
|  | Wed Jan 14 | Delta | | | |
`;

async function openDragScheduleEditor(page: any) {
  // Room for every session at once, so the pane never auto-scrolls under the pointer mid-drag.
  await page.setViewportSize({ width: 1800, height: 1400 });
  await initBasicCourse({ page, courseJsonOverride: scheduleCourseOverride() });
  const routes = installScheduleRoutes(page);
  routes.markdownByRepoPath.set('instruction/schedule/schedule.md', DRAG_SCHEDULE_MARKDOWN);
  await navigateToCourse(page);
  await page.getByText('Schedule').click();
  await page.locator('.absolute.left-0\\.5').click();
  await expect(page.getByPlaceholder('Module').first()).toHaveValue('Alpha');
  return routes;
}

async function dragTo(page: any, handle: any, point: { x: number; y: number }, indicator = page.getByTestId('schedule-drop-indicator')) {
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2 + 2, { steps: 2 });
  await page.mouse.move(point.x, point.y, { steps: 12 });
  await expect(indicator).toBeVisible();
  await page.mouse.up();
  // dnd-kit swallows a click that lands within ~50ms of a drop; let it settle like a person would.
  await page.waitForTimeout(150);
}

function scheduleRows(markdown: string) {
  return markdown
    .split('\n')
    .filter((line) => /^\|\s*\d*\s*\|\s*(Mon|Wed)/.test(line))
    .map((line) => line.split('|').map((cell) => cell.trim()));
}

test('schedule editor drops a session before the first session of a later week', async ({ page }) => {
  const { schedulePuts } = await openDragScheduleEditor(page);
  const sessions = page.getByTestId('schedule-session');
  await expect(sessions).toHaveCount(4);

  // Drag Alpha (week 1) onto the top half of Gamma, the first session of week 2.
  const gammaBox = await sessions.nth(2).boundingBox();
  await dragTo(page, sessions.nth(0).getByRole('button', { name: 'Drag to reorder session' }), { x: gammaBox!.x + gammaBox!.width / 2, y: gammaBox!.y + 6 });

  await expect(page.getByPlaceholder('Module')).toHaveCount(4);
  const modules = await page.getByPlaceholder('Module').evaluateAll((inputs: HTMLInputElement[]) => inputs.map((input) => input.value));
  expect(modules).toEqual(['Beta', 'Alpha', 'Gamma', 'Delta']);

  await page.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect.poll(() => schedulePuts.length).toBeGreaterThan(0);
  const rows = scheduleRows(schedulePuts[schedulePuts.length - 1].markdown);
  // Beta is week 1 alone; Alpha now starts week 2 ahead of Gamma.
  expect(rows.map((cells) => [cells[1], cells[3].replace(/`/g, "")])).toEqual([
    ['1', 'Beta'],
    ['2', 'Alpha'],
    ['', 'Gamma'],
    ['', 'Delta'],
  ]);
});

test('schedule editor drags a topic from one session to another', async ({ page }) => {
  const { schedulePuts } = await openDragScheduleEditor(page);
  const sessions = page.getByTestId('schedule-session');
  const movedChip = sessions.nth(0).getByTestId('schedule-item').filter({ hasText: 'Moved topic' });
  await expect(movedChip).toBeVisible();

  // Drop it on the left half of Gamma's topic chip in week 2, so it lands before it.
  const gammaChip = sessions.nth(2).getByTestId('schedule-item').filter({ hasText: 'Gamma topic' });
  const gammaBox = await gammaChip.boundingBox();
  await dragTo(page, movedChip.getByRole('button', { name: 'Drag to reorder' }), { x: gammaBox!.x + 4, y: gammaBox!.y + gammaBox!.height / 2 });

  await expect(sessions.nth(0).getByTestId('schedule-item')).toHaveText(['Alpha topic']);
  await expect(sessions.nth(2).getByTestId('schedule-item')).toHaveText(['Moved topic', 'Gamma topic']);

  // Dropping on an empty column box appends the item there.
  const deltaTopics = sessions.nth(3).getByTestId('schedule-field-topicsCovered');
  const deltaBox = await deltaTopics.boundingBox();
  await dragTo(page, sessions.nth(1).getByTestId('schedule-item').filter({ hasText: 'Beta topic' }).getByRole('button', { name: 'Drag to reorder' }), { x: deltaBox!.x + deltaBox!.width - 10, y: deltaBox!.y + 8 }, page.locator('[data-drop-target="append"]'));
  await expect(sessions.nth(3).getByTestId('schedule-item')).toHaveText(['Beta topic']);

  // Items stay in their column: hovering another column offers no drop and leaves it in place.
  const betaHandle = sessions.nth(3).getByTestId('schedule-item').filter({ hasText: 'Beta topic' }).getByRole('button', { name: 'Drag to reorder' });
  const handleBox = await betaHandle.boundingBox();
  const slidesBox = await sessions.nth(0).getByTestId('schedule-field-slides').boundingBox();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + 10, handleBox!.y + 10, { steps: 2 });
  await page.mouse.move(slidesBox!.x + slidesBox!.width / 2, slidesBox!.y + slidesBox!.height / 2, { steps: 12 });
  await expect(page.locator('[data-drop-target="append"]')).toHaveCount(0);
  await expect(page.getByTestId('schedule-drop-indicator')).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(150);
  await expect(sessions.nth(0).getByTestId('schedule-field-slides').getByTestId('schedule-item')).toHaveCount(0);
  await expect(sessions.nth(3).getByTestId('schedule-item')).toHaveText(['Beta topic']);

  await page.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect.poll(() => schedulePuts.length).toBeGreaterThan(0);
  const rows = scheduleRows(schedulePuts[schedulePuts.length - 1].markdown);
  expect(rows.map((cells) => [cells[3].replace(/`/g, ""), cells[5]])).toEqual([
    ['Alpha', 'Alpha topic'],
    ['Beta', ''],
    ["Gamma", "Moved topic</br>Gamma topic"],
    ['Delta', 'Beta topic'],
  ]);
});
