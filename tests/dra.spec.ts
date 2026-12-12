import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse, installTopicStateStore } from './testInit';

const DRA_REPO_PATH = 'instruction/reasoning-lab/reasoning-lab.md';

function draMarkdown(overrides: Record<string, unknown> = {}) {
  const model = {
    title: 'Reasoning Lab',
    discipline: 'Software Engineering',
    problemType: 'System modernization',
    difficulty: 4,
    practiceMode: true,
    finalMode: false,
    instability: true,
    learningOutcomes: 'Demonstrate systems thinking and evidence-based decisions.',
    ...overrides,
  };

  const modes = [model.practiceMode && 'Practice', model.finalMode && 'Final'].filter(Boolean).join(', ') || 'Practice';
  return `# ${model.title}\n\n**Discipline:** ${model.discipline}\n**Problem type:** ${model.problemType}\n**Difficulty:** ${model.difficulty} / 5\n**Modes:** ${modes}\n**Instability:** ${model.instability ? 'On' : 'Off'}\n\n## Learning Outcomes\n\n${model.learningOutcomes}\n\n## Assessment Definition\n\n\`\`\`json\n${JSON.stringify(model, null, 2)}\n\`\`\`\n`;
}

function draCourseOverride() {
  return {
    modules: [
      {
        title: 'Module 1',
        topics: [
          { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
          { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'Reasoning Lab', path: DRA_REPO_PATH, type: 'dra' },
        ],
      },
    ],
  };
}

function installDraRoutes(page: any, initialMarkdown: string) {
  const context = page.context();
  let currentMarkdown = initialMarkdown;
  const draPuts: Array<{ path: string; markdown: string }> = [];

  context.route(/https:\/\/raw\.githubusercontent\.com\/.*\/instruction\/reasoning-lab\/.*\.md$/, async (route: any) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      body: currentMarkdown,
    });
  });

  context.route(/https:\/\/api\.github\.com\/repos\/ghAccount\/ghRepo\/contents\/instruction\/reasoning-lab\/.*\.md$/, async (route: any) => {
    const method = route.request().method();
    const url = route.request().url();
    const repoPath = url.match(/\/contents\/(instruction\/reasoning-lab\/[^?]+)/)?.[1] || DRA_REPO_PATH;

    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        json: {
          path: repoPath,
          sha: 'fake-dra-sha',
          download_url: `https://raw.githubusercontent.com/ghAccount/ghRepo/main/${repoPath}`,
          type: 'file',
        },
      });
      return;
    }

    if (method === 'PUT') {
      const body = route.request().postDataJSON();
      const markdown = Buffer.from(body.content, 'base64').toString('utf8');
      currentMarkdown = markdown;
      draPuts.push({ path: repoPath, markdown });
      await route.fulfill({ status: 201, json: { commit: { sha: 'dra-commit-sha' } } });
      return;
    }

    await route.continue();
  });

  return { draPuts };
}

const SCENARIO = {
  scenario: {
    title: 'Tax System Modernization',
    summary: 'A government agency must modernize a critical legacy system.',
    description: 'The State Department of Revenue must replace its aging COBOL tax system handling 14 million records.',
  },
  stakeholders: [{ name: 'Dana Cole', role: 'CIO', personality: 'cautious', objectives: 'minimize downtime' }],
  resources: [{ name: 'Legacy COBOL system', type: 'system', description: '14 million records' }],
  constraints: [{ name: 'Budget', description: 'capped at $2.5M' }],
};

const STAKEHOLDER_REPLY = 'Downtime is our biggest concern.';

const EVALUATION = {
  process: { rating: 'Developing', summary: 'Solid understanding of the problem.', attributes: [{ name: 'Understand', rating: 'Proficient', summary: 'Clarified the core constraints.', evidence: [{ detail: 'Asked the CIO about downtime', polarity: 'positive', impact: 'strong' }] }] },
  competency: { rating: 'Emerging', summary: 'Beginning to reason about the system.', attributes: [{ name: 'Systems thinking', rating: 'Emerging', summary: 'Considered downstream agencies.', evidence: [] }] },
  disposition: { rating: 'Developing', summary: 'Curious and engaged.', attributes: [{ name: 'Curiosity', rating: 'Developing', summary: 'Probed for root concerns.', evidence: [] }] },
  concerns: [],
};

