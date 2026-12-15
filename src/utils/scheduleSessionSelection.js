// The schedule session the viewer clicked to highlight. Selection is in-memory only (gone on
// reload) and shared between the schedule table (which tints the selected row green) and the TOC
// (which tints the topics that row links to). Clicking the same row again clears it; clicking a
// different row replaces it.

let selection = null; // { courseId, rowKey, topicIds: string[] } | null
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeScheduleSessionSelection(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getScheduleSessionSelection() {
  return selection;
}

/** Pure toggle: the same row clears the selection; any other row replaces it. */
export function nextScheduleSessionSelection(current, { courseId, rowKey, topicIds }) {
  if (current && current.courseId === courseId && current.rowKey === rowKey) return null;
  return { courseId, rowKey, topicIds: Array.from(new Set(topicIds || [])) };
}

export function toggleScheduleSessionSelection(next) {
  selection = nextScheduleSessionSelection(selection, next);
  emit();
}

export function clearScheduleSessionSelection() {
  if (!selection) return;
  selection = null;
  emit();
}

/** Topic ids linked from a schedule row, read from its in-app `/course/:id/topic/:topicId` hrefs. */
export function topicIdsFromHrefs(hrefs) {
  const ids = [];
  for (const href of hrefs || []) {
    const match = String(href || '').match(/\/course\/[^/]+\/topic\/([^/?#]+)/);
    if (match && !ids.includes(match[1])) ids.push(match[1]);
  }
  return ids;
}
