import test from 'node:test';
import assert from 'node:assert/strict';
import { rehypeSourceLines, buildScrollPairs, mapScrollOffset } from './scrollSyncAnchors.js';

test('rehypeSourceLines stamps block elements with their source line', () => {
  const tree = {
    type: 'root',
    children: [
      { type: 'element', tagName: 'h1', properties: {}, position: { start: { line: 1 } }, children: [] },
      {
        type: 'element',
        tagName: 'p',
        properties: { className: ['x'] },
        position: { start: { line: 3 } },
        children: [{ type: 'element', tagName: 'img', properties: {}, position: { start: { line: 3 } }, children: [] }],
      },
      { type: 'element', tagName: 'span', properties: {}, position: { start: { line: 5 } }, children: [] },
      { type: 'element', tagName: 'p', properties: {}, children: [] },
    ],
  };
  rehypeSourceLines()(tree);
  assert.equal(tree.children[0].properties.dataSourceLine, '1');
  assert.equal(tree.children[1].properties.dataSourceLine, '3');
  assert.deepEqual(tree.children[1].properties.className, ['x']);
  assert.equal(tree.children[1].children[0].properties.dataSourceLine, '3');
  assert.equal(tree.children[2].properties.dataSourceLine, undefined, 'inline elements are not stamped');
  assert.equal(tree.children[3].properties.dataSourceLine, undefined, 'nodes without a position are not stamped');
});

test('buildScrollPairs keeps a monotonic path from top to bottom', () => {
  const pairs = buildScrollPairs(
    [
      { editor: 100, preview: 100 },
      { editor: 120, preview: 600 }, // block after a tall image
      { editor: 130, preview: 500 }, // goes backwards in the preview -> dropped as non-monotonic
      { editor: 120, preview: 650 }, // duplicate editor offset -> dropped
      { editor: 5000, preview: 5000 }, // past the scroll range -> dropped
    ],
    1000,
    2000,
  );
  assert.deepEqual(pairs, [
    { editor: 0, preview: 0 },
    { editor: 100, preview: 100 },
    { editor: 120, preview: 600 },
    { editor: 1000, preview: 2000 },
  ]);
});

test('mapScrollOffset interpolates between anchors in both directions', () => {
  const pairs = [
    { editor: 0, preview: 0 },
    { editor: 100, preview: 100 },
    { editor: 120, preview: 600 },
    { editor: 1000, preview: 2000 },
  ];
  // One editor line (100 -> 120) covers a 500px image in the preview.
  assert.equal(mapScrollOffset(pairs, 110, 'editor'), 350);
  assert.equal(mapScrollOffset(pairs, 350, 'preview'), 110);
  assert.equal(mapScrollOffset(pairs, 50, 'editor'), 50);
  assert.equal(mapScrollOffset(pairs, -10, 'editor'), 0);
  assert.equal(mapScrollOffset(pairs, 5000, 'editor'), 2000);
  assert.equal(mapScrollOffset([], 10, 'editor'), 0);
});
