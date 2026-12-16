import React from 'react';
import { DndContext, DragOverlay, closestCenter, pointerWithin, useDraggable, useDroppable } from '@dnd-kit/core';
import { Check, GripVertical, X } from 'lucide-react';
import Markdown from '../../components/Markdown';
import Splitter from '../Splitter.jsx';
import useSplitPaneState from '../../hooks/useSplitPaneState.jsx';
import { useAlert } from '../../contexts/AlertContext.jsx';
import { buildWeeks, delimitScheduleTopLinks, parseScheduleMarkdown, serializeScheduleMarkdown } from '../../utils/scheduleMarkdown';
import { SCHEDULE_ITEM_FIELDS, dropPosition, fieldDropId, itemDragId, moveScheduleItem, moveSession, sessionDragId } from '../../utils/scheduleDragDrop.js';
import { defaultPickerDate, isCommittablePickerValue, pickerValueFromTextDate, textDateFromPickerValue } from '../../utils/scheduleDatePicker.js';

const ADD_ITEM_MENU_OPTION = '__add_item_menu__';
const NEW_MANUAL_ITEM_OPTION = '__new_manual_item__';

function createEmptyModel() {
  return {
    links: [],
    weeks: buildWeeks(1),
    specialDays: [],
  };
}

function dedupeScheduleFiles(files) {
  const seen = new Set();

  return (files || []).filter((file) => {
    if (!file) return false;

    const key = `${file.id || ''}::${file.path || file.repoPath || file.rawUrl || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function repoRelativePathFromRawUrl(rawUrl, rawRoot) {
  if (!rawUrl || !rawRoot || !rawUrl.startsWith(rawRoot)) {
    return '';
  }

  return rawUrl.slice(rawRoot.length + 1);
}

function relativePath(fromFileRepoPath, toFileRepoPath) {
  const fromParts = fromFileRepoPath.split('/').filter(Boolean);
  const toParts = toFileRepoPath.split('/').filter(Boolean);

  fromParts.pop();

  let i = 0;
  while (i < fromParts.length && i < toParts.length && fromParts[i] === toParts[i]) {
    i += 1;
  }

  const up = fromParts.length - i;
  const down = toParts.slice(i);

  const prefix = up > 0 ? '../'.repeat(up) : './';
  return `${prefix}${down.join('/')}`;
}

function resolveRelativeRepoPath(fromFileRepoPath, rawPath) {
  if (!fromFileRepoPath || !rawPath) {
    return '';
  }

  if (/^https?:\/\//i.test(rawPath)) {
    return '';
  }

  const baseDir = fromFileRepoPath.slice(0, Math.max(0, fromFileRepoPath.lastIndexOf('/')));
  const joined = rawPath.startsWith('/') ? rawPath.slice(1) : `${baseDir}/${rawPath}`;

  const normalized = [];
  joined.split('/').forEach((segment) => {
    if (!segment || segment === '.') {
      return;
    }
    if (segment === '..') {
      normalized.pop();
      return;
    }
    normalized.push(segment);
  });

  return normalized.join('/');
}

function buildScheduleTopicHref(topic, rawRoot, selectedFileRepoPath, courseId) {
  if (!topic) {
    return '';
  }

  const repoPath = repoRelativePathFromRawUrl(topic.path, rawRoot);
  if (repoPath && selectedFileRepoPath) {
    return relativePath(selectedFileRepoPath, repoPath);
  }

  if (topic.id && courseId) {
    return `/course/${courseId}/topic/${topic.id}`;
  }

  return '';
}

function normalizeWeekGroups(rows) {
  let previousWeek = null;
  let nextWeek = 0;

  return rows.map((row, index) => {
    if (index === 0 || row.week !== previousWeek) {
      nextWeek += 1;
    }
    previousWeek = row.week;
    return { ...row, week: nextWeek };
  });
}

function groupSessionsByWeek(rows) {
  const groups = [];
  rows.forEach((row) => {
    const last = groups[groups.length - 1];
    if (!last || last.week !== row.week) {
      groups.push({ week: row.week, sessions: [row] });
    } else {
      last.sessions.push(row);
    }
  });
  return groups;
}

// An empty date picker would open on today; fill it first so it opens on the previous
// entry's date (or today when there is none).
function fillEmptyDate(event, previousDates, apply) {
  if (!event.currentTarget.value) {
    apply(textDateFromPickerValue(defaultPickerDate(previousDates)));
  }
}

// A native date picker bound to a schedule display date. It keeps the value being typed locally and
// saves only complete dates (isCommittablePickerValue), so a half-typed year isn't round-tripped
// through the display format and written back into the input while the user is still typing.
function ScheduleDateInput({ textDate, previousDates, onChange, className }) {
  const committed = pickerValueFromTextDate(textDate);
  const [draft, setDraft] = React.useState(committed);
  React.useEffect(() => setDraft(committed), [committed]);

  return (
    <input
      type="date"
      value={draft}
      onPointerDown={(e) => fillEmptyDate(e, previousDates, onChange)}
      onChange={(e) => {
        const value = e.target.value;
        setDraft(value);
        if (isCommittablePickerValue(value)) onChange(textDateFromPickerValue(value));
      }}
      // Leaving the field with an unfinished year shows the saved date again.
      onBlur={() => setDraft(committed)}
      className={className}
    />
  );
}

function DropLine({ orientation, position }) {
  if (!position) return null;
  if (orientation === 'vertical') {
    return <span aria-hidden="true" data-testid="schedule-drop-indicator" className={`pointer-events-none absolute top-0 bottom-0 w-0.5 rounded bg-blue-600 ${position === 'before' ? '-left-1' : '-right-1'}`} />;
  }
  return <span aria-hidden="true" data-testid="schedule-drop-indicator" className={`pointer-events-none absolute left-0 right-0 h-1 rounded bg-blue-600 ${position === 'before' ? '-top-2' : '-bottom-2'}`} />;
}

function useDragAndDrop(id, dragData, dropData) {
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({ id, data: dragData });
  const { setNodeRef: setDropRef } = useDroppable({ id, data: dropData });
  const setNodeRef = React.useCallback(
    (node) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef]
  );
  return { attributes, listeners, setNodeRef, isDragging };
}

function ScheduleItemChip({ item, field, row, learningSession, getLinkedTopic, editingItemKey, setEditingItemKey, updateItem, removeItem, dropTarget }) {
  const dragId = itemDragId(row.id, field, item.id);
  const { attributes, listeners, setNodeRef, isDragging } = useDragAndDrop(dragId, { type: 'item', rowId: row.id, field, itemId: item.id }, { accepts: 'item', rowId: row.id, field, itemId: item.id });
  const linkedTopic = getLinkedTopic(item.href);
  const itemKey = `${field}:${item.id}`;
  const isEditing = editingItemKey === itemKey;
  const dropLine = <DropLine orientation="vertical" position={dropTarget?.overId === dragId ? dropTarget.position : null} />;
  const dragHandleTitle = 'Drag to move (between sessions too)';

  if (linkedTopic) {
    return (
      <div ref={setNodeRef} data-testid="schedule-item" className={`relative inline-flex items-center min-w-0 max-w-full border border-blue-300 bg-blue-50 rounded px-2 py-1 gap-1 ${isDragging ? 'opacity-40' : ''}`}>
        {dropLine}
        <button type="button" {...attributes} {...listeners} className="inline-flex items-center justify-center text-blue-300 hover:text-blue-500 cursor-grab shrink-0 touch-none" title={dragHandleTitle} aria-label="Drag to reorder">
          <GripVertical size={10} />
        </button>
        <a href={`/course/${learningSession.course.id}/topic/${linkedTopic.id}`} target="_blank" rel="noopener noreferrer" className="min-w-0 text-xs text-blue-700 hover:underline truncate whitespace-nowrap" title={`${linkedTopic.title} (open topic in new tab)`}>
          {linkedTopic.title}
        </a>
        <button type="button" className="inline-flex items-center justify-center text-blue-700 hover:text-red-600 transition-colors shrink-0" onClick={() => removeItem(row.id, field, item.id)} title="Remove item" aria-label="Remove item">
          <X size={12} />
        </button>
      </div>
    );
  }

  return (
    <React.Fragment>
      <div ref={setNodeRef} data-testid="schedule-item" className={`relative inline-flex items-center min-w-0 max-w-full border border-gray-300 bg-white rounded px-2 py-1 gap-1 ${isDragging ? 'opacity-40' : ''}`}>
        {dropLine}
        <button type="button" {...attributes} {...listeners} className="inline-flex items-center justify-center text-gray-300 hover:text-gray-500 cursor-grab shrink-0 touch-none" title={dragHandleTitle} aria-label="Drag to reorder">
          <GripVertical size={10} />
        </button>
        <button type="button" className="min-w-0 text-xs text-gray-700 truncate whitespace-nowrap" onClick={() => setEditingItemKey(isEditing ? '' : itemKey)} title="Edit item">
          {(item.text || '').trim() || 'Custom item'}
        </button>
        <button type="button" className="inline-flex items-center justify-center text-blue-700 hover:text-red-600 transition-colors shrink-0" onClick={() => removeItem(row.id, field, item.id)} title="Remove item" aria-label="Remove item">
          <X size={12} />
        </button>
      </div>
      {isEditing && (
        <div className="w-full grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_24px] gap-2 items-center border border-gray-200 rounded p-2 bg-white/70">
          <input value={item.text || ''} onChange={(e) => updateItem(row.id, field, item.id, { text: e.target.value })} placeholder="Text" className="min-w-0 border border-gray-300 bg-white rounded px-2 py-1 text-xs" />
          <input value={item.href || ''} onChange={(e) => updateItem(row.id, field, item.id, { href: e.target.value })} placeholder="Link (optional)" className="min-w-0 border border-gray-300 bg-white rounded px-2 py-1 text-xs" />
          <button type="button" className="w-6 h-6 inline-flex items-center justify-center text-blue-700 hover:text-green-700 transition-colors" onClick={() => setEditingItemKey('')} title="Apply changes" aria-label="Apply changes">
            <Check size={12} />
          </button>
        </div>
      )}
    </React.Fragment>
  );
}

const FIELD_LABELS = { dueItems: 'Due', topicsCovered: 'Topics', slides: 'Slides' };

function ScheduleItemField({ row, field, availableTopics, dropTarget, children, addItem, addTopicLink }) {
  const dropId = fieldDropId(row.id, field);
  const { setNodeRef } = useDroppable({ id: dropId, data: { accepts: 'item', rowId: row.id, field } });
  const isAppendTarget = dropTarget?.overId === dropId;

  return (
    <div ref={setNodeRef} data-testid={`schedule-field-${field}`} data-drop-target={isAppendTarget ? 'append' : undefined} className={`border rounded p-2 min-w-0 ${isAppendTarget ? 'border-blue-500 ring-2 ring-blue-200' : 'border-gray-200'}`}>
      <div className="text-xs font-semibold text-gray-700 mb-1">{FIELD_LABELS[field]}</div>
      <div className="flex flex-wrap gap-1">
        {children}
        <select
          className="w-8 h-7 text-sm font-semibold text-blue-700 border border-blue-300 rounded bg-white text-center px-0"
          defaultValue={ADD_ITEM_MENU_OPTION}
          onChange={(e) => {
            const value = e.target.value;
            if (value === ADD_ITEM_MENU_OPTION) {
              return;
            }

            if (value === NEW_MANUAL_ITEM_OPTION) {
              addItem(row.id, field, { id: `item-${Date.now()}`, text: '', href: '' });
            } else {
              addTopicLink(row.id, field, value);
            }
            e.currentTarget.value = ADD_ITEM_MENU_OPTION;
          }}
          title="Add item"
        >
          <option value={ADD_ITEM_MENU_OPTION}>+</option>
          <option value={NEW_MANUAL_ITEM_OPTION}>Custom item...</option>
          {availableTopics.length > 0 && <option disabled>──────────</option>}
          {availableTopics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function ScheduleSessionCard({ row, previousDates, sessionIndex, learningSession, selectedFileRepoPath, dueLinkedHrefs, topicsCoveredLinkedHrefs, updateWeek, removeSession, addTopicLink, addItem, updateItem, removeItem, getLinkedTopic, dropTarget }) {
  const dragId = sessionDragId(row.id);
  const { attributes, listeners, setNodeRef, isDragging } = useDragAndDrop(dragId, { type: 'session', rowId: row.id }, { accepts: 'session', rowId: row.id });
  const [editingItemKey, setEditingItemKey] = React.useState('');

  return (
    <div ref={setNodeRef} data-testid="schedule-session" className={`relative rounded border-l-4 border-l-blue-500 border border-blue-200 bg-blue-50/50 p-2 space-y-2 ${isDragging ? 'opacity-40' : ''}`}>
      <DropLine orientation="horizontal" position={dropTarget?.overId === dragId ? dropTarget.position : null} />
      <div className="grid grid-cols-1 gap-2 items-start sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
        <div className="w-[90px] whitespace-nowrap border border-blue-300 rounded px-2 py-1 text-xs bg-white text-blue-800 font-semibold text-center">Session {sessionIndex + 1}</div>
        <div className="min-w-0 flex items-center gap-2 sm:col-auto">
          <ScheduleDateInput textDate={row.date} previousDates={previousDates} onChange={(date) => updateWeek(row.id, { date })} className="min-w-0 w-full sm:w-[150px] border border-gray-300 rounded px-2 py-1 text-xs" />
        </div>
        <input className="min-w-0 w-full border border-gray-300 rounded px-2 py-1 text-xs" value={row.module} onChange={(e) => updateWeek(row.id, { module: e.target.value })} placeholder="Module" />
        <div className="flex justify-end items-center gap-2 text-xs whitespace-nowrap sm:justify-end">
          <button type="button" className="inline-flex items-center justify-center text-blue-700 hover:text-red-600 transition-colors" onClick={() => removeSession(row.id)} title="Remove session" aria-label="Remove session">
            <X size={14} />
          </button>
          <button type="button" {...attributes} {...listeners} className="inline-flex items-center justify-center rounded border border-gray-300 bg-white p-1 text-gray-500 hover:text-blue-600 cursor-grab touch-none" title="Drag to reorder session" aria-label="Drag to reorder session">
            <GripVertical size={14} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {SCHEDULE_ITEM_FIELDS.map((field) => {
          const blockedHrefs = field === 'dueItems' ? dueLinkedHrefs : field === 'topicsCovered' ? topicsCoveredLinkedHrefs : null;
          const availableTopics = (learningSession.course.allTopics || []).filter((topic) => {
            const href = buildScheduleTopicHref(topic, learningSession.course.links.gitHub.rawUrl, selectedFileRepoPath, learningSession.course.id);
            if (!href) {
              return false;
            }
            return !blockedHrefs?.has(href);
          });

          return (
            <ScheduleItemField key={field} row={row} field={field} availableTopics={availableTopics} dropTarget={dropTarget} addItem={addItem} addTopicLink={addTopicLink}>
              {row[field].map((item) => (
                <ScheduleItemChip key={item.id} item={item} field={field} row={row} learningSession={learningSession} getLinkedTopic={getLinkedTopic} editingItemKey={editingItemKey} setEditingItemKey={setEditingItemKey} updateItem={updateItem} removeItem={removeItem} dropTarget={dropTarget} />
              ))}
            </ScheduleItemField>
          );
        })}
      </div>
    </div>
  );
}

// Each drag only targets drops of its own kind (sessions on sessions; items on items or a
// field box of the same column, so a Due item never lands in Topics or Slides). The target
// under the pointer wins; a chip beats the field box it sits in.
function scheduleCollisionDetection(args) {
  const active = args.active?.data?.current;
  const type = active?.type;
  const droppableContainers = args.droppableContainers.filter((container) => {
    const accepts = container.data?.current;
    return accepts?.accepts === type && (type !== 'item' || accepts.field === active.field);
  });
  const scoped = { ...args, droppableContainers };
  if (args.pointerCoordinates) {
    const hits = pointerWithin(scoped);
    if (type === 'item') {
      const chips = hits.filter((hit) => String(hit.id).startsWith('item:'));
      return chips.length ? chips : hits;
    }
    if (hits.length) return hits;
  }
  if (type === 'item' && args.pointerCoordinates) return [];
  return closestCenter(scoped);
}

// The pointer in viewport coordinates — the same space dnd-kit's pointer collision uses for
// the droppable rects (event.delta is scroll-adjusted, so it can't be added to the start point).
// Keyboard drags fall back to the centre of the dragged element.
function dragPointer(event, lastPointer) {
  if (lastPointer) return lastPointer;
  const rect = event.active?.rect?.current?.translated;
  return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
}

export default function ScheduleEditor({ courseOps, learningSession }) {
  const { showConfirm, showAlert } = useAlert();
  // The blob sha the loaded schedule content is based on, for optimistic-concurrency commits.
  const baseShaRef = React.useRef(null);
  const [files, setFiles] = React.useState([]);
  const [selectedFileId, setSelectedFileId] = React.useState('');
  const [selectedFile, setSelectedFile] = React.useState(null);
  const [model, setModel] = React.useState(createEmptyModel());
  const [dirty, setDirty] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const { panePercent: editorPanePercent, splitContainerRef, onPaneMoved: onEditorPaneMoved, onPaneResized: onEditorPaneResized } = useSplitPaneState(55);
  // Delimit the top links for the preview the same way the read view does (display-only; the committed
  // markdown from serializeScheduleMarkdown keeps the canonical one-link-per-line form).
  const previewMarkdown = React.useMemo(() => delimitScheduleTopLinks(serializeScheduleMarkdown(model)), [model]);

  React.useEffect(() => {
    const topic = learningSession?.topic;
    if (!topic) return;

    const scheduleFiles = dedupeScheduleFiles(courseOps.getScheduleFiles(topic));
    const activeFile = courseOps.getSelectedScheduleFile(topic, scheduleFiles);

    setFiles(scheduleFiles);
    setSelectedFileId(activeFile?.id || '');
  }, [learningSession?.topic]);

  React.useEffect(() => {
    if (!selectedFileId || !learningSession?.topic) {
      return;
    }

    const activeFile = files.find((file) => file.id === selectedFileId);
    setSelectedFile(activeFile || null);

    // Guard against out-of-order resolution: an older request for a previously-selected
    // file must not clobber the model after a newer selection's fetch already applied.
    let cancelled = false;
    // Load the LATEST schedule content from HEAD (not the per-session read snapshot) so edits never
    // start from a commit another machine already superseded, and remember its base sha for commit.
    courseOps.getScheduleTopicContentForEdit(learningSession.topic, selectedFileId).then(({ content, baseSha }) => {
      if (cancelled) return;
      baseShaRef.current = baseSha;
      const parsed = parseScheduleMarkdown(content || '');
      setModel({ ...createEmptyModel(), ...parsed });
      setDirty(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedFileId, files, learningSession?.topic]);

  function updateModel(nextModel) {
    setModel(nextModel);
    setDirty(true);
  }

  function updateWeek(rowId, patch) {
    const nextWeeks = model.weeks.map((row) => (row.id === rowId ? { ...row, ...patch } : row));
    updateModel({ ...model, weeks: nextWeeks });
  }

  function addWeek() {
    const maxWeek = model.weeks.reduce((max, row) => Math.max(max, Number(row.week) || 0), 0);
    const row = {
      id: `week-${Date.now()}`,
      week: maxWeek + 1,
      date: '',
      module: '',
      dueItems: [],
      topicsCovered: [],
      slides: [],
    };
    updateModel({ ...model, weeks: normalizeWeekGroups([...model.weeks, row]) });
  }

  function addSession(weekNumber) {
    const insertAfterIndex = (() => {
      let idx = -1;
      for (let i = 0; i < model.weeks.length; i += 1) {
        if (model.weeks[i].week === weekNumber) {
          idx = i;
        } else if (idx >= 0) {
          break;
        }
      }
      return idx;
    })();

    if (insertAfterIndex < 0) {
      return;
    }

    const row = {
      id: `week-${Date.now()}-${insertAfterIndex}`,
      week: weekNumber,
      date: '',
      module: '',
      dueItems: [],
      topicsCovered: [],
      slides: [],
    };
    const nextWeeks = [...model.weeks];
    nextWeeks.splice(insertAfterIndex + 1, 0, row);
    updateModel({ ...model, weeks: normalizeWeekGroups(nextWeeks) });
  }

  function removeSession(rowId) {
    const nextWeeks = model.weeks.filter((row) => row.id !== rowId);
    updateModel({ ...model, weeks: nextWeeks.length ? normalizeWeekGroups(nextWeeks) : buildWeeks(1) });
  }

  function removeWeek(weekNumber) {
    const nextWeeks = model.weeks.filter((row) => row.week !== weekNumber);
    updateModel({ ...model, weeks: nextWeeks.length ? normalizeWeekGroups(nextWeeks) : buildWeeks(1) });
  }

  function updateLinks(index, patch) {
    const next = [...model.links];
    next[index] = { ...next[index], ...patch };
    updateModel({ ...model, links: next });
  }

  function updateSpecialDay(index, patch) {
    const next = [...model.specialDays];
    next[index] = { ...next[index], ...patch };
    updateModel({ ...model, specialDays: next });
  }

  function addItem(rowId, field, item) {
    const nextWeeks = model.weeks.map((row) => {
      if (row.id !== rowId) return row;
      return {
        ...row,
        [field]: [...row[field], item],
      };
    });
    updateModel({ ...model, weeks: nextWeeks });
  }

  function removeItem(rowId, field, itemId) {
    const nextWeeks = model.weeks.map((row) => {
      if (row.id !== rowId) return row;
      return {
        ...row,
        [field]: row[field].filter((item) => item.id !== itemId),
      };
    });
    updateModel({ ...model, weeks: nextWeeks });
  }

  function updateItem(rowId, field, itemId, patch) {
    const nextWeeks = model.weeks.map((row) => {
      if (row.id !== rowId) return row;
      return {
        ...row,
        [field]: row[field].map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
      };
    });
    updateModel({ ...model, weeks: nextWeeks });
  }

  function addTopicLink(rowId, field, topicId) {
    const topic = learningSession.course.topicFromId(topicId);
    if (!topic || !selectedFile) return;

    const href = buildScheduleTopicHref(topic, learningSession.course.links.gitHub.rawUrl, selectedFile.repoPath, learningSession.course.id);
    if (!href) return;

    const sectionGroup = field === 'dueItems' ? ['dueItems'] : field === 'topicsCovered' ? ['topicsCovered'] : [];
    const hrefAlreadyLinked = (model.weeks || []).some((row) => sectionGroup.some((section) => (row[section] || []).some((item) => item?.href === href)));
    if (hrefAlreadyLinked) {
      return;
    }

    addItem(rowId, field, {
      id: `item-${Date.now()}`,
      text: topic.title,
      href,
    });
  }

  async function reloadLatest() {
    const { content, baseSha } = await courseOps.getScheduleTopicContentForEdit(learningSession.topic, selectedFileId);
    baseShaRef.current = baseSha;
    setModel({ ...createEmptyModel(), ...parseScheduleMarkdown(content || '') });
    setDirty(false);
  }

  async function commit() {
    if (!selectedFile || committing) {
      return;
    }

    setCommitting(true);
    try {
      const markdown = serializeScheduleMarkdown(model);
      const newBaseSha = await courseOps.updateScheduleTopicContent(learningSession.topic, selectedFileId, markdown, undefined, baseShaRef.current);
      if (newBaseSha) baseShaRef.current = newBaseSha;
      setDirty(false);
    } catch (error) {
      if (error?.code === 'github-conflict') {
        const reload = await showConfirm({
          title: 'Schedule changed on the server',
          message: 'This schedule was changed and committed from somewhere else since you opened it, so your changes were NOT saved. Reload the latest version? This replaces your unsaved edits — copy them first if you need them.',
          confirmButtonText: 'Reload latest',
          cancelButtonText: 'Keep editing',
          danger: true,
        });
        if (reload) await reloadLatest();
      } else {
        showAlert({ message: 'Failed to commit schedule changes. Please try again.', type: 'error' });
      }
    } finally {
      setCommitting(false);
    }
  }

  async function discard() {
    if (!selectedFileId) {
      return;
    }
    await reloadLatest();
  }

  async function handleFileChange(event) {
    const nextId = event.target.value;

    if (dirty && !(await showConfirm({ title: 'Discard changes', message: 'Discard unsaved schedule changes?', confirmButtonText: 'Discard', danger: true }))) {
      return;
    }

    setSelectedFileId(nextId);
    courseOps.setSelectedScheduleFile(learningSession.topic, nextId);
  }

  const weekGroups = groupSessionsByWeek(model.weeks || []);
  const topicByRepoPath = React.useMemo(() => {
    const entries = new Map();
    const rawRoot = learningSession?.course?.links?.gitHub?.rawUrl;
    (learningSession?.course?.allTopics || []).forEach((topic) => {
      const repoPath = repoRelativePathFromRawUrl(topic.path, rawRoot);
      if (repoPath) {
        entries.set(repoPath, topic);
      }
    });
    return entries;
  }, [learningSession?.course]);

  const dueLinkedHrefs = React.useMemo(() => {
    const hrefs = new Set();
    (model.weeks || []).forEach((row) => {
      (row.dueItems || []).forEach((item) => {
        if (item?.href) {
          hrefs.add(item.href);
        }
      });
    });
    return hrefs;
  }, [model.weeks]);

  const topicsCoveredLinkedHrefs = React.useMemo(() => {
    const hrefs = new Set();
    (model.weeks || []).forEach((row) => {
      (row.topicsCovered || []).forEach((item) => {
        if (item?.href) {
          hrefs.add(item.href);
        }
      });
    });
    return hrefs;
  }, [model.weeks]);

  function getLinkedTopic(itemHref) {
    if (!itemHref) {
      return null;
    }

    const internalTopicRouteMatch = itemHref.match(/^\/course\/[^/]+\/topic\/([^/?#]+)/);
    if (internalTopicRouteMatch?.[1]) {
      return learningSession?.course?.topicFromId(internalTopicRouteMatch[1]) || null;
    }

    if (!selectedFile?.repoPath) {
      return null;
    }

    const repoPath = resolveRelativeRepoPath(selectedFile.repoPath, itemHref);
    if (!repoPath) {
      return null;
    }

    return topicByRepoPath.get(repoPath) || null;
  }

  function previousSessionDates(rowId) {
    const rows = model.weeks || [];
    const index = rows.findIndex((row) => row.id === rowId);
    return rows.slice(0, Math.max(index, 0)).map((row) => row.date);
  }

  // Where the current drag would land: { overId, position } (position 'before' | 'after' | null to append).
  const [dropTarget, setDropTarget] = React.useState(null);
  const [activeDrag, setActiveDrag] = React.useState(null);
  const lastPointerRef = React.useRef(null);

  React.useEffect(() => {
    if (!activeDrag) return undefined;
    const track = (e) => {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', track, true);
    return () => window.removeEventListener('pointermove', track, true);
  }, [activeDrag]);

  function dropTargetFor(event) {
    const { active, over } = event;
    if (!active || !over || over.id === active.id) return null;
    const accepts = over.data?.current?.accepts;
    if (accepts === 'item' && !over.data.current.itemId) return { overId: over.id, position: null };
    const position = dropPosition(dragPointer(event, lastPointerRef.current), over.rect, accepts === 'item' ? 'x' : 'y');
    return { overId: over.id, position };
  }

  function handleDragMove(event) {
    const next = dropTargetFor(event);
    setDropTarget((current) => (current?.overId === next?.overId && current?.position === next?.position ? current : next));
  }

  function handleDragStart({ active, activatorEvent }) {
    lastPointerRef.current = typeof activatorEvent?.clientX === 'number' ? { x: activatorEvent.clientX, y: activatorEvent.clientY } : null;
    setActiveDrag(active.data.current || null);
    setDropTarget(null);
  }

  function handleDragCancel() {
    setActiveDrag(null);
    setDropTarget(null);
  }

  function handleDragEnd(event) {
    const target = dropTargetFor(event);
    setActiveDrag(null);
    setDropTarget(null);
    if (!target) return;

    const from = event.active.data.current;
    const to = event.over.data.current;
    const rows = model.weeks || [];
    if (from?.type === 'session' && to?.accepts === 'session') {
      const moved = moveSession(rows, from.rowId, to.rowId, target.position);
      if (moved !== rows) updateModel({ ...model, weeks: normalizeWeekGroups(moved) });
      return;
    }
    if (from?.type === 'item' && to?.accepts === 'item') {
      const moved = moveScheduleItem(rows, from, { rowId: to.rowId, field: to.field, overItemId: to.itemId, position: target.position });
      if (moved !== rows) updateModel({ ...model, weeks: moved });
    }
  }

  function renderDragOverlay() {
    if (!activeDrag) return null;
    const rows = model.weeks || [];
    const row = rows.find((r) => r.id === activeDrag.rowId);
    if (!row) return null;
    if (activeDrag.type === 'session') {
      return (
        <div className="inline-flex items-center gap-2 rounded border-l-4 border-l-blue-500 border border-blue-300 bg-blue-50 px-3 py-2 text-xs text-blue-800 shadow-md cursor-grabbing">
          <GripVertical size={14} className="text-blue-400 shrink-0" />
          <span className="font-semibold whitespace-nowrap">{[row.date, row.module].filter(Boolean).join(' · ') || 'Session'}</span>
        </div>
      );
    }
    const item = (row[activeDrag.field] || []).find((entry) => entry.id === activeDrag.itemId);
    if (!item) return null;
    const linkedTopic = getLinkedTopic(item.href);
    return (
      <div className="inline-flex items-center border border-blue-400 bg-blue-100 rounded px-2 py-1 gap-1 shadow-md cursor-grabbing">
        <GripVertical size={10} className="text-blue-400 shrink-0" />
        <span className="text-xs text-blue-700 whitespace-nowrap">{linkedTopic?.title || (item.text || '').trim() || 'Custom item'}</span>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="basis-[47px] p-2 flex items-center justify-between border-b border-gray-200">
        <h1 className="text-lg font-bold text-gray-800">
          Editor <sup className="inline-block w-[1ch] text-center">{dirty ? '*' : ''}</sup>
        </h1>
        <div className="flex items-center gap-2">
          <select value={selectedFileId} onChange={handleFileChange} className="border border-gray-300 rounded px-2 py-1 text-sm">
            {files.map((file) => (
              <option key={file.id} value={file.id}>
                {file.title}
              </option>
            ))}
          </select>
          <button className="px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400 text-xs" onClick={discard} disabled={!dirty || committing}>
            Discard
          </button>
          <button className="w-[96px] px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400 text-xs inline-flex items-center justify-center gap-2" onClick={commit} disabled={!dirty || committing}>
            {committing && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            <span>Commit</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden p-4">
        <div className="flex h-full overflow-hidden min-w-0 border border-gray-200 rounded" ref={splitContainerRef}>
          <div className="h-full overflow-auto min-w-0 shrink-0 p-4" style={{ width: `${editorPanePercent}%` }}>
            <div className="space-y-6">
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-gray-700">External links</h2>
                {model.links.map((link, index) => (
                  <div key={link.id || index} className="flex gap-2 items-center">
                    <input value={link.label || ''} onChange={(e) => updateLinks(index, { label: e.target.value })} placeholder="Label" className="flex-1 border border-gray-300 rounded px-2 py-1 text-sm" />
                    <input value={link.url || ''} onChange={(e) => updateLinks(index, { url: e.target.value })} placeholder="URL" className="flex-1 border border-gray-300 rounded px-2 py-1 text-sm" />
                    <button className="text-xs text-blue-700" onClick={() => updateModel({ ...model, links: model.links.filter((_, i) => i !== index) })}>
                      Remove
                    </button>
                  </div>
                ))}
                <button className="text-xs text-blue-700" onClick={() => updateModel({ ...model, links: [...model.links, { id: `link-${Date.now()}`, label: '', url: '' }] })}>
                  + Add link
                </button>
              </section>

              <section className="space-y-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-gray-700">Weeks</h2>
                </div>

                <DndContext collisionDetection={scheduleCollisionDetection} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragOver={handleDragMove} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                    <div className="space-y-4">
                      {weekGroups.map((group) => (
                        <div key={`week-group-${group.week}`} className="rounded-lg border-2 border-gray-300 bg-gray-50 p-3 space-y-3 shadow-sm">
                          <div className="flex items-center justify-between border-b border-gray-300 pb-2">
                            <div className="inline-flex items-center rounded-full bg-blue-700 px-3 py-1 text-xs font-semibold text-white">Week {group.week}</div>
                            <div className="flex items-center gap-3 text-xs">
                              <button type="button" className="inline-flex items-center justify-center text-blue-700 hover:text-red-600 transition-colors" onClick={() => removeWeek(group.week)} title="Remove week" aria-label="Remove week">
                                <X size={14} />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-3">
                            {group.sessions.map((row, sessionIndex) => (
                              <ScheduleSessionCard key={row.id} row={row} previousDates={previousSessionDates(row.id)} sessionIndex={sessionIndex} learningSession={learningSession} selectedFileRepoPath={selectedFile?.repoPath || ''} dueLinkedHrefs={dueLinkedHrefs} topicsCoveredLinkedHrefs={topicsCoveredLinkedHrefs} updateWeek={updateWeek} removeSession={removeSession} addTopicLink={addTopicLink} addItem={addItem} updateItem={updateItem} removeItem={removeItem} getLinkedTopic={getLinkedTopic} dropTarget={dropTarget} />
                            ))}
                          </div>

                          <button className="text-xs text-blue-700" onClick={() => addSession(group.week)}>
                            + Add session
                          </button>
                        </div>
                      ))}
                    </div>
                  <DragOverlay dropAnimation={null}>{renderDragOverlay()}</DragOverlay>
                </DndContext>
                <button className="text-xs text-blue-700" onClick={addWeek}>
                  + Add week
                </button>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-gray-700">Special days</h2>
                {model.specialDays.map((day, index) => (
                  <div key={day.id || index} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-3 min-w-0 flex items-center gap-2">
                      <ScheduleDateInput textDate={day.dateText} previousDates={model.specialDays.slice(0, index).map((d) => d.dateText)} onChange={(dateText) => updateSpecialDay(index, { dateText })} className="w-[150px] border border-gray-300 rounded px-2 py-1 text-sm" />
                    </div>
                    <input value={day.label || ''} onChange={(e) => updateSpecialDay(index, { label: e.target.value })} placeholder="Label" className="col-span-4 border border-gray-300 rounded px-2 py-1 text-sm" />
                    <input value={day.notes || ''} onChange={(e) => updateSpecialDay(index, { notes: e.target.value })} placeholder="Notes" className="col-span-4 border border-gray-300 rounded px-2 py-1 text-sm" />
                    <button className="col-span-1 text-xs text-blue-700" onClick={() => updateModel({ ...model, specialDays: model.specialDays.filter((_, i) => i !== index) })}>
                      Remove
                    </button>
                  </div>
                ))}
                <button className="text-xs text-blue-700" onClick={() => updateModel({ ...model, specialDays: [...model.specialDays, { id: `sd-${Date.now()}`, dateText: '', label: '', notes: '' }] })}>
                  + Add special day
                </button>
              </section>
            </div>
          </div>

          <Splitter onMove={onEditorPaneMoved} onResized={onEditorPaneResized} minPosition={0} maxPosition={window.innerWidth} />

          <div className="h-full flex-1 min-w-0 overflow-auto border-l border-gray-200 bg-white">
            <div className="markdown-body p-4">
              <Markdown learningSession={learningSession} content={previewMarkdown} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
