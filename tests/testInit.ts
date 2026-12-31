import { expect } from 'playwright-test-coverage';

const users = [
  {
    id: '15cb92ef-d2d0-4080-8770-999516448960',
    name: 'Bud',
    email: 'bud@cow.com',
    settings: {
      language: 'en',
    },
  },
  {
    id: 'afcfefde-6cab-4d49-bdf8-375972c6de3e',
    name: 'Sally',
    email: 'sally@bud.com',
    settings: {
      language: 'en',
    },
  },
];

const catalog = [
  {
    id: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    name: 'rocksci',
    title: 'Rocket Science',
    description: 'This course provides you with the experience and skills necessary to deploy, manage, and ensure the quality of a modern software application. This includes automated testing at all levels, continuous integration and deployment pipelines, application monitoring, failure detection, alerting, and elastic application scaling.',
    settings: {
      state: 'published',
    },
    gitHub: {
      account: 'ghAccount',
      repository: 'ghRepo',
    },
  },
  {
    id: '8817e5a2-025e-467b-95cf-3afcf90f4cf0',
    name: 'cs240',
    title: 'Software construction',
    description: 'Advanced Software Construction provides you with the experience and skills necessary to use a modern programming language in an advanced development environment to design, test, and build a large multi-user application. Your application will have a client frontend program that communicates, over the network, with a centralized backend server.',
    gitHub: {
      account: 'softwareconstruction240',
      repository: 'softwareconstruction',
    },
  },
  {
    id: 'e453da9a-b61d-45fa-894e-de4f221462a8',
    name: 'cs260',
    title: 'Web Programming',
    description: 'Web programming gives you practical experience with important aspects of computer science. This includes distributed systems, security, concurrency, networking, caching, data structures, databases, asynchronous execution, protocols, and efficiency.',
    gitHub: {
      account: 'webprogramming260',
      repository: '.github',
    },
  },
];

