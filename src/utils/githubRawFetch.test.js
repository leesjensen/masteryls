import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithRetry, fetchTextWithRetry, isTransientHttpStatus, isGitHubContentUnavailableError } from './githubRawFetch.js';

const noSleep = async () => {};
const response = (status, body = '') => ({ status, ok: status >= 200 && status < 300, text: async () => body });

function scripted(...steps) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      const step = steps[Math.min(calls.length - 1, steps.length - 1)];
      if (step instanceof Error) throw step;
      return response(...step);
    },
  };
}

test('transient statuses are 408, 429, and 5xx only', () => {
  for (const status of [408, 429, 500, 502, 503, 504]) assert.equal(isTransientHttpStatus(status), true, String(status));
  for (const status of [200, 304, 400, 401, 403, 404]) assert.equal(isTransientHttpStatus(status), false, String(status));
});

test('a 503 from the raw CDN is retried and the later success is returned', async () => {
  const { calls, fetchImpl } = scripted([503], [200, '# Topic']);
  const result = await fetchWithRetry('https://raw.githubusercontent.com/a/b/sha/x.md', { cache: 'no-store' }, { fetchImpl, sleep: noSleep });
  assert.equal(result.status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].init, { cache: 'no-store' });
});

test('a network error is retried', async () => {
  const { calls, fetchImpl } = scripted(new TypeError('Failed to fetch'), [200, 'ok']);
  assert.equal((await fetchWithRetry('u', undefined, { fetchImpl, sleep: noSleep })).status, 200);
  assert.equal(calls.length, 2);
});

test('a 404 is returned at once, never retried', async () => {
  const { calls, fetchImpl } = scripted([404]);
  assert.equal((await fetchWithRetry('u', undefined, { fetchImpl, sleep: noSleep })).status, 404);
  assert.equal(calls.length, 1);
});

test('when every try fails, the last response is returned', async () => {
  const { calls, fetchImpl } = scripted([503]);
  assert.equal((await fetchWithRetry('u', undefined, { fetchImpl, sleep: noSleep, delaysMs: [1, 1] })).status, 503);
  assert.equal(calls.length, 3);
});

test('fetchTextWithRetry returns the body after a retry', async () => {
  const { fetchImpl } = scripted([503], [200, '# Topic']);
  assert.equal(await fetchTextWithRetry('u', undefined, { fetchImpl, sleep: noSleep }), '# Topic');
});

test('fetchTextWithRetry throws instead of returning an error page as content', async () => {
  const { fetchImpl } = scripted([503, '503: Service Unavailable']);
  await assert.rejects(fetchTextWithRetry('u', undefined, { fetchImpl, sleep: noSleep }), (error) => isGitHubContentUnavailableError(error) && error.status === 503);
  const missing = scripted([404, '404: Not Found']);
  await assert.rejects(fetchTextWithRetry('u', undefined, { fetchImpl: missing.fetchImpl, sleep: noSleep }), (error) => error.status === 404);
  const offline = scripted(new TypeError('Failed to fetch'));
  await assert.rejects(fetchTextWithRetry('u', undefined, { fetchImpl: offline.fetchImpl, sleep: noSleep }), isGitHubContentUnavailableError);
});

test('the error description names GitHub, its answer, and what to do', async () => {
  const { describeGitHubContentError, GitHubContentUnavailableError } = await import('./githubRawFetch.js');
  const outage = describeGitHubContentError(new GitHubContentUnavailableError('u', 503), 'course');
  assert.equal(outage.title, "This course couldn't be loaded");
  assert.match(outage.message, /GitHub, where this course's content is stored, isn't responding \(503 Service Unavailable\)/);
  assert.match(outage.message, /not with MasteryLS or your connection/);
  assert.match(outage.message, /tried 3 times/);
  assert.equal(outage.statusUrl, 'https://www.githubstatus.com');

  const network = describeGitHubContentError(new GitHubContentUnavailableError('u', null), 'topic');
  assert.match(network.message, /couldn't be reached\. Check your internet connection/);

  const limited = describeGitHubContentError(new GitHubContentUnavailableError('u', 429), 'topic');
  assert.match(limited.message, /limiting requests right now \(429 Too Many Requests\)/);

  const missing = describeGitHubContentError(new GitHubContentUnavailableError('u', 404), 'schedule');
  assert.match(missing.message, /couldn't provide it \(404\)/);
  assert.equal(missing.statusUrl, null);
});
