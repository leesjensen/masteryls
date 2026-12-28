import { withRetry } from './retry.js';

// GitHub's raw-file CDN (raw.githubusercontent.com) occasionally answers a cache miss with a 503
// that succeeds a moment later. Course content is read from there, so every raw-file fetch goes
// through these helpers: brief failures are retried instead of failing the page.

// 408 timeout, 429 rate limit, and any 5xx are worth retrying; other 4xx (a missing file) are not.
export function isTransientHttpStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

// Content could not be read from GitHub even after retrying. Distinct from "not found", so the
// classroom can say the service is unavailable rather than that the course doesn't exist.
export class GitHubContentUnavailableError extends Error {
  constructor(url, status = null, cause = undefined) {
    super(status ? `GitHub content is unavailable (${status})` : 'GitHub content is unavailable');
    this.name = 'GitHubContentUnavailableError';
    this.url = url;
    this.status = status;
    if (cause) this.cause = cause;
  }
}

export function isGitHubContentUnavailableError(error) {
  return error?.name === 'GitHubContentUnavailableError';
}

class TransientResponse extends Error {
  constructor(response) {
    super(`HTTP ${response.status}`);
    this.response = response;
  }
}

// Fetches `url`, retrying network errors and transient statuses. Resolves with the final Response
// (which may still be a non-OK status once retries run out, or a non-transient one like 404);
// rejects only when the network itself kept failing.
export async function fetchWithRetry(url, init = undefined, { delaysMs = [500, 1500], fetchImpl = (...args) => fetch(...args), sleep } = {}) {
  try {
    return await withRetry(
      async () => {
        const response = await fetchImpl(url, init);
        if (isTransientHttpStatus(response.status)) throw new TransientResponse(response);
        return response;
      },
      { delaysMs, ...(sleep ? { sleep } : {}) },
    );
  } catch (error) {
    if (error instanceof TransientResponse) return error.response;
    throw error;
  }
}

// Fetches `url` as text with retries. Throws GitHubContentUnavailableError instead of returning an
// error page's body, so a failed read is never shown or cached as content.
export async function fetchTextWithRetry(url, init = undefined, options = {}) {
  let response;
  try {
    response = await fetchWithRetry(url, init, options);
  } catch (error) {
    throw new GitHubContentUnavailableError(url, null, error);
  }
  if (!response.ok) throw new GitHubContentUnavailableError(url, response.status);
  return response.text();
}

const STATUS_TEXT = { 408: 'Request Timeout', 429: 'Too Many Requests', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };

// Plain-language explanation of a failed content read, so the learner can tell what is failing
// (GitHub, where course content is stored, not MasteryLS or their own connection) and what to do.
// `what` names the thing that didn't load ('course', 'topic', 'schedule').
export function describeGitHubContentError(error, what = 'course') {
  const status = Number(error?.status) || null;
  const answer = status ? `${status}${STATUS_TEXT[status] ? ` ${STATUS_TEXT[status]}` : ''}` : null;
  if (status === 429) {
    return {
      title: `This ${what} couldn't be loaded`,
      message: `GitHub, where this ${what}'s content is stored, is limiting requests right now (${answer}). MasteryLS tried 3 times. Wait a minute, then try again.`,
      statusUrl: null,
    };
  }
  if (status && status < 500 && status !== 408) {
    return {
      title: `This ${what} couldn't be loaded`,
      message: `GitHub, where this ${what}'s content is stored, couldn't provide it (${answer}). The file may have been moved or removed; let your instructor know if this continues.`,
      statusUrl: null,
    };
  }
  return {
    title: `This ${what} couldn't be loaded`,
    message: answer
      ? `GitHub, where this ${what}'s content is stored, isn't responding (${answer}). This is a problem on GitHub's side, not with MasteryLS or your connection. MasteryLS tried 3 times; try again in a few minutes.`
      : `GitHub, where this ${what}'s content is stored, couldn't be reached. Check your internet connection, then try again. If your connection is fine, GitHub may be having problems.`,
    statusUrl: 'https://www.githubstatus.com',
  };
}
