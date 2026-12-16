// Pure drag-and-drop helpers for the schedule editor. Sessions and their Due/Topics/Slides
// items are dropped *before* or *after* the target the pointer is over, so every position —
// including the top of a week and the end of a week — can be reached from either direction.

export const SCHEDULE_ITEM_FIELDS = ['dueItems', 'topicsCovered', 'slides'];

// Drag ids are namespaced because parsed item ids (`item-0`, …) repeat across sessions and fields.
export function sessionDragId(rowId) {
  return `session:${rowId}`;
}

export function itemDragId(rowId, field, itemId) {
  return `item:${rowId}:${field}:${itemId}`;
}

export function fieldDropId(rowId, field) {
  return `field:${rowId}:${field}`;
}

// 'before' when the pointer is in the first half of the target along the axis, else 'after'.
export function dropPosition(pointer, rect, axis = 'y') {
  if (!pointer || !rect) return 'after';
  if (axis === 'x') return pointer.x < rect.left + rect.width / 2 ? 'before' : 'after';
  return pointer.y < rect.top + rect.height / 2 ? 'before' : 'after';
}

// Moves a session before/after another; it joins the target session's week.
export function moveSession(rows, activeId, overId, position) {
  if (!activeId || !overId || activeId === overId) return rows;
  const moving = rows.find((row) => row.id === activeId);
  const target = rows.find((row) => row.id === overId);
  if (!moving || !target) return rows;

  const remaining = rows.filter((row) => row.id !== activeId);
  const targetIndex = remaining.findIndex((row) => row.id === overId);
  const insertAt = position === 'before' ? targetIndex : targetIndex + 1;
  remaining.splice(insertAt, 0, { ...moving, week: target.week });
  return remaining;
}

function uniqueItemId(items, id) {
  if (!items.some((item) => item.id === id)) return id;
  let n = 1;
  while (items.some((item) => item.id === `${id}-${n}`)) n += 1;
  return `${id}-${n}`;
}

// Moves an item to another session (or within its own list). Items stay in their column:
// a Due item only moves among Due items, and so on, so a move to another field is ignored.
// `to` is { rowId, field, overItemId?, position? }; without overItemId the item is appended.
export function moveScheduleItem(rows, from, to) {
  const sourceRow = rows.find((row) => row.id === from?.rowId);
  const item = sourceRow?.[from.field]?.find((entry) => entry.id === from.itemId);
  const targetRow = rows.find((row) => row.id === to?.rowId);
  if (!item || !targetRow || to.field !== from.field) return rows;
  if (to.overItemId === from.itemId && to.rowId === from.rowId) return rows;

  const field = from.field;
  const withoutItem = rows.map((row) => (row.id === from.rowId ? { ...row, [field]: row[field].filter((entry) => entry.id !== from.itemId) } : row));

  return withoutItem.map((row) => {
    if (row.id !== to.rowId) return row;
    const items = [...(row[field] || [])];
    let insertAt = items.length;
    if (to.overItemId) {
      const overIndex = items.findIndex((entry) => entry.id === to.overItemId);
      if (overIndex >= 0) insertAt = to.position === 'before' ? overIndex : overIndex + 1;
    }
    const moved = to.rowId === from.rowId ? item : { ...item, id: uniqueItemId(items, item.id) };
    items.splice(insertAt, 0, moved);
    return { ...row, [field]: items };
  });
}
