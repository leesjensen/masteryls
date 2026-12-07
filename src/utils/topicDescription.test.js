import test from 'node:test';
import assert from 'node:assert/strict';
import { isTopicSummarizable, summarizableTopicText, normalizeTopicDescription, MAX_DESCRIPTION_CHARS } from './topicDescription.js';

test('isTopicSummarizable skips stubs, embeds, schedules and assessment definitions', () => {
  assert.equal(isTopicSummarizable({ id: '1', path: 'a.md', type: 'instruction', state: 'published' }), true);
  assert.equal(isTopicSummarizable({ id: '1', path: 'a.md' }), true);
  assert.equal(isTopicSummarizable({ id: '1', path: 'a.md', type: 'project', state: 'unpublished' }), true);
  assert.equal(isTopicSummarizable({ id: '1', path: 'a.md', state: 'stub' }), false);
  for (const type of ['embedded', 'video', 'schedule', 'dra', 'interview', 'exam']) {
    assert.equal(isTopicSummarizable({ id: '1', path: 'a.md', type }), false, type);
  }
  assert.equal(isTopicSummarizable({ id: '1' }), false);
  assert.equal(isTopicSummarizable(null), false);
});

test('summarizableTopicText strips interactions and rejects near-empty topics', () => {
  assert.equal(summarizableTopicText('# Title\n\nplaceholder'), '');
  assert.equal(summarizableTopicText('```masteryls\n{"id":"1","type":"essay"}\nA long question body that is not prose at all, really.\n```'), '');
  const text = summarizableTopicText('# Closures\n\nA closure is a function that remembers the variables from where it was defined.');
  assert.match(text, /A closure is a function/);
});

test('normalizeTopicDescription returns a single plain paragraph', () => {
  assert.equal(normalizeTopicDescription('  "This topic explains **closures** and `scope`.\n\nIt ends here."  '), 'This topic explains closures and scope. It ends here.');
  assert.equal(normalizeTopicDescription('```text\nSummary: Learn closures.\n```'), 'Learn closures.');
  assert.equal(normalizeTopicDescription('**Summary:** Learn closures.'), 'Learn closures.');
  assert.equal(normalizeTopicDescription('## Closures\nLearn closures.'), 'Learn closures.');
  assert.equal(normalizeTopicDescription(''), '');

  const long = normalizeTopicDescription(`${'This is a sentence about closures. '.repeat(100)}`);
  assert.ok(long.length <= MAX_DESCRIPTION_CHARS);
  assert.match(long, /\.$/);
});
