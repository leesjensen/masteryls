import test from 'node:test';
import assert from 'node:assert/strict';
import { unescapeDoubleEscapedText } from './escapedMarkdown.js';

test('unescapeDoubleEscapedText restores line breaks in double-escaped Markdown', () => {
  assert.equal(unescapeDoubleEscapedText('#### Summary\\nGood work.\\n\\n```js\\nconst a = \\"x\\";\\n```'), '#### Summary\nGood work.\n\n```js\nconst a = "x";\n```');
  assert.equal(unescapeDoubleEscapedText('a\\r\\nb\\tc'), 'a\nb\tc');
});

test('unescapeDoubleEscapedText leaves well-formed text alone', () => {
  const ok = '#### Summary\nUse `printf("a\\n")` here.';
  assert.equal(unescapeDoubleEscapedText(ok), ok);
  assert.equal(unescapeDoubleEscapedText('plain text'), 'plain text');
  assert.equal(unescapeDoubleEscapedText(null), '');
});
