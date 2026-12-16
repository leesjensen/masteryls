import { test, expect } from './fixtures';
import { initBasicCourse, navigateToDashboard } from './testInit';

async function openCourseLinking(page: any) {
  await page.getByRole('button', { name: 'User Menu' }).click();
  await page.getByRole('button', { name: 'Link course', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Link a Course' })).toBeVisible();
}

// Course schedules are DB rows (Terms & Sections); their markdown lives in GitHub at contentPath.
async function mockScheduleRows(page: any, rows: Array<{ id: string; title: string; file: string }>) {
  await page.route(/.*supabase.co\/rest\/v1\/schedule(\?.+)?/, async (route: any) => {
    await route.fulfill({
      json: rows.map((row, index) => ({
        id: row.id,
        catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
        title: row.title,
        contentPath: `https://raw.githubusercontent.com/ghAccount/ghRepo/main/schedule/${row.file}`,
        createdAt: `2026-0${index + 1}-01T00:00:00Z`,
      })),
    });
  });
}

async function mockLinkRequests(page: any) {
  let nextModuleId = 1000;
  let nextPageId = 5000;
  let nextQuizId = 7000;
  let nextAssignmentId = 9000;
  const requestLog = {
    create: { pages: 0, quizzes: 0, assignments: 0 },
    update: { pages: 0, quizzes: 0, assignments: 0 },
    moduleItems: { Page: 0, Quiz: 0, Assignment: 0 },
    dueAt: {
      createQuiz: [] as string[],
      createAssignment: [] as string[],
      updateQuiz: [] as string[],
      updateAssignment: [] as string[],
    },
    assignmentPayloads: [] as any[],
    pagePayloads: [] as any[],
  };

  // verifyGitHubAccount() checks this endpoint before linking.
  await page.route('https://api.github.com/user', async (route: any) => {
    await route.fulfill({ status: 200, json: { login: 'mock-user' } });
  });

  // Canvas API is invoked via Supabase Edge Function.
  await page.route(/.*supabase.co\/functions\/v1\/canvas(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }

    if (route.request().method() !== 'POST') {
      throw new Error(`Unmocked canvas endpoint requested: ${route.request().url()} ${route.request().method()}`);
    }

    const body = await route.request().postDataJSON();
    const endpoint = body?.endpoint as string;
    const method = body?.method as string;
    const courseId = body?.courseId as string;
    const endpointCourseId = endpoint?.match(/^\/courses\/(\d+)(?:\/|\?|$)/)?.[1];
    if (!courseId || !endpointCourseId || String(courseId) !== String(endpointCourseId)) {
      throw new Error(`Canvas payload missing/mismatched courseId for endpoint '${endpoint}': ${JSON.stringify(body)}`);
    }

    if (method === 'POST' && endpoint?.match(/^\/courses\/\d+\/modules$/)) {
      nextModuleId += 1;
      await route.fulfill({ status: 200, json: { id: nextModuleId } });
      return;
    }

    if (method === 'POST' && endpoint?.match(/^\/courses\/\d+\/pages$/)) {
      nextPageId += 1;
      requestLog.create.pages += 1;
      await route.fulfill({ status: 200, json: { page_id: nextPageId, url: `page-${nextPageId}`, title: `Page ${nextPageId}` } });
      return;
    }

    if (method === 'POST' && endpoint?.match(/^\/courses\/\d+\/quizzes$/)) {
      nextQuizId += 1;
      requestLog.create.quizzes += 1;
      if (body?.body?.quiz?.due_at) {
        requestLog.dueAt.createQuiz.push(body.body.quiz.due_at);
      }
      await route.fulfill({ status: 200, json: { id: nextQuizId, title: `Quiz ${nextQuizId}` } });
      return;
    }

    if (method === 'POST' && endpoint?.match(/^\/courses\/\d+\/assignments$/)) {
      nextAssignmentId += 1;
      requestLog.create.assignments += 1;
      requestLog.assignmentPayloads.push(body?.body?.assignment);
      if (body?.body?.assignment?.due_at) {
        requestLog.dueAt.createAssignment.push(body.body.assignment.due_at);
      }
      await route.fulfill({ status: 200, json: { id: nextAssignmentId, name: `Assignment ${nextAssignmentId}` } });
      return;
    }

    if (method === 'POST' && endpoint?.match(/^\/courses\/\d+\/modules\/\d+\/items$/)) {
      const moduleItemType = body?.body?.module_item?.type;
      if (moduleItemType && Object.prototype.hasOwnProperty.call(requestLog.moduleItems, moduleItemType)) {
        requestLog.moduleItems[moduleItemType as keyof typeof requestLog.moduleItems] += 1;
      }
      await route.fulfill({ status: 200, json: { id: 1 } });
      return;
    }

    if (method === 'PUT' && endpoint?.match(/^\/courses\/\d+\/modules\/\d+$/)) {
      await route.fulfill({ status: 200, json: { id: 1, published: true } });
      return;
    }

    if (method === 'PUT' && endpoint?.match(/^\/courses\/\d+\/pages\/\d+$/)) {
      requestLog.update.pages += 1;
      requestLog.pagePayloads.push(body?.body?.wiki_page);
      await route.fulfill({ status: 200, json: { id: 1, published: true } });
      return;
    }

    if (method === 'PUT' && endpoint?.match(/^\/courses\/\d+\/quizzes\/\d+$/)) {
      requestLog.update.quizzes += 1;
      if (body?.body?.quiz?.due_at) {
        requestLog.dueAt.updateQuiz.push(body.body.quiz.due_at);
      }
      await route.fulfill({ status: 200, json: { id: 1, published: true } });
      return;
    }

    if (method === 'PUT' && endpoint?.match(/^\/courses\/\d+\/assignments\/\d+$/)) {
      requestLog.update.assignments += 1;
      requestLog.assignmentPayloads.push(body?.body?.assignment);
      if (body?.body?.assignment?.due_at) {
        requestLog.dueAt.updateAssignment.push(body.body.assignment.due_at);
      }
      await route.fulfill({ status: 200, json: { id: 1, published: true } });
      return;
    }

    throw new Error(`Unhandled canvas invoke payload: ${JSON.stringify(body)}`);
  });

  return requestLog;
}

test('course link form renders and validates required fields', async ({ page }) => {
  await initBasicCourse({ page });
  await mockScheduleRows(page, [{ id: 'row-schedule', title: 'Schedule', file: 'schedule.md' }]);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  const linkButton = page.getByRole('button', { name: 'Link course', exact: true });
  const unlinkButton = page.getByRole('button', { name: 'Unlink course' });
  const repairButton = page.getByRole('button', { name: 'Repair' });
  const viewCanvasButton = page.getByRole('button', { name: 'View Canvas' });
  const viewCourseButton = page.getByRole('button', { name: 'View Course' });

  await expect(linkButton).toBeDisabled();
  await expect(unlinkButton).toBeDisabled();
  await expect(repairButton).toBeDisabled();
  await expect(viewCanvasButton).toBeDisabled();
  await expect(viewCourseButton).toBeDisabled();

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await expect(page.getByLabel('Schedule for due dates', { exact: true })).toBeVisible();

  await expect(page.getByLabel('Course', { exact: true })).toHaveValue('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await expect(page.getByLabel('Canvas course ID', { exact: true })).toHaveValue('12345');
  await expect(page.locator('text=Topics to link with Canvas')).toBeVisible();
  await expect(page.locator('text=1 of 5 selected.')).toBeVisible();
});

test('course link performs successful link flow', async ({ page }) => {
  await initBasicCourse({ page });
  await mockLinkRequests(page);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await expect(page.getByText('Topics to link with Canvas')).toBeVisible();
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await expect(page.getByRole('button', { name: 'Link course', exact: true })).toBeEnabled();

  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');
});

test('course link offers every database schedule and preselects the saved one', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: { externalRefs: { canvasCourseId: '12345', canvasScheduleFileId: 'row-fall-2026' } } });
  await mockScheduleRows(page, [
    { id: 'row-winter-2026', title: 'Winter 2026', file: 'winter-2026.md' },
    { id: 'row-fall-2026', title: 'Fall 2026', file: 'fall-2026.md' },
    { id: 'row-winter-2027', title: 'Winter 2027', file: 'winter-2027.md' },
  ]);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  const scheduleSelect = page.getByLabel('Schedule for due dates', { exact: true });
  await expect(scheduleSelect).toHaveValue('row-fall-2026');
  await expect(scheduleSelect.locator('option')).toHaveText(['Winter 2026', 'Fall 2026', 'Winter 2027']);
  await scheduleSelect.selectOption('row-winter-2027');
  await expect(scheduleSelect).toHaveValue('row-winter-2027');
});

