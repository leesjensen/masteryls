import { test, expect } from './fixtures';
import { initBasicCourse, navigateToCourse } from './testInit';

const interactionId = 'b7c1d2e3-f4a5-4b6c-8d7e-9f0a1b2c3d4e';
const SHA = '0123456789abcdef0123456789abcdef01234567';

const markdown = `
# Project
\`\`\`masteryls
{"id":"${interactionId}", "title":"Explain your chess server", "type":"github-questions", "questionCount":2, "maxAttempts":2, "gradingCriteria":"- How moves are validated\\n- How errors are reported" }
Submit your repository and answer questions about **your** code.
\`\`\`
`;

// Mocks the githubgrade edge function's `questions` and `answers` modes and records each request.
async function installGithubGrade(page: any) {
  const requests: any[] = [];
  let generation = 0;
  await page.context().route(/functions\/v1\/githubgrade/, async (route: any) => {
    const body = JSON.parse(route.request().postData() || '{}');
    requests.push(body);
    if (body.mode === 'questions') {
      generation += 1;
      await route.fulfill({
        json: {
          ok: true,
          commitSha: SHA,
          branch: 'main',
          questionsToken: 'signed-token',
          questions: [
            { question: `Why does \`validMove\` return early? (set ${generation})`, criterion: 'How moves are validated', file: 'src/Game.java', excerpt: 'if (piece == null) return false;' },
            { question: `How does your server report a bad move? (set ${generation})`, criterion: 'How errors are reported', file: 'src/Server.java', excerpt: '' },
          ],
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        ok: true,
        percentCorrect: 70,
        summary: 'Good understanding overall.',
        results: [
          { score: 90, feedback: 'You explained the guard clause.' },
          { score: 50, feedback: 'You missed the status code.' },
        ],
        commitSha: SHA,
      },
    });
  });
  return requests;
}

test('github-questions: generate questions about the repo, answer them, and get a grade', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: markdown });
  const requests = await installGithubGrade(page);
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const card = page.locator(`[data-plugin-masteryls-id="${interactionId}"]`);
  const generate = card.getByRole('button', { name: 'Generate questions' });
  await expect(generate).toBeDisabled(); // needs a GitHub URL
  await card.getByRole('textbox', { name: 'GitHub repository URL' }).fill('https://github.com/learner/chess');
  await generate.click();

  // The questions, with the code they are about and the pinned commit.
  // One question at a time.
  await expect(card.getByTestId('github-question')).toHaveCount(1);
  await expect(card.getByRole('tabpanel', { name: 'Question 1 of 2' })).toBeVisible();
  await expect(card.getByText('src/Game.java')).toBeVisible();
  await expect(card.getByText('if (piece == null) return false;')).toBeVisible();
  await expect(card.getByRole('link', { name: SHA.slice(0, 7) })).toHaveAttribute('href', `https://github.com/learner/chess/tree/${SHA}`);
  await expect(card.getByText('1 of 2 attempts used')).toBeVisible();
  expect(requests[0]).toMatchObject({ mode: 'questions', url: 'https://github.com/learner/chess', questionCount: 2, previousQuestions: [] });

  // The main button is Next question (enabled once this question is answered) until the last one.
  const nextQuestion = card.getByRole('button', { name: 'Next question' });
  await expect(nextQuestion).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Submit answers' })).toHaveCount(0);
  const first = card.getByRole('textbox', { name: 'Answer to question 1' });
  await first.focus();
  await first.evaluate((el: HTMLTextAreaElement) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'stops on empty');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await first.fill('It stops on empty squares.');
  await expect(card.getByText('1 of 2 answered')).toBeVisible();
  await expect(nextQuestion).toBeEnabled();
  await nextQuestion.click();
  await expect(card.getByRole('tabpanel', { name: 'Question 2 of 2' })).toBeVisible();
  const submit = card.getByRole('button', { name: 'Submit answers' });
  await expect(submit).toBeDisabled();
  await expect(nextQuestion).toHaveCount(0);
  await expect(card.getByText('src/Server.java')).toBeVisible();
  await card.getByRole('textbox', { name: 'Answer to question 2' }).fill('It returns a 400 error.');
  // The step tabs show which questions are answered and jump between them; answers are kept.
  await card.getByRole('tab', { name: 'Question 1 (answered)' }).click();
  await expect(card.getByRole('textbox', { name: 'Answer to question 1' })).toHaveValue('It stops on empty squares.');
  await card.getByRole('tab', { name: 'Question 2 (answered)' }).click();
  await expect(submit).toBeEnabled();

  // Leaving the page (window blur → focus) is tallied for staff, beside the drafts.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('blur')); // the same leave
    window.dispatchEvent(new Event('focus'));
  });
  const focusTally = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('masteryls:githubAnswers:') && k.endsWith(':focus'));
    return key ? JSON.parse(localStorage.getItem(key) || '{}') : null;
  });
  expect(focusTally).toMatchObject({ leaveCount: 1, awayStartedAt: null });

  // Unsent answers are kept in browser storage for this attempt.
  const drafts = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('masteryls:githubAnswers:') && !k.endsWith(':focus')).length);
  expect(drafts).toBe(1);

  const gradedRow = page.waitForRequest((request) => /functions\/v1\/progressrecord/.test(request.url()) && (request.postData() || '').includes('"state":"graded"'));
  await submit.click();
  const gradedDetails = JSON.parse((await gradedRow).postData() || '{}').details;
  expect(gradedDetails).toMatchObject({ leftPageCount: 1, awaySeconds: expect.any(Number), elapsedSeconds: expect.any(Number), generatedAt: expect.any(String) });
  await expect(card.getByText('Question 1 · 90/100')).toBeVisible();
  await expect(card.getByText('You explained the guard clause.')).toBeVisible();
  // The report shows the code each question was about (built from the saved questions).
  await expect(card.getByTestId('interaction-feedback-body').locator('pre')).toContainText('if (piece == null) return false;');
  // The report scrolls inside a capped box rather than taking over the topic.
  expect(await card.getByTestId('interaction-feedback-body').evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  expect(requests[1]).toMatchObject({ mode: 'answers', commitSha: SHA, questionsToken: 'signed-token', answers: ['It stops on empty squares.', 'It returns a 400 error.'] });
  expect(requests[1].questions).toHaveLength(2);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('masteryls:githubAnswers:')).length)).toBe(0);

  // A new attempt asks different questions; the limit of 2 is then used up.
  await card.getByRole('button', { name: 'Start a new attempt' }).click();
  await expect(card.getByText('(set 2)').first()).toBeVisible();
  expect(requests[2].previousQuestions).toHaveLength(2);
  await expect(card.getByText('All 2 attempts used')).toBeVisible();
  await card.getByRole('textbox', { name: 'Answer to question 1' }).fill('a');
  await card.getByRole('tab', { name: 'Question 2' }).click();
  await card.getByRole('textbox', { name: 'Answer to question 2' }).fill('b');
  await card.getByRole('button', { name: 'Submit answers' }).click();
  await expect(card.getByRole('button', { name: 'Start a new attempt' })).toBeDisabled();
  await expect(card.getByText('You have used every attempt for this activity.')).toBeVisible();
});

