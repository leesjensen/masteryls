import test from 'node:test';
import assert from 'node:assert/strict';
import { createUrlValidatorHandler, extractReadableText, truncateAtBoundary } from './handler.js';

function createMockSupabase({ user }) {
  return {
    auth: {
      async getUser() {
        return { data: { user }, error: null };
      },
    },
  };
}

function makeRequest(body, auth = 'Bearer token') {
  return new Request('https://local/functions/v1/urlvalidator', {
    method: 'POST',
    headers: auth ? { Authorization: auth, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('urlvalidator returns success when fetch responds ok', async () => {
  const handler = createUrlValidatorHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'u1', email: 'u1@test.com' } }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' })[key],
    fetchFn: async () => new Response('ok', { status: 200 }),
  });

  const response = await handler(makeRequest({ url: 'https://example.com' }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.status, 200);
});

test('urlvalidator can return fetched content excerpt when requested', async () => {
  const handler = createUrlValidatorHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'u5', email: 'u5@test.com' } }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' })[key],
    fetchFn: async () =>
      new Response('<html><head><title>Example Page</title></head><body><h1>Hello</h1><p>World</p></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
  });

  const response = await handler(makeRequest({ url: 'https://example.com', includeContent: true, maxChars: 200 }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.title, 'Example Page');
  assert.match(String(body.contentExcerpt), /Hello/);
  assert.match(String(body.contentExcerpt), /World/);
});

test('urlvalidator returns non-ok with status for HTTP errors', async () => {
  const handler = createUrlValidatorHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'u2', email: 'u2@test.com' } }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' })[key],
    fetchFn: async () => new Response('missing', { status: 404, statusText: 'Not Found' }),
  });

  const response = await handler(makeRequest({ url: 'https://example.com/missing' }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, 404);
});

test('urlvalidator rejects blocked local hosts', async () => {
  const handler = createUrlValidatorHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'u3', email: 'u3@test.com' } }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' })[key],
    fetchFn: async () => new Response('ok', { status: 200 }),
  });

  const response = await handler(makeRequest({ url: 'http://localhost:3000' }));
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.match(body.error, /not allowed/i);
});

test('urlvalidator reports fetch exception as validation error payload', async () => {
  const handler = createUrlValidatorHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'u4', email: 'u4@test.com' } }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' })[key],
    fetchFn: async () => {
      throw new Error('network down');
    },
  });

  const response = await handler(makeRequest({ url: 'https://example.com' }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.match(body.error, /unable to validate|timed out/i);
});

function contentHandler(body, contentType) {
  return createUrlValidatorHandler({
    createSupabaseClientFromAuthHeader: () => createMockSupabase({ user: { id: 'u6', email: 'u6@test.com' } }),
    getEnv: (key) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' })[key],
    fetchFn: async () => new Response(body, { status: 200, headers: { 'content-type': contentType } }),
  });
}

test('urlvalidator reports truncation and the full cleaned length for long pages', async () => {
  const words = Array.from({ length: 1000 }, (_, i) => `word${i}`).join(' ');
  const response = await contentHandler(words, 'text/plain')(makeRequest({ url: 'https://example.com', includeContent: true, maxChars: 1000 }));
  const body = await response.json();
  assert.equal(body.truncated, true);
  assert.equal(body.contentChars, words.length);
  assert.ok(body.contentExcerpt.length <= 1000);
  assert.match(body.contentExcerpt, /word\d+$/, 'cut on a word boundary');

  const short = await (await contentHandler('short page', 'text/plain')(makeRequest({ url: 'https://example.com', includeContent: true }))).json();
  assert.equal(short.truncated, false);
  assert.equal(short.contentChars, 'short page'.length);
});

test('urlvalidator keeps plain-text/markdown bodies verbatim, including line breaks and angle brackets', async () => {
  const md = '# Startup\n\n- [x] Deployed\n- [ ] Tests\n\nif a < b && c > d';
  const body = await (await contentHandler(md, 'text/plain; charset=utf-8')(makeRequest({ url: 'https://raw.githubusercontent.com/u/r/main/README.md', includeContent: true }))).json();
  assert.equal(body.contentExcerpt, md);
});

test('extractReadableText keeps code indentation in plain text, trimming only trailing whitespace', () => {
  const py = 'def f(x):\r\n    if x:  \r\n        return  [1,  2]\r\n\r\n\r\n\r\n\r\nprint(f(1))\n\n';
  assert.equal(extractReadableText(py, 'text/plain'), 'def f(x):\n    if x:\n        return  [1,  2]\n\n\nprint(f(1))');
});

test('extractReadableText keeps HTML structure and checklist state, preferring <main> and dropping chrome', () => {
  const html = '<html><head><title>T</title><style>x{}</style></head><body><nav>Site menu</nav><main><h1>Plan &amp; notes</h1><ul><li><input type="checkbox" checked disabled> Deployed</li><li><input type="checkbox" disabled> Tests</li></ul><p>It&#39;s <b>done</b></p></main><footer>Copyright</footer><script>alert(1)</script></body></html>';
  assert.equal(extractReadableText(html, 'text/html'), "Plan & notes\n\n- [x] Deployed\n- [ ] Tests\n\nIt's done");
});

test('truncateAtBoundary prefers a word or line boundary', () => {
  assert.equal(truncateAtBoundary('short', 10), 'short');
  assert.equal(truncateAtBoundary('one two three four', 12), 'one two');
  assert.equal(truncateAtBoundary('line one\nline two', 15), 'line one');
  assert.equal(truncateAtBoundary('abcdefghijklmnop', 8), 'abcdefgh', 'no boundary → hard cut');
});