test('course link maps topic types to page, quiz, and assignment endpoints', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'Type Coverage',
          topics: [
            { id: 'a1', title: 'Instruction Topic', type: 'instruction', path: 'instruction/instruction-topic/instruction-topic.md' },
            { id: 'a2', title: 'Exam Topic', type: 'exam', path: 'instruction/exam-topic/exam-topic.md' },
            { id: 'a3', title: 'Project Topic', type: 'project', path: 'instruction/project-topic/project-topic.md' },
            { id: 'a4', title: 'Embedded Topic', type: 'embedded', path: 'https://www.youtube.com/embed/HXNx_Gp0jyM' },
          ],
        },
      ],
    },
  });
  const requestLog = await mockLinkRequests(page);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');
  await expect.poll(() => requestLog.create.pages).toBe(2);
  await expect.poll(() => requestLog.create.quizzes).toBe(1);
  await expect.poll(() => requestLog.create.assignments).toBe(1);
  await expect.poll(() => requestLog.update.pages).toBe(2);
  await expect.poll(() => requestLog.update.quizzes).toBe(1);
  await expect.poll(() => requestLog.update.assignments).toBe(1);
  await expect.poll(() => requestLog.moduleItems.Page).toBe(2);
  await expect.poll(() => requestLog.moduleItems.Quiz).toBe(1);
  await expect.poll(() => requestLog.moduleItems.Assignment).toBe(1);
});