const COACHING = {
  feedback: 'Good start clarifying constraints.',
  hints: ['Quantify the downtime tolerance.'],
  suggestions: ['Interview the operations lead about cutover windows.'],
};

function installScenarioGemini(page: any, scenario: any = SCENARIO, chatReply: string = STAKEHOLDER_REPLY, evaluation: any = EVALUATION, coaching: any = COACHING) {
  page.context().route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const body = route.request().postDataJSON()?.body;
    // The chat agent uses a system_instruction; scenario generation, evaluation, and
    // coaching do not, so distinguish those by their prompt text.
    const promptText = body?.contents?.[0]?.parts?.[0]?.text || '';
    let text: string;
    if (body?.system_instruction) {
      text = chatReply;
    } else if (/observation and assessment agent/i.test(promptText)) {
      text = JSON.stringify(evaluation);
    } else if (/encouraging coach/i.test(promptText)) {
      text = JSON.stringify(coaching);
    } else {
      text = JSON.stringify(scenario);
    }
    await route.fulfill({
      json: { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }] },
    });
  });
}

function installScenarioSequenceGemini(page: any, scenarios: any[], chatReply: string = STAKEHOLDER_REPLY, evaluation: any = EVALUATION, coaching: any = COACHING) {
  let scenarioIndex = 0;
  page.context().route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const body = route.request().postDataJSON()?.body;
    const promptText = body?.contents?.[0]?.parts?.[0]?.text || '';
    let text: string;
    if (body?.system_instruction) {
      text = chatReply;
    } else if (/observation and assessment agent/i.test(promptText)) {
      text = JSON.stringify(evaluation);
    } else if (/encouraging coach/i.test(promptText)) {
      text = JSON.stringify(coaching);
    } else {
      const nextScenario = scenarios[Math.min(scenarioIndex, scenarios.length - 1)];
      scenarioIndex += 1;
      text = JSON.stringify(nextScenario);
    }
    await route.fulfill({
      json: { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }] },
    });
  });
}

test('dra learner view renders the title and learning outcomes without authoring details', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown());

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await expect(page.getByRole('heading', { name: 'Reasoning Lab', exact: true })).toBeVisible();
  await expect(page.getByText('Demonstrate systems thinking and evidence-based decisions.')).toBeVisible();
  // Authoring parameters (discipline, problem type, difficulty, ...) are not shown to the learner.
  await expect(page.getByText('Software Engineering')).toHaveCount(0);
});

test('dra easiest difficulty reveals full description, stakeholders, and resources', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false, difficulty: 1 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Generate scenario' }).click();

  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
  await expect(page.getByText('aging COBOL tax system handling 14 million records', { exact: false })).toBeVisible();
  await expect(page.getByText('capped at $2.5M', { exact: false })).toBeVisible();
  // Stakeholders and resources are listed in the scenario (objectives text is unique to that list).
  await expect(page.getByRole('heading', { name: 'Stakeholders' })).toBeVisible();
  await expect(page.getByText('minimize downtime', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Resources' })).toBeVisible();

  // Practice mode is not locked: cancel returns to the start so a new scenario can be generated.
  await expect(page.getByRole('button', { name: 'Generate new scenario' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Generate scenario' })).toBeVisible();
});

test('dra hardest difficulty reveals only the high-level summary', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false, difficulty: 5 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Generate scenario' }).click();

  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
  await expect(page.getByText('A government agency must modernize a critical legacy system.')).toBeVisible();
  // Full description, constraints, stakeholders, and resources are withheld at the hardest level.
  await expect(page.getByText('14 million records', { exact: false })).toHaveCount(0);
  await expect(page.getByText('capped at $2.5M', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Dana Cole')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Constraints' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Stakeholders' })).toHaveCount(0);
  await expect(page.getByText('revealed through your work in the Workspace tab', { exact: false })).toBeVisible();
});

test('dra practice mode can start a new scenario after completing', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false }));
  installScenarioSequenceGemini(page, [
    SCENARIO,
    {
      ...SCENARIO,
      scenario: {
        ...SCENARIO.scenario,
        title: 'Benefits Enrollment Recovery',
        summary: 'A city needs to recover a failing benefits enrollment launch.',
        description: 'The city must stabilize a new benefits enrollment portal after widespread errors blocked applications.',
      },
    },
  ]);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Generate scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start new scenario' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Start new scenario' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start new scenario' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Benefits Enrollment Recovery', exact: true })).toBeVisible();

  // The practice scenario history list lives on the Overview tab; starting a new scenario
  // auto-switches to the Scenario tab, so switch back to see it.
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tax System Modernization' })).toBeVisible();

  await page.getByRole('button', { name: 'Tax System Modernization' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start new scenario' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Scenario', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
});