const courseJson = {
  title: 'Rocket Science',
  schedule: {
    id: 'a7db85a9-da40-4623-bce2-b99162b416f9',
    files: [{ id: 'default', title: 'Schedule', path: 'schedule/schedule.md', default: true, state: 'published' }],
  },
  syllabus: 'instruction/syllabus/syllabus.md',
  links: {
    canvas: 'https://byu.instructure.com/courses/31151',
    chat: 'https://discord.com/channels/748656649287368704',
  },
  modules: [
    {
      title: 'Module 1',
      topics: [
        { id: '2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e', title: 'Home', path: 'README.md' },
        { id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f', title: 'topic 1', type: 'instruction', path: 'something/more/topic1.md' },
        { id: '564d5e6f-9999-9c0d-1e2f-ffff5c6d7777', title: 'exam', type: 'exam', path: 'something/exam.md' },
      ],
    },
    {
      title: 'Module 2',
      topics: [
        { id: '5e6f7a8b-9c0d-1e2f-3a4b-5c6d7e8f9a0b', title: 'topic 2', path: 'something/more/topic2.md' },
        { id: '6f7a8b9c-0d1e-2f3a-4b5c-6d7e8f9a0b1c', title: 'topic 3', type: 'embedded', path: 'https://www.youtube.com/embed/HXNx_Gp0jyM' },
      ],
    },
  ],
};

const topicFiles = [
  {
    name: 'README.md',
    path: 'README.md',
    sha: 'cd54f565190cb64e5b8fb63d05df57b975997385',
    size: 2691,
    url: 'https://api.github.com/repos/ghAccount/ghRepo/contents/README.md?ref=main',
    html_url: 'https://github.com/ghAccount/ghRepo/blob/main/README.md',
    git_url: 'https://api.github.com/repos/ghAccount/ghRepo/git/blobs/cd54f565190cb64e5b8fb63d05df57b975997385',
    download_url: 'https://raw.githubusercontent.com/ghAccount/ghRepo/main/README.md',
    type: 'file',
    _links: {
      self: 'https://api.github.com/repos/ghAccount/ghRepo/contents/README.md?ref=main',
      git: 'https://api.github.com/repos/ghAccount/ghRepo/git/blobs/cd54f565190cb64e5b8fb63d05df57b975997385',
      html: 'https://github.com/ghAccount/ghRepo/blob/main/README.md',
    },
  },
  {
    name: 'testImage.png',
    path: 'testImage.png',
    sha: 'e9d693e97087e22e0c4d4dde4123287d457e25e8',
    size: 16355,
    url: 'https://api.github.com/repos/ghAccount/ghRepo/contents/testImage.png?ref=main',
    html_url: 'https://github.com/ghAccount/ghRepo/blob/main/testImage.png',
    git_url: 'https://api.github.com/repos/ghAccount/ghRepo/git/blobs/e9d693e97087e22e0c4d4dde4123287d457e25e8',
    download_url: 'https://raw.githubusercontent.com/ghAccount/ghRepo/main/testImage.png',
    type: 'file',
    _links: {
      self: 'https://api.github.com/repos/ghAccount/ghRepo/contents/testImage.png?ref=main',
      git: 'https://api.github.com/repos/ghAccount/ghRepo/git/blobs/e9d693e97087e22e0c4d4dde4123287d457e25e8',
      html: 'https://github.com/ghAccount/ghRepo/blob/main/testImage.png',
    },
  },
];

const topicCommits = [
  {
    sha: '1111111111111111111111111111111111111111',
    html_url: 'https://github.com/ghAccount/ghRepo/commit/1111111',
    commit: {
      author: {
        name: 'Bud',
        date: '2025-12-01T10:00:00Z',
      },
      message: 'Initial topic commit',
    },
  },
  {
    sha: '2222222222222222222222222222222222222222',
    html_url: 'https://github.com/ghAccount/ghRepo/commit/2222222',
    commit: {
      author: {
        name: 'Sally',
        date: '2025-12-02T11:30:00Z',
      },
      message: 'Improve topic wording',
    },
  },
];

const defaultTopicMarkdown = `
# Home

markdown!

## Lists

* Item 1
1. Item 2


## Emoji

:smile: :rocket: :tada: :+1:

## Alert

> [!NOTE]
> This is a note.

> [!TIP]
> This is a tip.

> [!CAUTION]
> This is a caution.

> [!WARNING]
> This is a warning.

> [!IMPORTANT]
>
> This is an important.


## Blockquote

> This is a blockquote.

## Horizontal Rule

---

## Mermaid Diagram

\`\`\`mermaid
graph TD;
  A[Start] --> B{Is it working?};
  B -- Yes --> C[Great!];
\`\`\`

# Images

![Stock Photo](https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=100)

![relative image](path/relative.svg)
`;

const progress = [
  {
    id: 'baae3d83-0859-4e13-ad9b-6310f272ce95',
    createdAt: '2025-12-05T10:00:00',
    userId: '158e4c68-732a-4e8c-ae3e-bf06ee1cec6f',
    enrollmentId: 'd5384777-4137-41fa-bfb6-bfdb9f4c7aa3',
    interactionId: null,
    duration: 0,
    type: 'userLogin',
    details: {
      method: 'inApp',
    },
    catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    topicId: 'b6c7df2a-699f-43a8-8508-08630dcc5cc6',
  },
  {
    id: '0546cf7c-697b-4bc5-b98d-f409d78ec550',
    createdAt: '2025-12-05T10:10:00',
    userId: '158e4c68-732a-4e8c-ae3e-bf06ee1cec6f',
    enrollmentId: null,
    interactionId: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f',
    duration: 6,
    type: 'instructionView',
    details: {},
    catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    topicId: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f',
  },
  {
    id: 'c1d243cc-3384-4f74-8319-65f6e9281481',
    createdAt: '2025-12-05T10:11:00',
    userId: '158e4c68-732a-4e8c-ae3e-bf06ee1cec6f',
    enrollmentId: 'bea019b9-46b4-4593-9dcd-0db2e87cbb90',
    interactionId: 'b6c7df2a-699f-43a8-8508-08630dcc5cc6',
    duration: 15,
    type: 'instructionView',
    details: {},
    catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    topicId: 'b6c7df2a-699f-43a8-8508-08630dcc5cc6',
  },
  {
    id: '42b0d4e3-d558-48aa-836b-034260571c1e',
    createdAt: '2025-12-05T10:12:00',
    userId: '158e4c68-732a-4e8c-ae3e-bf06ee1cec6f',
    enrollmentId: 'bea019b9-46b4-4593-9dcd-0db2e87cbb90',
    interactionId: 'a3b2a9f8-25e3-4ca4-8cca-42f3eb20537d',
    duration: 0,
    type: 'quizSubmit',
    details: {
      type: 'multiple-choice',
      correct: [2],
      feedback: 'Great job! You correctly identified "The right answer" as the correct choice.\n\nKeep up the great work! You\'re on the right track.',
      selected: [2],
      percentCorrect: 100,
    },
    catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    topicId: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f',
  },
  {
    id: '8373eef7-eb64-4eed-bf4d-cc600df9148c',
    createdAt: '2025-12-05T10:13:00',
    userId: '158e4c68-732a-4e8c-ae3e-bf06ee1cec6f',
    enrollmentId: 'bea019b9-46b4-4593-9dcd-0db2e87cbb90',
    interactionId: 'b6c7df2a-699f-43a8-8508-08630dcc5cc6',
    duration: 4175,
    type: 'instructionView',
    details: {},
    catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    topicId: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f',
  },
  {
    id: '8373eef7-eb64-4eed-bf4d-cc600df9148c',
    createdAt: '2025-12-05T10:13:00',
    userId: '158e4c68-732a-4e8c-ae3e-bf06ee1cec6f',
    enrollmentId: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5',
    interactionId: null,
    duration: 0,
    type: 'note',
    details: { type: 'note', content: 'there should be a note that appears on the TOC', section: 'Outcomes' },
    catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
    topicId: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f',
  },
];

const supabaseAuthTokenResponse = {
  access_token: 'eyJhbGce1iJIUzI1NiIsImtpZCI6IjZoWjRjczBYNDFhcB2OaGoiLCJ0eXAiOiJKV1QifQ.eyJpc3MiOiJodHRwczovL3ZsY3NhdnRmanl2eXByeWpmd2lzLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiJjZmNmZWZkZS02Y2FiLTRkMTktYmRmOC0zNzU5NzJjNmRlM2UiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzY0OTYzMzc0LCJpYXQiOjE3NjQ5NTk3NzQsImVtYWlsIjoidGVzdEB0ZXN0LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWwiOiJ0ZXN0QHRlc3QuY29tIiwiZW1haWxfdmVyaWZpZWQiOnRydWUsInBob25lX3ZlcmlmaWVkIjpmYWxzZSwic3ViIjoiY2ZjZmVmZGUtNmNhYi00ZDE5LWJkZjgtMzc1OTcyYzZkZTNlIn0sInJvbGUiOiJhdXRoZW50aWNhdGVkIiwiYWFsIjoiYWFsMSIsImFtciI6W3sibWV0aG9kIjoicGFzc3dvcmQiLCJ0aW1lc3RhbXAiOjE3NjQ5NTk3NzR9XSwic2Vzc2lvbl9pZCI6Ijc0ZDY4NmU4LTAxZDYtNGQyNS05NDFkLWQ2Y2I0MDJmNmVhMiIsImlzX2Fub255bW91cyI6ZmFsc2V9.IhIVaQtdMUrLn5brBPAM9DvGfna-F5MDe2KLifjGuhI',
  token_type: 'bearer',
  expires_in: 360000,
  refresh_token: 'gvk2nv5a3qf6',
  user: {
    id: 'cfcfefde-6cab-4d19-bdf8-375972c6de3e',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'bud@cow.com',
    email_confirmed_at: '2025-12-05T18:36:14.729328472Z',
    phone: '',
    last_sign_in_at: '2025-12-05T18:36:14.745357585Z',
    app_metadata: {
      provider: 'email',
      providers: ['email'],
    },
    user_metadata: {
      email: 'bud@cow.com',
      email_verified: true,
      phone_verified: false,
      sub: 'cfcfefde-6cab-4d19-bdf8-375972c6de3e',
    },
    identities: [
      {
        identity_id: 'dfe107de-6dbe-4188-810c-7676e493937d',
        id: 'cfcfefde-6cab-4d19-bdf8-375972c6de3e',
        user_id: 'cfcfefde-6cab-4d19-bdf8-375972c6de3e',
        identity_data: {
          email: 'bud@cow.com',
          email_verified: true,
          phone_verified: false,
          sub: 'cfcfefde-6cab-4d19-bdf8-375972c6de3e',
        },
        provider: 'email',
        last_sign_in_at: '2025-12-05T18:36:14.69506583Z',
        created_at: '2025-12-05T18:36:14.695757Z',
        updated_at: '2025-12-05T18:36:14.695757Z',
        email: 'bud@cow.com',
      },
    ],
    created_at: '2025-12-05T18:36:14.648528Z',
    updated_at: '2025-12-05T18:36:14.797412Z',
    is_anonymous: false,
  },
};

async function blockExternalProviders(page: any) {
  const context = page.context();

  await context.route(/https:\/\/api\.github\.com\/.*/, async (route) => {
    throw new Error(`Unmocked GitHub endpoint requested: [${route.request().method()}] ${route.request().url()} ${route.request().postData() ? ` with body: ${route.request().postData()}` : ''}`);
  });

  await context.route(/https:\/\/raw\.githubusercontent\.com\/.*/, async (route) => {
    throw new Error(`Unmocked raw GitHub endpoint requested: [${route.request().method()}] ${route.request().url()} ${route.request().postData() ? ` with body: ${route.request().postData()}` : ''}`);
  });

  await context.route(/.*supabase\.co\/.*/, async (route) => {
    throw new Error(`Unmocked Supabase endpoint requested: [${route.request().method()}] ${route.request().url()} ${route.request().postData() ? ` with body: ${route.request().postData()}` : ''}`);
  });

  // Client observability is enabled in the CI build, so the app POSTs fire-and-forget metric/log
  // batches to the telemetry/logpush edge functions. Absorb them so they don't trip the unmocked
  // Supabase guard above. (Registered after the catch-all, so it takes precedence for these URLs.)
  await context.route(/.*supabase\.co\/functions\/v1\/(telemetry|logpush)(\?.+)?$/, async (route) => {
    await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await context.route(/https:\/\/[^/]*instructure\.com\/.*/, async (route) => {
    throw new Error(`Unmocked Canvas endpoint requested: [${route.request().method()}] ${route.request().url()} ${route.request().postData() ? ` with body: ${route.request().postData()}` : ''}`);
  });

  await context.route(/https:\/\/generativelanguage\.googleapis\.com\/.*/, async (route) => {
    throw new Error(`Unmocked Gemini endpoint requested: [${route.request().method()}] ${route.request().url()} ${route.request().postData() ? ` with body: ${route.request().postData()}` : ''}`);
  });
}

async function initBasicCourse({ page, topicMarkdown = defaultTopicMarkdown, courseJsonOverride, catalogSettingsOverride, searchTopicsResults, searchTopicsError = false }: { page: any; topicMarkdown?: string; courseJsonOverride?: any; catalogSettingsOverride?: any; searchTopicsResults?: any[]; searchTopicsError?: boolean }) {
  const context = page.context();
  const resolvedCourseJson = courseJsonOverride ? { ...courseJson, ...courseJsonOverride } : courseJson;
  const progressData = progress.map((entry) => ({ ...entry, details: entry.details ? { ...entry.details } : entry.details }));
  const resolvedSearchTopicsResults = searchTopicsResults || [
    {
      id: '3c4d5e6f-7a8b-9c0d-1e2f-3a4b5c6d7e8f',
      headline: 'Result for <mark>topic</mark> ... Another <mark>topic</mark> mention',
    },
  ];

  await blockExternalProviders(page);

  // Supabase - Catalog table access
  await context.route(/.*supabase.co\/rest\/v1\/catalog(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'GET':
        await route.fulfill({
          json: catalogSettingsOverride ? catalog.map((entry, index) => (index === 0 ? { ...entry, settings: { ...entry.settings, ...catalogSettingsOverride } } : entry)) : catalog,
        });
        break;
      case 'POST':
        const postData = route.request().postDataJSON();
        const responseJson = Array.isArray(postData) ? postData[0] : postData;
        responseJson.id = '6660aaa7-0ff3-4267-b25e-4a7c3c99999';
        await route.fulfill({ status: 201, json: responseJson });
        break;
    }
  });

  // Supabase - user table access
  await context.route(/.*supabase.co\/rest\/v1\/user(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        await route.fulfill({ status: 201 });
        break;
      case 'GET':
        let json: any = users;
        if (route.request().url().includes('id=eq.')) {
          json = users[0];
        }
        await route.fulfill({
          json,
        });
        break;
    }
  });

  // Supabase - role table access
  await context.route(/.*supabase.co\/rest\/v1\/role(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        const responseJson = route.request().postDataJSON();
        responseJson.id = 'aaa0aaa7-0ff3-4267-b25e-4a7c3cfffff';
        await route.fulfill({ status: 201, json: responseJson });
        break;
      case 'GET':
        await route.fulfill({
          json: [
            {
              user: '15cb92ef-d2d0-4080-8770-999516448960',
              right: 'root',
              settings: {},
            },
            {
              user: '15cb92ef-d2d0-4080-8770-999516448960',
              right: 'editor',
              object: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
              settings: {
                gitHubToken: 'yyyy',
              },
            },
          ],
        });
        break;
    }
  });

  // Supabase - Enrollment table access
  await context.route(/.*supabase.co\/rest\/v1\/enrollment(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        await route.fulfill({
          status: 201,
          json: {
            id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5',
            catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
            learnerId: '15cb92ef-d2d0-4080-8770-999516448960',
            settings: {},
            progress: {
              mastery: 0,
            },
          },
        });
        return;
      case 'GET':
        await route.fulfill({
          json: [
            {
              id: '50a0dcd2-2b5a-4c4a-b5c3-0751c874d6f5',
              catalogId: '14602d77-0ff3-4267-b25e-4a7c3c47848b',
              learnerId: '15cb92ef-d2d0-4080-8770-999516448960',
              settings: {},
              progress: {
                mastery: 0,
              },
            },
          ],
        });
        return;
      case 'DELETE':
        await route.fulfill({ status: 204 });
        return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - Term / Schedule / Section tables (Term/Schedule/Section model). Default to empty so
  // course loads resolve without hitting the throwing catch-all; specific tests override as needed.
  await context.route(/.*supabase.co\/rest\/v1\/term(\?.+)?/, async (route) => {
    await route.fulfill({ json: [] });
  });
  await context.route(/.*supabase.co\/rest\/v1\/schedule(\?.+)?/, async (route) => {
    await route.fulfill({ json: [] });
  });
  await context.route(/.*supabase.co\/rest\/v1\/section(\?.+)?/, async (route) => {
    await route.fulfill({ json: [] });
  });
  // Dashboard cards fetch each enrollment's latest learner pulse; default to none so the fetch
  // resolves without the throwing catch-all. Specific tests override to exercise the pulse summary.
  await context.route(/.*supabase.co\/rest\/v1\/pulse(\?.+)?/, async (route) => {
    await route.fulfill({ json: [] });
  });

  // Supabase - Gemini function access
  await context.route(/.*supabase.co\/functions\/v1\/gemini(\?.+)?/, async (route) => {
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
                      text: 'Fantastic job on this question! You correctly selected the right answer.',
                    },
                  ],
                  role: 'model',
                },
                finishReason: 'STOP',
                index: 0,
              },
            ],
            usageMetadata: {
              promptTokenCount: 245,
              candidatesTokenCount: 56,
              totalTokenCount: 863,
              promptTokensDetails: [
                {
                  modality: 'TEXT',
                  tokenCount: 245,
                },
              ],
              thoughtsTokenCount: 562,
            },
            modelVersion: 'gemini-2.5-flash',
            responseId: 'Rt1GaZm-Ns6sjMcPrMj-mAk',
          },
        });
        return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - GitHub snapshot resolver function access
  await context.route(/.*supabase.co\/functions\/v1\/githubsnapshot(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'OPTIONS':
        await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
        return;
      case 'POST':
        await route.fulfill({
          status: 200,
          json: { sha: '0123456789abcdef0123456789abcdef01234567' },
        });
        return;
    }

    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - Refresh token
  await context.route(/.*supabase.co\/auth\/v1\/token(\?.+)?/, async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        json: supabaseAuthTokenResponse,
      });
      return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - Sign up
  await context.route('**/auth/v1/signup', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        json: supabaseAuthTokenResponse,
      });
      return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - One time password
  await context.route('**/auth/v1/otp', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ json: {} });
      return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - Verify one time password
  await context.route('**/auth/v1/verify', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        json: supabaseAuthTokenResponse,
      });
      return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - Storage (submissions bucket)
  await context.route(/.*supabase\.co\/storage\/v1\/.*/, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const pathname = url.pathname;
    if (pathname.includes('/object/list/')) {
      await route.fulfill({ status: 200, json: [] });
      return;
    }
    if (pathname.includes('/object/sign/')) {
      await route.fulfill({ status: 200, json: { signedURL: 'https://example.invalid/signed-url' } });
      return;
    }
    if (method === 'DELETE' && pathname.includes('/object/')) {
      await route.fulfill({ status: 200, json: [] });
      return;
    }
    if (method === 'POST' && pathname.includes('/object/')) {
      await route.fulfill({ status: 200, json: { Key: 'ok' } });
      return;
    }
    await route.fulfill({ status: 200, json: {} });
  });

  // Supabase - Progress
  // Tracks accumulated enrollment progress across calls, mirroring the server-side
  // read-modify-write behaviour of the record_progress_event SQL function.
  const enrollmentProgressCache: Record<string, any> = { mastery: 0 };
  await context.route(/.*supabase.co\/functions\/v1\/progressrecord(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'OPTIONS':
        await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
        return;
      case 'POST':
        {
          const body = route.request().postDataJSON();
          const saved = body.insertProgress === false
            ? null
            : {
                id: `progress-${progressData.length + 1}`,
                createdAt: new Date().toISOString(),
                userId: '15cb92ef-d2d0-4080-8770-999516448960',
                catalogId: body.catalogId,
                enrollmentId: body.enrollmentId,
                topicId: body.topicId,
                interactionId: body.interactionId,
                type: body.type,
                duration: body.duration,
                details: body.details || {},
              };
          if (saved) {
            progressData.push(saved);
          }
          const cacheUpdate = body.cacheUpdate || {};
          enrollmentProgressCache.lastActivityAt = new Date().toISOString();
          if (body.topicId && cacheUpdate.touchTopic !== false) {
            const entry: Record<string, any> = enrollmentProgressCache[body.topicId] || { scores: {} };
            if (Number(cacheUpdate.timeSpentDelta) > 0) {
              entry.timeSpent = (entry.timeSpent || 0) + Number(cacheUpdate.timeSpentDelta);
            }
            if (cacheUpdate.score?.interactionId) {
              entry.scores = { ...(entry.scores || {}), [cacheUpdate.score.interactionId]: Number(cacheUpdate.score.percentCorrect ?? 100) };
            }
            if (cacheUpdate.touchTopicActivity) {
              entry.lastInteractionAt = new Date().toISOString();
            }
            enrollmentProgressCache[body.topicId] = entry;
          }
          await route.fulfill({
            status: 200,
            json: {
              progress: saved,
              enrollment: {
                id: body.enrollmentId,
                catalogId: body.catalogId,
                learnerId: '15cb92ef-d2d0-4080-8770-999516448960',
                settings: {},
                progress: { ...enrollmentProgressCache },
              },
            },
          });
        }
        return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  await context.route(/.*supabase.co\/rest\/v1\/progress(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        {
          const postData = route.request().postDataJSON();
          const inserted = Array.isArray(postData) ? postData[0] : postData;
          const saved = {
            id: `progress-${progressData.length + 1}`,
            createdAt: new Date().toISOString(),
            ...inserted,
          };
          progressData.push(saved);
          await route.fulfill({
            status: 200,
            json: saved,
          });
        }
        return;
      case 'GET':
        {
          let json: any = progressData;
          const requestUrl = new URL(route.request().url());
          const typeFilter = requestUrl.searchParams.get('type');
          const topicFilter = requestUrl.searchParams.get('topicId');
          const enrollmentFilter = requestUrl.searchParams.get('enrollmentId');
          const interactionFilter = requestUrl.searchParams.get('interactionId');

          const eqMatch = typeFilter?.match(/^eq\.(.+)$/);
          const inMatch = typeFilter?.match(/^in\.\((.+)\)$/);

          if (eqMatch) {
            const viewType = eqMatch[1];
            json = json.filter((p) => p.type === viewType);
          } else if (inMatch) {
            const viewTypes = inMatch[1]
              .split(',')
              .map((t) => t.trim().replace(/^"|"$/g, ''))
              .filter(Boolean);
            json = json.filter((p) => viewTypes.includes(p.type));
          }

          const topicMatch = topicFilter?.match(/^eq\.(.+)$/);
          if (topicMatch) {
            json = json.filter((p) => p.topicId === decodeURIComponent(topicMatch[1]));
          }

          const enrollmentMatch = enrollmentFilter?.match(/^eq\.(.+)$/);
          if (enrollmentMatch) {
            json = json.filter((p) => p.enrollmentId === decodeURIComponent(enrollmentMatch[1]));
          }

          const interactionMatch = interactionFilter?.match(/^eq\.(.+)$/);
          if (interactionMatch) {
            json = json.filter((p) => p.interactionId === decodeURIComponent(interactionMatch[1]));
          }

          await route.fulfill({
            status: 200,
            json,
            headers: {
              'content-range': `0-${Math.max(json.length - 1, 0)}/${json.length}`,
            },
          });
        }
        return;
      case 'DELETE':
        {
          const requestUrl = new URL(route.request().url());
          const idMatch = requestUrl.searchParams.get('id')?.match(/^eq\.(.+)$/);
          if (idMatch) {
            const id = decodeURIComponent(idMatch[1]);
            const idx = progressData.findIndex((p) => p.id === id);
            if (idx !== -1) progressData.splice(idx, 1);
          }
          await route.fulfill({ status: 204 });
        }
        return;
    }
    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - Topic search RPC
  await context.route(/.*supabase.co\/rest\/v1\/rpc\/search_topics(\?.+)?/, async (route) => {
    if (route.request().method() === 'POST') {
      if (searchTopicsError) {
        await route.fulfill({
          status: 500,
          json: { message: 'search failed' },
        });
        return;
      }

      await route.fulfill({
        status: 200,
        json: resolvedSearchTopicsResults,
      });
      return;
    }

    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // Supabase - topic table (indexing)
  await context.route(/.*supabase.co\/rest\/v1\/topic(\?.+)?/, async (route) => {
    switch (route.request().method()) {
      case 'POST':
        await route.fulfill({
          status: 201,
          json: [],
        });
        return;
    }

    throw new Error(`Unmocked endpoint requested: ${route.request().url()} ${route.request().method()}`);
  });

  // GitHub - API request for to list contents of a directory
  await context.route('https://api.github.com/**/contents', async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({ json: topicFiles });
  });

  // GitHub - request for README.md file. The editor loads the latest content via the Contents API
  // (getGitHubFileAtHead), so the GET returns the file's base64 content + blob sha like GitHub does.
  await context.route('https://api.github.com/**/contents/README.md', async (route) => {
    switch (route.request().method()) {
      case 'PUT':
        await route.fulfill({ status: 201, json: { commit: { sha: 'fakecommitsha123' }, content: { sha: 'fakeblobsha123' } } });
        break;
      case 'GET':
        await route.fulfill({ json: { ...topicFiles[0], content: Buffer.from(topicMarkdown).toString('base64'), encoding: 'base64' } });
        break;
    }
  });

  // GitHub - request for testImage.png file
  await context.route('https://api.github.com/**/contents/testImage.png', async (route) => {
    switch (route.request().method()) {
      case 'GET':
        await route.fulfill({ json: topicFiles[1] });
        break;
      case 'DELETE':
        await route.fulfill({ status: 200, json: { commit: { sha: 'fakecommitsha123' } } });
        break;
    }
  });

  // GitHub - request for course.json
  await context.route('https://api.github.com/**/contents/course.json', async (route) => {
    switch (route.request().method()) {
      case 'PUT':
        await route.fulfill({ status: 201, json: { commit: { sha: 'fakecommitsha123' } } });
        break;
      case 'GET':
        await route.fulfill({ json: resolvedCourseJson });
        break;
    }
  });

  // GitHub - API request for commit history on a file
  await context.route(/https:\/\/api\.github\.com\/.*\/commits\?.*/, async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({ json: topicCommits });
  });

  // GitHub - Get a specific topic SVG file
  await context.route('https://raw.githubusercontent.com/**/path/relative.svg', async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({
      body: '<svg width="100" height="100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="blue"/></svg>',
      contentType: 'image/svg+xml',
    });
  });

  // GitHub - Get any raw image file referenced by markdown content.
  await context.route(/https:\/\/raw\.githubusercontent\.com\/.*\.(png|jpg|jpeg|gif|webp|avif)(\?.*)?$/i, async (route) => {
    expect(route.request().method()).toBe('GET');

    const transparentPng1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5fNzsAAAAASUVORK5CYII=', 'base64');
    await route.fulfill({
      body: transparentPng1x1,
      contentType: 'image/png',
    });
  });

  // GitHub - Get the course description file
  await context.route('https://raw.githubusercontent.com/**/course.json', async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({ json: resolvedCourseJson });
  });

  // GitHub - Get any markdown file
  await context.route('https://raw.githubusercontent.com/**/*.md', async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({
      body: topicMarkdown,
      contentType: 'text/plain; charset=utf-8',
    });
  });

  // Google Gemini API - generateContent
  await context.route('https://generativelanguage.googleapis.com/**/*:generateContent', async (route) => {
    expect(route.request().method()).toBe('POST');
    await route.fulfill({
      status: 200,
      json: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'Great job! You correctly identified "The right answer" as the correct choice.\n\nKeep up the great work! You\'re on the right track.\n',
                },
              ],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
        modelVersion: 'gemini-2.0-flash',
        responseId: '5kUzaZSOGtmnmtkPkLLpkA4',
      },
    });
  });
}