test('course link projects-and-exams preset default links only quizzes and assignments', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'Type Coverage',
          topics: [
            { id: 'a1', title: 'Instruction Topic', type: 'instruction', path: 'instruction/instruction-topic/instruction-topic.md' },
            { id: 'a2', title: 'Exam Topic', type: 'exam', path: 'instruction/exam-topic/exam-topic.md' },
            { id: 'a3', title: 'Project Topic', type: 'project', path: 'instruction/project-topic/project-topic.md' },
            { id: 'a4', title: 'Embedded Topic', type: 'embedded', path: 'https://www.youtube.com/embed/HXNx_Gp0jyM' },
          ],
        },
      ],
    },
  });
  const requestLog = await mockLinkRequests(page);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await expect(page.locator('text=2 of 4 selected.')).toBeVisible();
  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');
  await expect.poll(() => requestLog.create.pages).toBe(0);
  await expect.poll(() => requestLog.create.quizzes).toBe(1);
  await expect.poll(() => requestLog.create.assignments).toBe(1);
  await expect.poll(() => requestLog.update.pages).toBe(0);
  await expect.poll(() => requestLog.update.quizzes).toBe(1);
  await expect.poll(() => requestLog.update.assignments).toBe(1);
  await expect.poll(() => requestLog.moduleItems.Page).toBe(0);
  await expect.poll(() => requestLog.moduleItems.Quiz).toBe(1);
  await expect.poll(() => requestLog.moduleItems.Assignment).toBe(1);
});

test('course link topic presets select all and select none', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'Preset Coverage',
          topics: [
            { id: 'a1', title: 'Instruction Topic', type: 'instruction', path: 'instruction/instruction-topic/instruction-topic.md' },
            { id: 'a2', title: 'Exam Topic', type: 'exam', path: 'instruction/exam-topic/exam-topic.md' },
            { id: 'a3', title: 'Project Topic', type: 'project', path: 'instruction/project-topic/project-topic.md' },
            { id: 'a4', title: 'Embedded Topic', type: 'embedded', path: 'https://www.youtube.com/embed/HXNx_Gp0jyM' },
          ],
        },
      ],
    },
  });

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await page.waitForTimeout(300);
  await expect(page.locator('text=2 of 4 selected.')).toBeVisible();

  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await expect(page.locator('text=4 of 4 selected.')).toBeVisible();

  await page.getByRole('button', { name: 'Select none', exact: true }).click();
  await expect(page.locator('text=0 of 4 selected.')).toBeVisible();

  await page.getByRole('button', { name: 'Select gradable topics', exact: true }).click();
  await expect(page.locator('text=2 of 4 selected.')).toBeVisible();
});

test('course link applies schedule due dates to exam quizzes and project assignments', async ({ page }) => {
  await initBasicCourse({
    page,
    topicMarkdown: `# Spring 2027 Schedule

| Week | Date | Module | Due | Topics Covered | Slides |
| :--: | ---- | ------ | --- | -------------- | ------ |
| 1 | Jan 10 2027 | Type Coverage | [Exam Topic](../instruction/exam-topic/exam-topic.md) | | |
| 1 | Jan 12 2027 | Type Coverage | [Project Topic](../instruction/project-topic/project-topic.md) | | |
`,
    courseJsonOverride: {
      modules: [
        {
          title: 'Type Coverage',
          topics: [
            { id: 'a2', title: 'Exam Topic', type: 'exam', path: 'instruction/exam-topic/exam-topic.md' },
            { id: 'a3', title: 'Project Topic', type: 'project', path: 'instruction/project-topic/project-topic.md' },
          ],
        },
      ],
    },
  });
  const requestLog = await mockLinkRequests(page);
  await mockScheduleRows(page, [{ id: 'row-spring-2027', title: 'Spring 2027', file: 'schedule.md' }]);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');
  await expect.poll(() => requestLog.dueAt.createQuiz.length).toBeGreaterThan(0);
  await expect.poll(() => requestLog.dueAt.createAssignment.length).toBeGreaterThan(0);
  await expect.poll(() => requestLog.dueAt.updateQuiz.length).toBeGreaterThan(0);
  await expect.poll(() => requestLog.dueAt.updateAssignment.length).toBeGreaterThan(0);
});