test('dra complete assessment asks for confirmation and Cancel aborts', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false }));
  installScenarioSequenceGemini(page, [SCENARIO]);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Generate scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();

  // Completing prompts for confirmation instead of finishing immediately.
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  const confirmDialog = page.getByRole('dialog');
  await expect(confirmDialog.getByRole('heading', { name: 'Complete assessment' })).toBeVisible();
  await expect(confirmDialog.getByText(/complete this practice assessment/i)).toBeVisible();

  // Cancelling leaves the run in progress (not completed).
  await confirmDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start new scenario' })).toHaveCount(0);
});

test('dra final mode confirms start and locks the scenario', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: false, finalMode: true }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Start final assessment' }).click();
  await page.locator('dialog:has-text("Once it begins the scenario is locked")').getByRole('button', { name: 'Start', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Generate new scenario' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
});

test('dra with both modes lets the learner practice then enter the final assessment', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: true, difficulty: 1 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  // Both entry points are available at the start.
  await expect(page.getByRole('button', { name: 'Generate scenario' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start final assessment' })).toBeVisible();

  await page.getByRole('button', { name: 'Generate scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();

  // Once a practice scenario is active, the learner must finish or cancel it before starting final.
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start final assessment' })).toHaveCount(0);
});

test('dra investigation lets the learner interview a stakeholder and record reasoning', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false, difficulty: 1 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();
  await page.getByRole('button', { name: 'Generate scenario' }).click();

  await page.getByRole('button', { name: 'Workspace' }).click();
  await expect(page.getByRole('button', { name: 'Workspace' })).toBeVisible();

  // Fixed stages structure the investigation; the first stage's interpretation shows by default.
  await expect(page.getByText('Identify a clear understanding of the core task, including desired outcomes, constraints, and stakeholders.')).toBeVisible();
  await page.getByRole('button', { name: 'Investigate', exact: true }).click();
  await expect(page.getByText('Gather the relevant information, perspectives, and evidence necessary to create a plan.')).toBeVisible();

  // The first revealed target (a stakeholder) is auto-selected; ask it a question.
  const chatInput = page.getByPlaceholder('Ask Dana Cole…');
  await expect(chatInput).toBeVisible();
  await chatInput.fill('What worries you most?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  await expect(page.getByRole('main')).toContainText('What worries you most?');
  await expect(page.getByRole('main')).toContainText('Downtime is our biggest concern.');

  // The reasoning record captures and retains the learner's input.
  const understanding = page.locator('.ProseMirror').last();
  await understanding.fill('The agency fears downtime during migration.');
  await expect(understanding).toContainText('The agency fears downtime during migration.');
});

test('dra investigation supports a primary stakeholder with distinct listener interjections', async ({ page }) => {
  const multiSpeakerScenario = {
    ...SCENARIO,
    stakeholders: [
      { name: 'Dana Cole', role: 'CIO', personality: 'cautious', objectives: 'minimize downtime' },
      { name: 'Alex Tran', role: 'Operations Director', personality: 'pragmatic', objectives: 'protect cutover operations' },
      { name: 'Rina Shah', role: 'Security Lead', personality: 'precise', objectives: 'reduce compliance risk' },
    ],
  };
  const multiSpeakerReply = JSON.stringify({
    replies: [
      { speakerKey: 'stakeholder:0', speakerName: 'Dana Cole', speakerRole: 'CIO', text: 'Downtime remains my top concern.' },
      { speakerKey: 'stakeholder:1', speakerName: 'Alex Tran', speakerRole: 'Operations Director', text: 'Our cutover window is only six hours.' },
      { speakerKey: 'stakeholder:2', speakerName: 'Rina Shah', speakerRole: 'Security Lead', text: 'Any rollback plan must preserve audit logging.' },
    ],
  });

  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false, difficulty: 1 }));
  installScenarioGemini(page, multiSpeakerScenario, multiSpeakerReply);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();
  await page.getByRole('button', { name: 'Generate scenario' }).click();
  await page.getByRole('button', { name: 'Workspace' }).click();

  await page.getByRole('button', { name: /Alex Tran.*Operations Director/ }).click();
  await page.getByRole('button', { name: /Rina Shah.*Security Lead/ }).click();

  const chatInput = page.locator('textarea').last();
  await chatInput.fill('Dana, what do we need to protect during the migration?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  await expect(page.getByRole('main')).toContainText('Dana Cole · CIO');
  await expect(page.getByRole('main')).toContainText('Alex Tran · Operations Director');
  await expect(page.getByRole('main')).toContainText('Rina Shah · Security Lead');
  await expect(page.getByRole('main')).toContainText('Downtime remains my top concern.');
  await expect(page.getByRole('main')).toContainText('Our cutover window is only six hours.');
  await expect(page.getByRole('main')).toContainText('Any rollback plan must preserve audit logging.');

  await chatInput.fill('Alex, what is the operational constraint?');
  await expect(page.getByText('Addressing Alex Tran')).toBeVisible();
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  await expect(page.getByRole('main')).toContainText('Dana, what do we need to protect during the migration?');
  await expect(page.getByRole('main')).toContainText('Alex, what is the operational constraint?');
  await expect(page.getByPlaceholder('Ask Alex Tran…')).toBeVisible();
});

test('dra practice mode evaluates progress across the three dimensions with drill-down', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false, difficulty: 1 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();
  await page.getByRole('button', { name: 'Generate scenario' }).click();

  await page.getByRole('button', { name: 'Evaluation' }).click();
  await page.getByRole('button', { name: 'Evaluate my progress' }).click();

  await expect(page.getByRole('button', { name: /Process/i })).toBeVisible();
  await expect(page.getByText('Solid understanding of the problem.')).toBeVisible();

  // Drill into a Process attribute to reveal its supporting evidence.
  await page.getByRole('button', { name: /Understand/ }).click();
  await expect(page.getByText('Asked the CIO about downtime')).toBeVisible();

  // After evaluating once, the control becomes an update action.
  await expect(page.getByRole('button', { name: 'Update evaluation' })).toBeVisible();
});

test('dra practice mode provides coaching with hints and suggestions', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false, difficulty: 1 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();
  await page.getByRole('button', { name: 'Generate scenario' }).click();

  await page.getByRole('button', { name: 'Coaching', exact: true }).click();
  await page.getByRole('button', { name: 'Get coaching' }).click();

  await expect(page.getByText('Good start clarifying constraints.')).toBeVisible();
  await expect(page.getByText('Quantify the downtime tolerance.')).toBeVisible();
  await expect(page.getByText('Interview the operations lead about cutover windows.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get new coaching' })).toBeVisible();
});

