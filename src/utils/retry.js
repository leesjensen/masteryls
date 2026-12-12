// Runs `fn`, retrying a failure while `shouldRetry(error)` says it is transient. `delaysMs` is the
// wait before each retry (its length is the number of retries). `sleep` is injectable for tests.
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry(fn, { delaysMs = [500, 1500], shouldRetry = () => true, sleep = defaultSleep } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= delaysMs.length || !shouldRetry(error)) throw error;
      await sleep(delaysMs[attempt]);
    }
  }
}