test('course link renders full content for project assignments but header-only, text-entry-only assignments for dra/interview', async ({ page }) => {
  await initBasicCourse({
    page,
    courseJsonOverride: {
      modules: [
        {
          title: 'Type Coverage',
          topics: [
            { id: 'a3', title: 'Project Topic', type: 'project', path: 'instruction/project-topic/project-topic.md' },
            { id: 'a5', title: 'Dra Topic', type: 'dra', path: 'instruction/dra-topic/dra-topic.md' },
            { id: 'a6', title: 'Interview Topic', type: 'interview', path: 'instruction/interview-topic/interview-topic.md' },
          ],
        },
      ],
    },
  });
  const requestLog = await mockLinkRequests(page);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption('14602d77-0ff3-4267-b25e-4a7c3c47848b');
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');

  // The update (PUT) call carries the real rendered content; the earlier create (POST) call
  // only sends a placeholder, so take the last payload per assignment name.
  function lastPayloadFor(name: string) {
    return [...requestLog.assignmentPayloads].reverse().find((a: any) => a?.name === name);
  }

  const projectAssignment = lastPayloadFor('Project Topic');
  expect(projectAssignment.submission_types).toEqual(['online_url']);
  expect(projectAssignment.description).toContain('markdown!');

  for (const title of ['Dra Topic', 'Interview Topic']) {
    const assignment = lastPayloadFor(title);
    expect(assignment.submission_types).toEqual(['online_text_entry']);
    expect(assignment.description).toContain('View this content in');
    expect(assignment.description).not.toContain('markdown!');
  }
});

test('course link resolves cross-topic links to the target Canvas page/quiz/assignment instead of dropping them', async ({ page }) => {
  const courseId = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  await initBasicCourse({
    page,
    topicMarkdown: `# Home

- [Overview](/course/${courseId}/topic/ov1)
- [Pizza Project](/course/${courseId}/topic/pj1)
`,
    courseJsonOverride: {
      modules: [
        {
          title: 'Type Coverage',
          topics: [
            { id: 'home1', title: 'Home', path: 'README.md' },
            { id: 'ov1', title: 'Overview', path: 'instruction/overview/overview.md' },
            { id: 'pj1', title: 'Pizza Project', type: 'project', path: 'instruction/project-topic/project-topic.md' },
          ],
        },
      ],
    },
  });
  const requestLog = await mockLinkRequests(page);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption(courseId);
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');

  // Home is rendered/linked first among the three topics, so its update-content payload is
  // the first page PUT captured (Overview is also a page, Pizza Project an assignment).
  const homePage = requestLog.pagePayloads[0];
  expect(homePage.body).toMatch(/<a[^>]+href="\/courses\/12345\/pages\/\d+"[^>]*>Overview<\/a>/);
  expect(homePage.body).toMatch(/<a[^>]+href="\/courses\/12345\/assignments\/\d+"[^>]*>Pizza Project<\/a>/);
  // The original bug: links to topics that resolve to a quiz/assignment (not a page) were
  // silently dropped, rendering as plain text instead of an anchor.
  expect(homePage.body).not.toContain('<li>Overview</li>');
  expect(homePage.body).not.toContain('<li>Pizza Project</li>');
});

test('course link sends relative links to un-linked topics to MasteryLS instead of the raw GitHub source', async ({ page }) => {
  const courseId = '14602d77-0ff3-4267-b25e-4a7c3c47848b';
  await initBasicCourse({
    page,
    topicMarkdown: `# Home

- [Chess](chess/chess.md) - Instructions for building your application
`,
    courseJsonOverride: {
      modules: [
        {
          title: 'Type Coverage',
          topics: [
            { id: 'home1', title: 'Home', path: 'README.md' },
            // Chess is a real topic in the course but is deliberately left unselected below,
            // so it never gets Canvas refs - this is the reported scenario.
            { id: 'chess1', title: 'Chess', path: 'chess/chess.md' },
          ],
        },
      ],
    },
  });
  const requestLog = await mockLinkRequests(page);

  await navigateToDashboard(page);
  await openCourseLinking(page);

  await page.getByLabel('Course', { exact: true }).selectOption(courseId);
  await page.waitForTimeout(300);
  await page.getByLabel('Canvas course ID', { exact: true }).fill('12345');
  await page.getByLabel('Home', { exact: true }).check();
  await page.getByRole('button', { name: 'Link course', exact: true }).click();

  await expect(page.locator('#root')).toContainText('Rocket Science linked successfully');

  const homePage = requestLog.pagePayloads[0];
  expect(homePage.body).toContain(`<a href="https://masteryls.com/course/${courseId}/topic/chess1">Chess</a>`);
  expect(homePage.body).not.toContain('raw.githubusercontent.com');
});