test('dra final mode does not offer coaching during the run', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: false, finalMode: true, difficulty: 1 }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();
  await page.getByRole('button', { name: 'Start final assessment' }).click();
  await page.locator('dialog:has-text("Once it begins the scenario is locked")').getByRole('button', { name: 'Start', exact: true }).click();

  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Get coaching' })).toHaveCount(0);
});

test('dra graphical editor edits a field and commits updated markdown', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  const { draPuts } = installDraRoutes(page, draMarkdown());

  await navigateToCourse(page);
  await page.locator('.absolute.left-0\\.5').click();
  await page.getByText('Reasoning Lab').click();

  await expect(page.getByRole('heading', { name: 'Editor' })).toBeVisible();

  const disciplineInput = page.getByPlaceholder('e.g. Software Engineering');
  await expect(disciplineInput).toHaveValue('Software Engineering');
  await disciplineInput.fill('Civil Engineering');

  await page.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Discard' })).toBeDisabled();

  await expect.poll(() => draPuts.length).toBeGreaterThan(0);
  const latest = draPuts[draPuts.length - 1];
  expect(latest.path).toContain('instruction/reasoning-lab/');
  expect(latest.markdown).toContain('"discipline": "Civil Engineering"');
});

function draCanvasLinkedCourseOverride() {
  return {
    externalRefs: { canvasCourseId: '12345' },
    modules: [
      {
        title: 'Module 1',
        topics: [
          { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
          { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'Reasoning Lab', path: DRA_REPO_PATH, type: 'dra', points: 100, externalRefs: { canvasAssignmentId: 555 } },
        ],
      },
    ],
  };
}

function installGradebookRoute(page: any, calls: any[]) {
  page.context().route(/.*supabase.co\/functions\/v1\/canvasgradebook(\?.+)?/, async (route: any) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const body = await route.request().postDataJSON();
    if (body?.mode === 'check') {
      await route.fulfill({ status: 200, json: { ok: true, eligible: true } });
      return;
    }
    calls.push(body);
    await route.fulfill({ status: 200, json: { ok: true, postedGrade: null } });
  });
}