async function navigateToDashboard(page: any) {
  await page.goto('http://localhost:5173/');

  await _register(page);
}

async function navigateToProgress(page: any) {
  await page.goto('http://localhost:5173/');

  await _register(page);

  await page.getByRole('button', { name: 'User Menu' }).click();
  await page.getByRole('button', { name: 'Activity' }).click();
}

async function navigateToCourse(page: any) {
  await page.goto('http://localhost:5173/');

  await _register(page);

  // Open the course. The enrolled card's link wraps the title only (courseCard.jsx stretched-link),
  // so its accessible name is the course title, not the whole-card text.
  await page.getByRole('link', { name: 'Rocket Science' }).click();
}

async function navigateToCourseNoLogin(page: any) {
  // A logged-out visitor opening a course directly by URL. The public browse list at
  // /demo-courses only lists courses marked settings.public; these tests use the default
  // (non-public) catalog fixture, so they reach the classroom by URL the way a crawler or a
  // shared link would, rather than through the filtered browse list (that filtering has its
  // own coverage in startAbout.spec.ts). The id is the default `catalog` fixture's id.
  await page.goto('http://localhost:5173/course/14602d77-0ff3-4267-b25e-4a7c3c47848b');
}

async function register(page: any) {
  await page.goto('http://localhost:5173/');
  await _register(page);
}

