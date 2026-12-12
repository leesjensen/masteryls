import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from './retry.js';

const noSleep = async () => {};

test('withRetry returns the first success and retries transient failures with the given delays', async () => {
  const waits = [];
  let calls = 0;
  const result = await withRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error('NetworkError when attempting to fetch resource.');
    return 'ok';
  }, { delaysMs: [10, 20], sleep: async (ms) => waits.push(ms) });
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(waits, [10, 20]);
});

test('withRetry gives up after the last retry and rethrows the last error', async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls += 1; throw new Error(`fail ${calls}`); }, { delaysMs: [1, 1], sleep: noSleep }), /fail 3/);
  assert.equal(calls, 3);
});

test('withRetry does not retry an error shouldRetry rejects', async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls += 1; throw new Error('permission denied'); }, { delaysMs: [1, 1], sleep: noSleep, shouldRetry: () => false }), /permission denied/);
  assert.equal(calls, 1);
});