test('dra final assessment completion posts a non-autograded suggestion to canvasgradebook', async ({ page }) => {
  const gradebookCalls: any[] = [];

  await initBasicCourse({ page, courseJsonOverride: draCanvasLinkedCourseOverride() });
  installGradebookRoute(page, gradebookCalls);
  installDraRoutes(page, draMarkdown({ practiceMode: false, finalMode: true }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Start final assessment' }).click();
  await page.locator('dialog:has-text("Once it begins the scenario is locked")').getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();

  await page.getByRole('button', { name: 'Complete assessment' }).click();
  // Completing a final with no stages written up warns that they will all count as 0.
  await expect(page.getByRole('dialog').getByText(/not completed 6 of the 6 stages/)).toBeVisible();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();
  await expect(page.getByTestId('assessment-coverage-notice')).toContainText('0 of 6 stages completed');

  await expect.poll(() => gradebookCalls.length).toBe(1);
  const payload = gradebookCalls[0];
  expect(payload.topicType).toBe('dra');
  expect(payload.percentCorrect).toBe(0);
  expect(payload.autoGrade).toBe(false);
  expect(payload.canvasAssignmentId).toBe(555);
  expect(payload.pointsPossible).toBe(100);
  expect(typeof payload.percentCorrect).toBe('number');
  expect(payload.feedback).toContain('Overall');
});

test('dra practice completion does not sync to canvasgradebook', async ({ page }) => {
  const gradebookCalls: any[] = [];

  await initBasicCourse({ page, courseJsonOverride: draCanvasLinkedCourseOverride() });
  installGradebookRoute(page, gradebookCalls);
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false }));
  installScenarioGemini(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  await page.getByRole('button', { name: 'Generate scenario' }).click();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete assessment' }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(page.getByText('Evaluation Snapshot')).toBeVisible();

  // Give any (incorrect) async sync a moment to fire before asserting it never did.
  await page.waitForTimeout(300);
  expect(gradebookCalls.length).toBe(0);
});

test('dra in-progress final is restored after leaving the topic and coming back', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: true }));
  installScenarioGemini(page);
  const store = installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();
  await page.getByRole('button', { name: 'Start final assessment' }).click();
  await page.locator('dialog:has-text("Once it begins the scenario is locked")').getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
  await expect.poll(() => [...store.files.keys()].some((k) => k.endsWith('/scenarios.json'))).toBe(true);

  // State is read straight from storage on return (no progress-row pre-check).
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Reasoning Lab', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete assessment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start final assessment' })).toHaveCount(0);
});

test('dra failed state read shows an error and never overwrites the saved scenarios', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: true }));
  installScenarioGemini(page);
  const store = installTopicStateStore(page, { failReads: true });

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  // The regression: a failed read fell back to an empty DRA whose start buttons then saved over
  // the learner's stored scenarios (including a final).
  await expect(page.getByRole('alert')).toContainText("This assessment couldn't be loaded");
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate scenario' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start final assessment' })).toHaveCount(0);
  expect(store.uploads).toEqual([]);
});

test('dra failed save keeps the work marked unsaved so Save can retry it', async ({ page }) => {
  await initBasicCourse({ page, courseJsonOverride: draCourseOverride() });
  installDraRoutes(page, draMarkdown({ practiceMode: true, finalMode: false }));
  installScenarioGemini(page);
  const store = installTopicStateStore(page);

  await navigateToCourse(page);
  await page.getByText('Reasoning Lab').click();

  store.offline = true;
  await page.getByRole('button', { name: 'Generate scenario' }).click();
  // The regression: the work was marked saved before the upload, so a failure went unnoticed.
  await expect(page.getByText("Couldn't save your work. Check your connection, then press Save to try again.")).toBeVisible();
  await page.getByRole('button', { name: '×' }).click();
  await expect(page.getByRole('heading', { name: 'Tax System Modernization', exact: true })).toBeVisible();
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeEnabled();

  store.offline = false;
  await save.click();
  await expect(save).toBeDisabled();
  await expect.poll(() => [...store.files.keys()].some((k) => k.endsWith('/scenarios.json'))).toBe(true);
  expect(store.danglingIndexEntries).toEqual([]);
});