async function _register(page: any) {
  await page.getByRole('button', { name: "Don't have an account? Create" }).click();
  await page.getByRole('textbox', { name: 'Given name' }).fill('Bud');
  await page.getByRole('textbox', { name: 'Last name' }).fill('Cow');
  await page.getByRole('textbox', { name: 'Email' }).fill('bud@byu.edu');
  await page.getByRole('button', { name: 'Send Code' }).click();

  await page.getByRole('textbox', { name: 'One-time code' }).fill('123456');
  await page.getByRole('button', { name: 'Verify' }).click();
  await page.getByRole('link', { name: 'Rocket Science' }).isVisible();
}

export { courseJson, initBasicCourse, navigateToDashboard, navigateToCourse, navigateToCourseNoLogin, navigateToProgress, register };

// In-memory stand-in for the `dra-state` storage bucket so interview/DRA state survives the
// component remounting (leaving the topic and coming back), like the real bucket does.
// `failReads` makes every read fail with a server error instead of "not found". Uploads can be made
// to fail like a dropped connection: set `store.offline = true` (every upload fails) or
// `store.failNextUploads = n` (the next n upload attempts fail). Every index written
// (interview.json / scenarios.json) is checked against the item files already stored; any id
// it lists without a file is recorded in `store.danglingIndexEntries`.
export function installTopicStateStore(page: any, { failReads = false } = {}) {
  const store = {
    files: new Map<string, string>(),
    uploads: [] as string[],
    failedUploads: [] as string[],
    danglingIndexEntries: [] as string[],
    offline: false,
    failNextUploads: 0,
  };
  page.context().route(/.*supabase\.co\/storage\/v1\/object\/(authenticated\/)?dra-state\/.*/, async (route: any) => {
    const request = route.request();
    const key = new URL(request.url()).pathname.replace(/^.*\/dra-state\//, '');
    if (request.method() === 'GET') {
      if (failReads) {
        await route.fulfill({ status: 500, json: { statusCode: '500', error: 'internal', message: 'Internal Server Error' } });
      } else if (store.files.has(key)) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: store.files.get(key) });
      } else {
        await route.fulfill({ status: 400, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } });
      }
      return;
    }
    if (request.method() === 'POST' || request.method() === 'PUT') {
      if (store.offline || store.failNextUploads > 0) {
        if (store.failNextUploads > 0) store.failNextUploads -= 1;
        store.failedUploads.push(key);
        await route.abort('internetdisconnected');
        return;
      }
      // supabase-js sends a Blob upload as multipart form data; keep just the JSON part.
      const raw = request.postDataBuffer()?.toString('utf8') || '';
      const body = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
      const dir = key.slice(0, key.lastIndexOf('/') + 1);
      const index = key.endsWith('/interview.json') ? { prefix: 'interview-run', ids: (j: any) => [...(j.practiceRunIds || []), j.finalRunId] }
        : key.endsWith('/scenarios.json') ? { prefix: 'scenario', ids: (j: any) => [...(j.practiceScenarioIds || []), j.finalScenarioId] }
          : null;
      if (index) {
        for (const id of index.ids(JSON.parse(body)).filter(Boolean)) {
          if (!store.files.has(`${dir}${index.prefix}-${id}.json`)) store.danglingIndexEntries.push(`${key} -> ${id}`);
        }
      }
      store.files.set(key, body);
      store.uploads.push(key);
      await route.fulfill({ status: 200, json: { Key: key } });
      return;
    }
    await route.fallback();
  });
  return store;
}