test('github-questions: a failed generation shows the error and keeps the URL', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: markdown });
  await page.context().route(/functions\/v1\/githubgrade/, async (route: any) => {
    await route.fulfill({ json: { ok: false, error: 'GitHub repository is not accessible. Confirm it exists and is public.' } });
  });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const card = page.locator(`[data-plugin-masteryls-id="${interactionId}"]`);
  await card.getByRole('textbox', { name: 'GitHub repository URL' }).fill('https://github.com/learner/private');
  await card.getByRole('button', { name: 'Generate questions' }).click();
  await expect(card.getByRole('alert')).toContainText('not accessible');
  await expect(card.getByRole('textbox', { name: 'GitHub repository URL' })).toHaveValue('https://github.com/learner/private');
  await expect(card.getByText('1 of 2 attempts used')).toHaveCount(0); // a failed generation doesn't use an attempt
});

test('github-questions: staff see each answer with its score, feedback, and the paste summary', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: markdown });
  await page.context().route(/.*supabase.co\/rest\/v1\/user(\?.+)?/, async (route: any) => {
    if (route.request().method() !== 'GET' || !(new URL(route.request().url()).searchParams.get('id') || '').startsWith('in.')) {
      await route.fallback();
      return;
    }
    await route.fulfill({ json: [{ id: 'afcfefde-6cab-4d49-bdf8-375972c6de3e', name: 'Sally', email: 'sally@bud.com', settings: {} }] });
  });
  await page.context().route(/.*supabase.co\/rest\/v1\/progress(\?.+)?/, async (route: any) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || !(url.searchParams.get('interactionId') || '').includes(interactionId)) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: [
        {
          id: 'row-1',
          createdAt: '2026-01-02T00:00:00Z',
          userId: 'afcfefde-6cab-4d49-bdf8-375972c6de3e',
          interactionId,
          type: 'quizSubmit',
          details: {
            type: 'github-questions',
            state: 'graded',
            url: 'https://github.com/sally/chess',
            commitSha: SHA,
            attempt: 2,
            questions: [{ question: 'Why does validMove return early?', file: 'src/Game.java', excerpt: 'if (piece == null) return false;' }],
            answers: [{ text: 'It stops on empty squares.', pasteCount: 1, pastedWords: 3 }],
            results: [{ score: 90, feedback: 'You explained the guard clause.' }],
            percentCorrect: 90,
            feedback: '#### Summary\nGood.',
            summary: 'Good understanding of move validation.',
            pasteCount: 1,
            pastedWords: 3,
            responseWords: 5,
            leftPageCount: 2,
            awaySeconds: 95,
            elapsedSeconds: 754,
          },
        },
        // An earlier attempt by the same learner (its questions row and its graded row).
        { id: 'row-0g', createdAt: '2026-01-01T00:10:00Z', userId: 'afcfefde-6cab-4d49-bdf8-375972c6de3e', interactionId, type: 'quizSubmit', details: { type: 'github-questions', state: 'graded', attempt: 1, url: 'https://github.com/sally/chess', commitSha: SHA, questions: [{ question: 'An older question?', file: '' }], answers: [{ text: 'Older answer.' }], results: [{ score: 30, feedback: 'Not quite.' }], percentCorrect: 30, feedback: 'x', summary: 'First try.' } },
        { id: 'row-0q', createdAt: '2026-01-01T00:00:00Z', userId: 'afcfefde-6cab-4d49-bdf8-375972c6de3e', interactionId, type: 'quizSubmit', details: { type: 'github-questions', state: 'answering', attempt: 1, questions: [{ question: 'An older question?' }] } },
      ],
      headers: { 'content-range': '0-2/3' },
    });
  });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const card = page.locator(`[data-plugin-masteryls-id="${interactionId}"]`);
  await card.getByRole('button', { name: 'Show learner responses' }).click();
  const response = card.getByTestId('github-question-response');
  await expect(response).toContainText('Why does validMove return early?');
  await expect(response).toContainText('90/100');
  await expect(response).toContainText('if (piece == null) return false;');
  await expect(response).toContainText('It stops on empty squares.');
  await expect(response).toContainText('pasted ×1');
  await expect(response).toContainText('You explained the guard clause.');
  await expect(card.getByTestId('interview-paste-chip')).toContainText('1 paste · 3 of 5 words');
  await expect(card.getByTestId('left-page-chip')).toContainText('Left page ×2 · 1m away');
  await expect(card.getByTestId('elapsed-chip')).toContainText('Took 12m');
  // The summary appears once, above the questions; the full report isn't repeated as a Feedback block.
  await expect(card.getByTestId('github-questions-summary')).toContainText('Good understanding of move validation.');
  await expect(card.getByText('Feedback', { exact: true })).toHaveCount(0);

  // The learner's earlier attempts can be paged through, newest first.
  await expect(card.getByTestId('review-attempt')).toHaveText('Attempt 2 of 2');
  await expect(card.getByRole('button', { name: 'Next attempt' })).toBeDisabled();
  await expect(card.getByTestId('review-attempt-score')).toHaveText('90%');
  await expect(card.getByText('Score: 90%')).toHaveCount(0);
  await card.getByRole('button', { name: 'Previous attempt' }).click();
  await expect(card.getByTestId('review-attempt')).toHaveText('Attempt 1 of 2');
  await expect(card.getByTestId('review-attempt-score')).toHaveText('30%');
  await expect(card.getByTestId('github-question-response')).toContainText('An older question?');
  await expect(card.getByTestId('github-question-response')).toContainText('30/100');
  await expect(card.getByTestId('github-questions-summary')).toContainText('First try.');
  await expect(card.getByRole('button', { name: 'Previous attempt' })).toBeDisabled();
  await card.getByRole('button', { name: 'Next attempt' }).click();
  await expect(card.getByTestId('review-attempt')).toHaveText('Attempt 2 of 2');
  await expect(card.getByText(`@ ${SHA.slice(0, 7)}`)).toBeVisible();
});

