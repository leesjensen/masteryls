import React from 'react';
import useModuleState from './hooks/useModuleState';
import ModuleSection from './components/ModuleSection';
import NewModuleButton from './components/NewModuleButton';
import { DndContext, closestCenter } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import Course from './course.js';
import { useProgress } from './contexts/ProgressContext.jsx';
import { parseScheduleMarkdown, getNextScheduleDate, scheduleRowStatus } from './utils/scheduleMarkdown.js';
import { parseTopicHeadings } from './utils/topicHeadings.js';
import { handleSidebarLinkClick } from './utils/linkNavigation.js';
import { useAlert } from './contexts/AlertContext.jsx';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, UserCheck, Layers, ChartArea, X } from 'lucide-react';
import { MasteryPieIcon } from './components/MasteryPie.jsx';
import { deriveProgressSummary } from './utils/progressSummary.js';
import useOnlineStatus from './hooks/useOnlineStatus.js';
import useScheduleSessionSelection from './hooks/useScheduleSessionSelection.js';

function repoRelativePathFromRawUrl(rawUrl, rawRoot) {
  if (!rawUrl || !rawRoot || !rawUrl.startsWith(rawRoot)) {
    return '';
  }

  return rawUrl.slice(rawRoot.length + 1);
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

function formatDueLabel(dates) {
  const compactDates = [];
  dates.forEach((dateText) => {
    const raw = String(dateText || '').trim();
    if (!raw) {
      return;
    }

    // Schedule rows are commonly stored as "Tue Jan 8" or "Tue Jan 8 2026".
    const partsMatch = raw.match(/^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s+\d{4})?$/);
    if (partsMatch) {
      compactDates.push(`${partsMatch[1].slice(0, 3)} ${Number(partsMatch[2])}`);
      return;
    }

    // Support ISO and long-form textual dates like "Sat Apr 4, 2026".
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00`) : new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      compactDates.push(new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(parsed));
      return;
    }

    compactDates.push(raw);
  });

  const uniqueDates = compactDates.filter((date, index) => compactDates.indexOf(date) === index);

  if (!uniqueDates.length) {
    return '';
  }

  if (uniqueDates.length === 1) {
    return uniqueDates[0];
  }

  return `${uniqueDates[0]} (+${uniqueDates.length - 1})`;
}

function Contents({ courseOps, learningSession, editorVisible }) {
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const { showAlert, showConfirm } = useAlert();
  const { openModuleIndexes, toggleModule, openModules } = useModuleState(courseOps, learningSession?.course, learningSession?.topic);
  const { showProgress, updateProgress, hideProgress } = useProgress();
  const [dueDatesByTopicId, setDueDatesByTopicId] = React.useState({});
  // Maps a topic id to 'today' or 'next' when the schedule covers that topic on the current
  // session or the next upcoming one, so the TOC can mirror the schedule's orange/blue highlight.
  const [topicStatusByTopicId, setTopicStatusByTopicId] = React.useState({});
  const [optimisticModules, setOptimisticModules] = React.useState(null);
  const [isReordering, setIsReordering] = React.useState(false);
  // Level-2 headings of the currently-viewed topic, shown indented under it in the TOC so the
  // learner can jump around within the topic. Only markdown topics have them (schedule renders
  // a table, attendance is its own view, video/embedded have no markdown body). The headings are
  // tagged with the topic they were parsed from so that, during the async fetch after a topic
  // switch, the previous topic's headings are never shown under the new topic — the tag won't
  // match the now-current topic until its own headings arrive.
  const [topicHeadings, setTopicHeadings] = React.useState({ topicId: null, items: [] });
  const currentTopic = learningSession?.topic;

  React.useEffect(() => {
    let active = true;
    const topic = currentTopic;
    const nonMarkdown = ['schedule', 'attendance', 'sections', 'mastery', 'video', 'embedded'];
    if (!topic || !topic.path || nonMarkdown.includes(topic.type)) {
      setTopicHeadings({ topicId: topic?.id ?? null, items: [] });
      return undefined;
    }

    courseOps
      .getTopic(topic)
      .then((markdown) => {
        if (active) {
          setTopicHeadings({ topicId: topic.id, items: parseTopicHeadings(markdown) });
        }
      })
      .catch(() => {
        if (active) {
          setTopicHeadings({ topicId: topic.id, items: [] });
        }
      });

    return () => {
      active = false;
    };
  }, [courseOps, currentTopic?.id, currentTopic?.path, currentTopic?.type]);

  // Only surface the headings while they still belong to the current topic; a mismatch (mid-switch)
  // renders nothing rather than the previous topic's list.
  const currentTopicHeadings = topicHeadings.topicId === currentTopic?.id ? topicHeadings.items : [];

  // A schedule session the viewer clicked marks the topics it links to as 'selected' (green),
  // which takes precedence over the today/next tint.
  const sessionSelection = useScheduleSessionSelection(learningSession?.course?.id);
  const displayTopicStatusByTopicId = React.useMemo(() => {
    if (!sessionSelection?.topicIds?.length) return topicStatusByTopicId;
    const merged = { ...topicStatusByTopicId };
    sessionSelection.topicIds.forEach((topicId) => {
      merged[topicId] = 'selected';
    });
    return merged;
  }, [topicStatusByTopicId, sessionSelection]);

  // Expand the modules holding the selected session's topics so the highlight is visible.
  React.useEffect(() => {
    const selectedIds = sessionSelection?.topicIds;
    const modules = learningSession?.course?.modules;
    if (!selectedIds?.length || !Array.isArray(modules)) return;
    const indexes = modules.map((module, index) => ((module.topics || []).some((topic) => selectedIds.includes(topic.id)) ? index : -1)).filter((index) => index !== -1);
    openModules(indexes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionSelection]);

  const scheduleTopic = courseOps.getScheduleTopic(learningSession?.course);
  const offlineReadOnly = Boolean(learningSession?.course?.offlineCached) || !isOnline;
  const attendanceTopic = offlineReadOnly ? null : courseOps.getAttendanceTopic(learningSession?.course);
  const sectionsTopic = offlineReadOnly ? null : courseOps.getSectionsTopic(learningSession?.course);
  const masteryTopic = offlineReadOnly ? null : courseOps.getMasteryTopic(learningSession?.course);
  // Mirror the toolbar's dynamic mastery affordance: show the filling pie when the viewer has a
  // mastery value (a learner), otherwise the generic chart icon (e.g. a staff member with no enrollment).
  const masteryPercent = deriveProgressSummary(learningSession?.enrollment?.progress, learningSession?.course).mastery;
  const masteryHasValue = Number.isFinite(Number(masteryPercent));
  const scheduleFiles = scheduleTopic ? courseOps.getScheduleFiles(scheduleTopic) : [];
  const selectedScheduleFile = scheduleTopic ? courseOps.getSelectedScheduleFile(scheduleTopic, scheduleFiles) : null;

  React.useEffect(() => {
    let active = true;

    async function syncDueDates() {
      if (!learningSession?.course || !scheduleTopic || !selectedScheduleFile) {
        if (active) {
          setDueDatesByTopicId({});
          setTopicStatusByTopicId({});
        }
        return;
      }

      const markdown = await courseOps.getScheduleTopicContent(scheduleTopic, selectedScheduleFile.id);
      if (!active) {
        return;
      }

      const model = parseScheduleMarkdown(markdown || '');
      const topicByRepoPath = new Map();
      const topicByTitle = new Map();
      const rawRoot = learningSession.course.links?.gitHub?.rawUrl;

      learningSession.course.allTopics.forEach((topic) => {
        const repoPath = repoRelativePathFromRawUrl(topic.path, rawRoot);
        if (repoPath) {
          topicByRepoPath.set(repoPath, topic.id);
        }

        if (topic.title) {
          topicByTitle.set(topic.title.trim().toLowerCase(), topic.id);
        }
      });

      // Resolve a schedule cell item (a due assignment or a covered topic) to a course topic id,
      // preferring an explicit link target and falling back to a title match.
      const resolveTopicId = (item) => {
        const href = String(item?.href || '').trim();
        const text = String(item?.text || '').trim();

        if (href) {
          const repoPath = resolveRelativeRepoPath(selectedScheduleFile.repoPath, href);
          const byPath = topicByRepoPath.get(repoPath);
          if (byPath) {
            return byPath;
          }
        }

        return (text && topicByTitle.get(text.toLowerCase())) || null;
      };

      const dueMap = new Map();
      // Promote the single nearest future session to 'next' using the same cross-row computation
      // the schedule table renderer uses, so the TOC and the schedule agree on what "next" is.
      const nextSessionTime = getNextScheduleDate(markdown || '')?.getTime() ?? null;
      const statusMap = {};
      const rows = Array.isArray(model?.weeks) ? model.weeks : [];
      rows.forEach((row) => {
        const date = String(row?.date || '').trim();
        if (!date) {
          return;
        }

        const dueItems = Array.isArray(row?.dueItems) ? row.dueItems : [];
        dueItems.forEach((item) => {
          const topicId = resolveTopicId(item);
          if (!topicId) {
            return;
          }

          if (!dueMap.has(topicId)) {
            dueMap.set(topicId, []);
          }

          const existing = dueMap.get(topicId);
          if (!existing.includes(date)) {
            existing.push(date);
          }
        });

        const rowStatus = scheduleRowStatus(date, nextSessionTime);
        if (rowStatus !== 'today' && rowStatus !== 'next') {
          return;
        }

        const covered = Array.isArray(row?.topicsCovered) ? row.topicsCovered : [];
        covered.forEach((item) => {
          const topicId = resolveTopicId(item);
          if (!topicId) {
            return;
          }

          // 'today' wins if a topic is covered on both today's and the next session's row.
          if (rowStatus === 'today' || !statusMap[topicId]) {
            statusMap[topicId] = rowStatus;
          }
        });
      });

      const nextDueDates = {};
      dueMap.forEach((dates, topicId) => {
        const label = formatDueLabel(dates);
        if (label) {
          nextDueDates[topicId] = label;
        }
      });

      setDueDatesByTopicId(nextDueDates);
      setTopicStatusByTopicId(statusMap);
    }

    syncDueDates().catch(() => {
      if (active) {
        setDueDatesByTopicId({});
        setTopicStatusByTopicId({});
      }
    });

    return () => {
      active = false;
    };
  }, [courseOps, learningSession?.course, scheduleTopic?.id, selectedScheduleFile?.id]);

  React.useEffect(() => {
    setOptimisticModules(null);
    setIsReordering(false);
  }, [learningSession?.course]);

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    if (!active || !over || active.id === over.id || isReordering || !learningSession?.course) return;

    const updatedCourse = Course.copy(learningSession.course);
    const sourceModules = optimisticModules || learningSession.course.modules;
    updatedCourse.modules = sourceModules.map((module) => ({
      ...module,
      topics: [...(module.topics || [])],
    }));

    let fromModuleIdx = -1,
      fromTopicIdx = -1;
    let toModuleIdx = -1,
      toTopicIdx = -1;
    updatedCourse.modules.forEach((mod, mIdx) => {
      mod.topics.forEach((topic, tIdx) => {
        if (topic.id === active.id) {
          fromModuleIdx = mIdx;
          fromTopicIdx = tIdx;
        }
        if (topic.id === over.id) {
          toModuleIdx = mIdx;
          toTopicIdx = tIdx;
        }
      });
    });
    if (fromModuleIdx === -1 || fromTopicIdx === -1 || toModuleIdx === -1 || toTopicIdx === -1) return;

    const [moved] = updatedCourse.modules[fromModuleIdx].topics.splice(fromTopicIdx, 1);
    updatedCourse.modules[toModuleIdx].topics.splice(toTopicIdx, 0, moved);
    updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);

    setOptimisticModules(updatedCourse.modules);
    setIsReordering(true);
    try {
      await courseOps.updateCourseStructure(updatedCourse, null, `move topic '${moved.title}' to module '${updatedCourse.modules[toModuleIdx].title}'`);
    } catch (error) {
      setOptimisticModules(null);
      showAlert({ message: error?.message || 'Unable to reorder topic.', type: 'error' });
    } finally {
      setIsReordering(false);
    }
  };

  if (!learningSession?.course) {
    return <div className="p-4 text-gray-500"></div>;
  }

  const modules = optimisticModules || learningSession?.course?.modules;
  const allTopicIds = modules ? modules.flatMap((m) => m.topics.map((t) => t.id)) : [];
  const hasStubbedTopics = learningSession.course.allTopics.some((topic) => topic.state === 'stub' && topic.description);

  function filterTopicsByState(modulesToFilter) {
    return (modulesToFilter || [])
      .map((module) => ({
        ...module,
        topics: module.topics.filter((topic) => !topic.state || topic.state === 'published'),
      }))
      .filter((module) => module.topics.length > 0);
  }

  async function generateAllTopics() {
    const stubbedTopics = learningSession.course.allTopics.filter((topic) => topic.state === 'stub' && topic.description);
    if (stubbedTopics.length > 0) {
      let cancelled = false;
      showProgress({
        title: 'Generating stubbed topics',
        currentItem: '',
        current: 0,
        total: stubbedTopics.length,
        onCancel: () => {
          cancelled = true;
        },
      });

      try {
        await courseOps.generateTopics(
          stubbedTopics,
          async (topic, index) => {
            const progress = { currentItem: topic.title, current: index };
            updateProgress(progress);
            if (index > 0) {
              await new Promise((resolve) => setTimeout(resolve, 30000));
              updateProgress({ ...progress, currentItem: 'Giving the gerbils a rest...' });
            }
          },
          () => cancelled,
        );
      } finally {
        hideProgress();
      }
    }
  }

  async function createSchedule() {
    if (!learningSession?.course) return;

    try {
      await courseOps.createSchedule('Schedule');
      navigate(`/course/${learningSession.course.id}/schedule`);
    } catch (error) {
      showAlert({ message: error.message || 'Unable to create schedule.', type: 'error' });
    }
  }

  async function deleteSchedule() {
    if (!learningSession?.course) return;
    if (!(await showConfirm({ title: 'Delete schedule', message: 'Delete the course schedule and all schedule files?', confirmButtonText: 'Delete', danger: true }))) {
      return;
    }

    try {
      await courseOps.deleteCourseSchedule();
    } catch (error) {
      showAlert({ message: error.message || 'Unable to delete schedule.', type: 'error' });
    }
  }

  const moduleMap = editorVisible ? modules : filterTopicsByState(modules);
  const moduleJsx = (
    <ul className="list-none p-0">
      {moduleMap.map((module, moduleIndex) => (
        <ModuleSection key={moduleIndex} courseOps={courseOps} learningSession={learningSession} module={module} moduleIndex={moduleIndex} isOpen={openModuleIndexes.includes(moduleIndex)} onToggle={toggleModule} currentTopic={learningSession.topic} editorVisible={editorVisible} dueDatesByTopicId={dueDatesByTopicId} topicStatusByTopicId={displayTopicStatusByTopicId} currentTopicHeadings={currentTopicHeadings} />
      ))}
    </ul>
  );

  return (
    <div id="content" className="h-full overflow-auto p-2 text-sm">
      <nav className="pb-12">
        {masteryTopic && (
          <div className="mb-2 flex items-center gap-2">
            <a
              href={`/course/${learningSession.course.id}/mastery`}
              onClick={(e) => handleSidebarLinkClick(e, { courseOps, courseId: learningSession.course.id, navigate, to: `/course/${learningSession.course.id}/mastery` })}
              className={`mr-1 no-underline cursor-pointer truncate max-w-full whitespace-nowrap overflow-hidden text-ellipsis flex items-center gap-2 ${learningSession.topic?.type === 'mastery' ? 'text-blue-500' : 'text-gray-500 hover:text-blue-500'}`}
            >
              {masteryHasValue ? <MasteryPieIcon percent={masteryPercent} size={14} showNumber={false} /> : <ChartArea size={14} />}
              Mastery
            </a>
          </div>
        )}
        {scheduleTopic && (
          <div className="mb-2 flex items-center justify-between gap-2">
            <a
              href={`/course/${learningSession.course.id}/schedule`}
              onClick={(e) => handleSidebarLinkClick(e, { courseOps, courseId: learningSession.course.id, navigate, to: `/course/${learningSession.course.id}/schedule` })}
              className={`mr-1 no-underline cursor-pointer truncate max-w-full whitespace-nowrap overflow-hidden text-ellipsis flex items-center gap-2 ${learningSession.topic?.type === 'schedule' ? 'text-blue-500' : 'text-gray-500 hover:text-blue-500'}`}
            >
              <CalendarDays size={14} />
              Schedule
            </a>
            {editorVisible && (
              <button onClick={deleteSchedule} className="font-semibold text-gray-400 hover:text-red-600 pr-1" title="Delete schedule" aria-label="Delete schedule">
                <X size={12} />
              </button>
            )}
          </div>
        )}
        {attendanceTopic && (
          <div className="mb-2 flex items-center gap-2">
            <a
              href={`/course/${learningSession.course.id}/attendance`}
              onClick={(e) => handleSidebarLinkClick(e, { courseOps, courseId: learningSession.course.id, navigate, to: `/course/${learningSession.course.id}/attendance` })}
              className={`mr-1 no-underline cursor-pointer truncate max-w-full whitespace-nowrap overflow-hidden text-ellipsis flex items-center gap-2 ${learningSession.topic?.type === 'attendance' ? 'text-blue-500' : 'text-gray-500 hover:text-blue-500'}`}
            >
              <UserCheck size={14} />
              Attendance
            </a>
          </div>
        )}
        {sectionsTopic && (
          <div className="mb-2 flex items-center gap-2">
            <a
              href={`/course/${learningSession.course.id}/sections`}
              onClick={(e) => handleSidebarLinkClick(e, { courseOps, courseId: learningSession.course.id, navigate, to: `/course/${learningSession.course.id}/sections` })}
              className={`mr-1 no-underline cursor-pointer truncate max-w-full whitespace-nowrap overflow-hidden text-ellipsis flex items-center gap-2 ${learningSession.topic?.type === 'sections' ? 'text-blue-500' : 'text-gray-500 hover:text-blue-500'}`}
            >
              <Layers size={14} />
              Terms &amp; Sections
            </a>
          </div>
        )}
        {(masteryTopic || scheduleTopic || attendanceTopic || sectionsTopic) && (
          <div className="mb-2 border-b border-gray-200 dark:border-gray-700" />
        )}
        {editorVisible ? (
          <>
            <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={allTopicIds} strategy={verticalListSortingStrategy}>
                {moduleJsx}
              </SortableContext>
            </DndContext>
            <NewModuleButton courseOps={courseOps} />
            {!scheduleTopic && (
              <div onClick={createSchedule} className="text-gray-400 hover:text-blue-600 text-sm py-1 cursor-pointer">
                + Create schedule
              </div>
            )}
            {hasStubbedTopics && (
              <div onClick={generateAllTopics} className="text-gray-400 hover:text-blue-600 text-sm py-1 cursor-pointer">
                + Generate all stubbed topics
              </div>
            )}
          </>
        ) : (
          moduleJsx
        )}
      </nav>
    </div>
  );
}

export default Contents;
