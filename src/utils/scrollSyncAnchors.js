// Line-anchored scroll sync between the topic editor (Monaco) and its rendered preview.
//
// The old sync matched the panes by scroll *percentage*, which drifts whenever one Markdown line
// renders much taller or shorter than it reads in the editor — an `![](image.png)` line is one
// editor line but hundreds of preview pixels, so every image pushed the panes further apart.
// Instead, `rehypeSourceLines` stamps each rendered block with the Markdown line it came from
// (`data-source-line`), and the sync pairs "editor scroll offset of line N" with "preview offset of
// the block from line N". Scrolling either pane interpolates between the nearest pairs, so the
// panes line up at every block no matter how tall images, diagrams or code render.

const SOURCE_LINE_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'pre', 'blockquote', 'ul', 'ol', 'li', 'table', 'tr', 'img', 'hr', 'div', 'details', 'figure', 'iframe', 'video']);

/**
 * Rehype plugin: adds `data-source-line` (1-based Markdown line) to block-level elements that carry
 * a source position. Only used for the editor preview.
 */
export function rehypeSourceLines() {
  return (tree) => {
    const visit = (node) => {
      if (node.type === 'element' && SOURCE_LINE_TAGS.has(node.tagName) && node.position?.start?.line) {
        node.properties = { ...(node.properties || {}), dataSourceLine: String(node.position.start.line) };
      }
      if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    visit(tree);
  };
}

/**
 * Builds the monotonic list of `{ editor, preview }` scroll-offset pairs used to map one pane to the
 * other. `anchors` are `{ editor, preview }` offsets for each stamped block (in any order, possibly
 * with duplicates or out-of-order nesting). The list always starts at (0, 0) and ends at
 * (editorMax, previewMax) so both panes reach top and bottom together; anchors that would make the
 * mapping go backwards, or that lie past either pane's scroll range, are dropped.
 */
export function buildScrollPairs(anchors, editorMax, previewMax) {
  const sorted = (Array.isArray(anchors) ? anchors : [])
    .filter((a) => Number.isFinite(a?.editor) && Number.isFinite(a?.preview))
    .sort((a, b) => a.editor - b.editor || a.preview - b.preview);
  const pairs = [{ editor: 0, preview: 0 }];
  for (const anchor of sorted) {
    const last = pairs[pairs.length - 1];
    if (anchor.editor <= last.editor || anchor.preview <= last.preview) continue;
    if (anchor.editor >= editorMax || anchor.preview >= previewMax) continue;
    pairs.push({ editor: anchor.editor, preview: anchor.preview });
  }
  const last = pairs[pairs.length - 1];
  if (editorMax > last.editor && previewMax > last.preview) {
    pairs.push({ editor: editorMax, preview: previewMax });
  }
  return pairs;
}

/** Maps a scroll offset in pane `from` ('editor' | 'preview') to the other pane by interpolation. */
export function mapScrollOffset(pairs, offset, from) {
  const to = from === 'editor' ? 'preview' : 'editor';
  if (!Array.isArray(pairs) || pairs.length === 0) return 0;
  if (pairs.length === 1 || offset <= pairs[0][from]) return pairs[0][to];
  for (let i = 1; i < pairs.length; i += 1) {
    const a = pairs[i - 1];
    const b = pairs[i];
    if (offset <= b[from]) {
      const span = b[from] - a[from];
      const t = span > 0 ? (offset - a[from]) / span : 0;
      return a[to] + t * (b[to] - a[to]);
    }
  }
  return pairs[pairs.length - 1][to];
}