test('github interactions: the Attempt dropdown shows earlier graded attempts', async ({ page }) => {
  await initBasicCourse({ page, topicMarkdown: markdown });
  await page.context().route(/.*supabase.co\/rest\/v1\/progress(\?.+)?/, async (route: any) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || !(url.searchParams.get('interactionId') || '').includes(interactionId)) {
      await route.fallback();
      return;
    }
    const row = (id: string, createdAt: string, details: any) => ({ id, createdAt, interactionId, type: 'quizSubmit', details: { type: 'github-questions', url: 'https://github.com/learner/chess', commitSha: SHA, ...details } });
    await route.fulfill({
      json: [
        row('r3', '2026-01-03T10:00:00Z', { state: 'answering', attempt: 3, percentCorrect: 80, questions: [{ question: 'Newest question?' }], questionsToken: 't' }),
        row('r2', '2026-01-02T10:00:00Z', { state: 'graded', attempt: 2, percentCorrect: 80, feedback: '#### Summary\nSecond attempt report.' }),
        row('r1', '2026-01-01T10:00:00Z', { state: 'graded', attempt: 1, percentCorrect: 40, feedback: '#### Summary\nFirst attempt report.' }),
      ],
      headers: { 'content-range': '0-2/3' },
    });
  });
  await navigateToCourse(page);
  await page.getByText('topic 1').click();

  const card = page.locator(`[data-plugin-masteryls-id="${interactionId}"]`);
  // While a new attempt is being answered, the latest graded report is still available.
  const attempt = card.getByRole('combobox', { name: 'Attempt' });
  await expect(attempt).toBeVisible();
  await expect(attempt.locator('option')).toHaveCount(2);
  await expect(attempt.locator('option').first()).toContainText('Attempt 2');
  await expect(attempt.locator('option').first()).toContainText('(latest)');
  await expect(card.getByText('Second attempt report.')).toBeVisible();

  await attempt.selectOption({ index: 1 });
  await expect(card.getByText('First attempt report.')).toBeVisible();
  await expect(card.getByText('An earlier attempt. Your score is from the latest.')).toBeVisible();
  await attempt.selectOption({ index: 0 });
  await expect(card.getByText('Second attempt report.')).toBeVisible();
});
