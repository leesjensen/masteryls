import React from 'react';
import { unescapeDoubleEscapedText } from '../utils/escapedMarkdown';
import ReactDOMServer from 'react-dom/server';
import { makeSimpleAiRequest, aiTopicGenerator, aiExamGenerator, aiEssayInteractionFeedbackGenerator, aiChoiceInteractionFeedbackGenerator, aiWebPageFeedbackGenerator, aiUrlFeedbackGenerator, aiFileInteractionFeedbackGenerator, aiDraScenarioGenerator, aiDraStakeholderResponseGenerator, aiDraEvaluationGenerator, aiDraCoachGenerator, aiInterviewScenarioGenerator, aiInterviewSessionResponseGenerator, aiInterviewEvaluationGenerator, aiInterviewCoachGenerator, aiInterviewJobDescriptionGenerator, aiLearnerFeedbackGenerator, aiTopicDescriptionGenerator } from '../ai/aiContentGenerator';
import Course from '../course';
import MarkdownStatic from '../components/MarkdownStatic';
import { generateId } from '../utils/utils';
import { gitBlobSha } from '../utils/gitBlobSha.js';
import { resolveSnapshotRawUrl, invalidateRawGitHubSnapshot, setRawGitHubSnapshot, replaceRawGitHubRef } from '../utils/githubRawSnapshot.js';
import { fetchWithRetry, fetchTextWithRetry } from '../utils/githubRawFetch.js';
import { buildPromptInteractionRequest, buildAiWebPageGenerationRequest, githubGradeContextFields, resolveAudienceLevel, buildCourseAiContext } from '../utils/aiContext.js';
import { isTopicSummarizable, summarizableTopicText, normalizeTopicDescription } from '../utils/topicDescription.js';
import { extractInteractionMetas, isSubmittableInteractionType, normalizeInteractionIds, parseInteractionMeta } from '../utils/interactionMeta';
import { calculateGraceDays, formatGraceDaysLine, parseScheduleMarkdown, remapScheduleToStartDate, scheduleDateStatus, serializeScheduleMarkdown } from '../utils/scheduleMarkdown';
import { resolveLearnerSchedule } from '../utils/scheduleResolution';
import { createInitialDraMarkdown } from '../utils/draMarkdown';
import { createInitialInterviewMarkdown } from '../utils/interviewMarkdown';
import { summarizeLikertResponses } from '../utils/likertInteraction';
import { mergeRecordedEnrollment } from '../utils/learningSessionMerge.js';
import { markdownToHtml } from '../utils/markdownToHtml';
import { formatDraFeedbackForCanvas } from '../components/instruction/dra/draScore';
import { formatInterviewFeedbackForCanvas } from '../components/instruction/interview/interviewScore';
import { completedInteractionCount } from '../utils/topicProgress';
import { buildScheduleTimingContext, canvasTimestampToPulseDate, comparePulseCanvasDueDates, roundWholePercent, summarizeUpcomingDeadlines } from '../utils/scheduleTiming.js';
import { summarizeLearnerActivity, summarizeSectionAttendance } from '../utils/learnerFeedbackEvidence.js';
import { repairEnrollmentProgressCache } from '../utils/progressCacheRepair';
import { createCourseInternal } from './courseCreation.js';
import { createCanvasSync } from './canvas/canvasSync.js';
import { recordTopicView, recordInteraction, recordPulse, recordUserActive } from '../observability/observability.js';
import { useAlert } from '../contexts/AlertContext.jsx';
import { createCanvasCourseMembershipChecker } from './canvas/canvasMembership.js';
import { createMasteryCanvasSync } from './canvas/masteryCanvasSync.js';
import { buildAttendanceGradeRequest, DEFAULT_ATTENDANCE_POINTS_PER_SESSION, DEFAULT_ATTENDANCE_POINTS_POSSIBLE } from './canvas/attendanceCanvasSync.js';
import { calculateProgressMastery } from '../utils/progressSummary.js';
import { findOfflineCourse, listOfflineCourses, removeOfflineCourse, saveOfflineCourse } from '../utils/offlineCourseStore.js';
import { decoratePulseProgressEvidence, getPulseScheduleDueItems, reconcilePulseCanvasAssignments, reconcileScheduleDeadlinesWithCanvas, summarizeCanvasRosterGrades, summarizePulseAttendance } from '../utils/pulseEvidence.js';
import { canRecordCourseProgress } from '../utils/enrollmentAccess.js';
import { learnerSectionLabel } from '../utils/sectionLabel.js';

function collectOfflineImageUrls(markdown, baseUrl, imageUrls) {
  const references = [
    ...String(markdown || '').matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g),
    ...String(markdown || '').matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi),
  ];
  for (const match of references) {
    try { imageUrls.add(new URL(match[1], baseUrl).href); } catch { /* ignore malformed image refs */ }
  }
}

function rawGitHubPathParts(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.hostname !== 'raw.githubusercontent.com') return null;
    const [owner, repository, ref, ...path] = url.pathname.split('/').filter(Boolean);
    return owner && repository && ref ? { owner, repository, ref, path } : null;
  } catch {
    return null;
  }
}

function isGitCommitSha(ref) {
  return /^[a-f0-9]{40}$/i.test(String(ref || ''));
}

function offlineTopicSnapshotPath(topic, offlinePackage) {
  const savedPath = offlinePackage?.topicSnapshotUrls?.[topic.id] || topic.snapshotPath;
  const savedParts = rawGitHubPathParts(savedPath);
  if (savedParts && isGitCommitSha(savedParts.ref)) return savedPath;

  const topicParts = rawGitHubPathParts(topic.path);
  if (!topicParts) return savedPath || topic.path;

  let snapshotSha = isGitCommitSha(offlinePackage?.snapshotSha) ? offlinePackage.snapshotSha : null;
  if (!snapshotSha) {
    const imageUrls = offlinePackage?.imageUrls || [];
    for (const imageUrl of imageUrls) {
      const imageParts = rawGitHubPathParts(imageUrl);
      if (imageParts?.owner === topicParts.owner && imageParts?.repository === topicParts.repository && isGitCommitSha(imageParts.ref)) {
        snapshotSha = imageParts.ref;
        break;
      }
    }
  }

  if (snapshotSha) return replaceRawGitHubRef(topic.path, snapshotSha);
  return savedPath || topic.path;
}

function offlineEnrollmentSnapshot(enrollment) {
  if (!enrollment) return null;
  return {
    id: enrollment.id,
    catalogId: enrollment.catalogId,
    learnerId: enrollment.learnerId,
    sectionId: enrollment.sectionId || null,
    progress: enrollment.progress || {},
    settings: enrollment.settings || {},
  };
}

const offlineDownloadTasks = new Map();

function signalOfflineDownloadsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('masteryls-offline-courses-changed'));
}

/**
 * @typedef {import('../service/service.ts').default} Service
 */

/**
 * Custom hook for course operations
 * @param {Object} user - The current user object
 * @param {Object} learningSession - The current learning session
 * @param {Function} setUser - Function to update user state
 * @param {Service} service - The service instance with GitHub operations
 * @param {Object} course - The current course object
 * @param {Function} setLearningSession - Function to update learning session state
 */
function useCourseOperations(user, setUser, service, learningSession, setLearningSession, setSettings, observeSession = null) {
  const { showAlert } = useAlert();
  const courseCache = React.useRef(new Map());
  const courseLoadPromises = React.useRef(new Map());
  const discussionToggleHandler = React.useRef(null);
  const canvasMembershipChecker = React.useRef(createCanvasCourseMembershipChecker({ checkLearnerEligibility: (params) => service.checkCanvasGradebookEligibility(params) }));
  // Coalesces posting course mastery to the Canvas "Reading interactions" assignment so frequent
  // mastery changes don't hammer Canvas (on-change + debounce + flush). See masteryCanvasSync.js.
  const masteryCanvasSync = React.useRef(createMasteryCanvasSync({ post: (params) => service.makeCanvasGradebookRequest(params) }));

  // Course-level Canvas gradebook eligibility. This is the expensive, async part
  // (is the learner a student in the linked Canvas course?) and depends only on
  // the course + user, so it is resolved once per course entry rather than on
  // every topic/interaction mount. Cheap per-topic gating (project topic, not
  // read-only) is applied by the interaction components that consume this.
  const [canSubmitToCanvasGradebook, setCanSubmitToCanvasGradebook] = React.useState(false);
  const eligibilityCanvasCourseId = learningSession?.course?.externalRefs?.canvasCourseId;
  React.useEffect(() => {
    let active = true;
    (async () => {
      if (!eligibilityCanvasCourseId || !user || learningSession?.course?.offlineCached || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        if (active) setCanSubmitToCanvasGradebook(false);
        return;
      }
      const eligible = await isLearnerInCanvasCourse(user, learningSession?.course);
      if (active) setCanSubmitToCanvasGradebook(eligible === true);
    })();
    return () => {
      active = false;
    };
  }, [eligibilityCanvasCourseId, user?.id]);

  // Force any pending mastery post when the learner leaves the page or switches topics, so the
  // last debounced value always lands even if the debounce window hasn't elapsed.
  React.useEffect(() => {
    const flush = () => masteryCanvasSync.current.flush();
    const onOnline = () => flush();
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) flush();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [learningSession?.topic?.id]);

  function getWorkingCourse() {
    const courseId = learningSession?.course?.id;
    if (!courseId) {
      return learningSession?.course;
    }
    return courseCache.current.get(courseId) || learningSession.course;
  }

  async function login(user) {
    setUser(user);
  }

  async function logout() {
    await addProgress(null, null, 'userLogout', 0, { method: 'inApp' });
    setUser(null);
    service.logout();
  }

  async function updateUserProfile({ name, email }) {
    const result = await service.updateUserProfile({ name, email });
    if (result?.user) {
      setUser(result.user);
    }
    return result;
  }

  function getEnrollmentUiSettings(courseId) {
    return service.getEnrollmentUiSettings(courseId);
  }

  function saveEnrollmentUiSettings(courseId, updatedSettings) {
    if (courseId) {
      const settings = service.saveEnrollmentUiSettings(courseId, updatedSettings);
      setSettings(settings);
      return settings;
    }
    return {};
  }

  // Toggle the per-enrollment pulse-reminder opt-out (DB `enrollment.settings.pulsePromptsDisabled`).
  // Merges onto existing settings and updates the live session enrollment so the banner/toggle reflect
  // the change immediately.
  async function setEnrollmentPulsePromptsDisabled(enrollment, disabled) {
    if (!enrollment?.id) return;
    const nextSettings = { ...(enrollment.settings || {}), pulsePromptsDisabled: disabled };
    await service.setEnrollmentSettings(enrollment.id, nextSettings);
    if (learningSession?.enrollment?.id === enrollment.id) {
      setLearningSession({ ...learningSession, enrollment: { ...learningSession.enrollment, settings: nextSettings } });
    }
  }

  function toggleSidebar() {
    if (learningSession?.course) {
      const settings = getEnrollmentUiSettings(learningSession.course.id);

      let visible = 'end';
      if (window.innerWidth < 400) {
        visible = settings.sidebarVisible === 'end' ? 'start' : 'end';
      } else {
        visible = settings.sidebarVisible === 'start' ? 'split' : settings.sidebarVisible === 'end' ? 'split' : 'start';
      }

      saveEnrollmentUiSettings(learningSession.course.id, { sidebarVisible: visible });
      setSettings((prev) => ({ ...prev, sidebarVisible: visible }));
    }
  }

  function setDiscussionToggleHandler(handler) {
    discussionToggleHandler.current = handler || null;
  }

  function toggleDiscussion() {
    discussionToggleHandler.current?.();
  }

  function courseCatalog() {
    const unfilteredCatalog = service.courseCatalog();
    return unfilteredCatalog.filter((entry) => entry.settings?.state === 'published' || user?.isEditor(entry.id));
  }

  async function getTemplateRepositories(gitHubAccount) {
    const token = user.getSetting('gitHubToken');

    return service.getTemplateRepositories(token, gitHubAccount);
  }

  async function createCourse(generateWithAi, sourceAccount, sourceRepo, catalogEntry, gitHubToken, setUpdateMessage) {
    return createCourseInternal(service, user, generateWithAi, sourceAccount, sourceRepo, catalogEntry, gitHubToken, setUpdateMessage);
  }

  async function getCourse(courseId) {
    const courseEntry = service.catalogEntry(courseId);
    if (!courseEntry) {
      return null;
    }

    const isPublished = courseEntry.settings?.state === 'published';
    const canEditCourse = user?.isEditor(courseId);
    let isEnrolledLearner = false;
    if (!isPublished && !canEditCourse && user?.id) {
      isEnrolledLearner = Boolean(await findOfflineCourse(courseId, user.id));
      if (!isEnrolledLearner && (typeof navigator === 'undefined' || navigator.onLine)) {
        const enrollment = await service.enrollment(user.id, courseId);
        isEnrolledLearner = !!enrollment;
      }
    }

    if (!isPublished && !canEditCourse && !isEnrolledLearner) {
      return null;
    }

    const cachedCourse = courseCache.current.get(courseId);
    if (cachedCourse && (!cachedCourse.offlineCached || (typeof navigator !== 'undefined' && !navigator.onLine))) {
      return cachedCourse;
    }
    // A course opened from its saved package stays in this session's cache after reconnecting.
    // Drop that copy so the online route can reload current course data and clear offline mode.
    if (cachedCourse?.offlineCached && (typeof navigator === 'undefined' || navigator.onLine)) {
      courseCache.current.delete(courseId);
    }
    if (courseLoadPromises.current.has(courseId)) return courseLoadPromises.current.get(courseId);

    const loadPromise = (async () => {
      const useOfflinePackage = async () => {
        const cached = await findOfflineCourse(courseId, user?.id);
        if (!cached?.course) return null;
        const offlineCourse = new Course(cached.course);
        for (const topic of offlineCourse.allTopics) {
          topic.snapshotPath = offlineTopicSnapshotPath(topic, cached);
        }
        offlineCourse.offlineCached = true;
        offlineCourse.sections = cached.sections || [];
        offlineCourse.terms = cached.terms || [];
        offlineCourse.schedules = cached.schedules || [];
        offlineCourse.markdownCache = new Map();
        courseCache.current.set(courseId, offlineCourse);
        return offlineCourse;
      };
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return useOfflinePackage();
      }
      let course;
      try {
        course = await Course.load(courseEntry, {
          snapshotRefResolver: async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }),
        });
      } catch (error) {
        const cached = await useOfflinePackage();
        if (cached) return cached;
        throw error;
      }
      if (!course) return useOfflinePackage();
      if (course) {
        // Attach the DB-backed Term/Schedule/Section rows so schedule resolution can derive a
        // learner's schedule from their section. Best-effort: a failure leaves these empty and the
        // legacy course.json schedule-file path is used (dual-read fallback).
        try {
          if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Offline');
          // Terms label the learner's section ("Winter 2027 · Section 1 online"); a failure there
          // must not lose the sections and schedules, which drive schedule resolution.
          const [sections, schedules, terms] = await Promise.all([service.getCourseSections(courseId), service.getCourseSchedules(courseId), service.getCourseTerms(courseId).catch(() => [])]);
          course.sections = sections;
          course.schedules = schedules;
          course.terms = terms;
        } catch {
          course.sections = [];
          course.schedules = [];
          course.terms = [];
        }
        courseCache.current.set(courseId, course);
      }
      return course;
    })();
    courseLoadPromises.current.set(courseId, loadPromise);
    try {
      return await loadPromise;
    } finally {
      if (courseLoadPromises.current.get(courseId) === loadPromise) courseLoadPromises.current.delete(courseId);
    }
  }

  async function searchCourse(query) {
    if (!learningSession?.course || !user) return { query, matches: [] };

    const result = await service.searchCourse(learningSession.course.id, query);

    return { query, matches: transformSearchResults(result) };
  }

  async function reindexCourse(courseId) {
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course not found for indexing.');

    // We may repair the per-topic interaction manifest in course.json (see below), so
    // build an editable copy and track whether anything changed.
    const updatedCourse = Course.copy(course);
    let manifestsFixed = 0;

    const topics = [];
    for (const topic of course.allTopics) {
      if (topic?.state === 'stub') {
        continue;
      }
      const raw = await getTopic(topic);

      // Reconcile the interaction manifest from the RAW markdown (before the cleaning
      // below strips the ```masteryls fences). This re-derives what an editor commit would
      // have written, repairing topics whose interactions were authored outside the editor.
      // Only when content actually loaded — a failed/empty fetch must never wipe a manifest.
      if (typeof raw === 'string' && raw.trim().length > 0 && topic.type !== 'embedded' && topic.type !== 'video' && topic.type !== 'schedule') {
        const nextInteractions = _extractInteractionIds(raw);
        const current = Array.isArray(topic.interactions) ? topic.interactions : [];
        if (!_areStringArraysEqual(current, nextInteractions)) {
          const target = updatedCourse.topicFromId(topic.id);
          if (target) {
            target.interactions = nextInteractions;
            manifestsFixed += 1;
          }
        }
      }

      const content = cleanMarkdownForIndexing(raw);
      if (content && content.length > 0) {
        topics.push({ id: topic.id, content });
      }
    }

    if (topics.length > 0) {
      await service.indexCourse(courseId, topics);
    }

    if (manifestsFixed > 0) {
      const token = user.getSetting('gitHubToken', courseId);
      if (!token) {
        throw new Error('A GitHub token is required to repair the course interaction manifests.');
      }
      await _updateCourseStructure(token, updatedCourse, 'reindex(course) sync interaction manifests');
      // Keep the active session in sync so a later structure write cannot re-persist the
      // stale (empty) manifests we just repaired.
      if (learningSession?.course?.id === courseId) {
        setLearningSession({ ...learningSession, course: updatedCourse });
      }
    }

    return { topicsIndexed: topics.length, manifestsFixed };
  }

  /**
   * Replaces every summarizable topic's course.json description with an AI-generated one-paragraph
   * summary of its content, committing course.json once at the end. Stub topics are skipped (their
   * description is the prompt for generating their content), as are embeds/schedules/assessment
   * definitions and topics with too little content. A topic whose fetch or generation fails keeps its
   * existing description and is counted in `failed`.
   * @param {string} courseId
   * @param {{ onProgress?: (p: { done: number, total: number, current: string }) => void, concurrency?: number }} [options]
   *   onProgress fires once up front (done 0, so the total is known immediately), as each topic starts
   *   (`current` = its title), and as each finishes.
   * @returns {Promise<{ updated: number, unchanged: number, skipped: number, failed: number, total: number }>}
   */
  async function regenerateTopicDescriptions(courseId, { onProgress, concurrency = 3 } = {}) {
    const token = user.getSetting('gitHubToken', courseId);
    if (!token) {
      throw new Error('A GitHub token is required to update topic descriptions.');
    }
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course not found.');

    const updatedCourse = Course.copy(course);
    const candidates = course.allTopics.filter(isTopicSummarizable);
    const result = { updated: 0, unchanged: 0, skipped: course.allTopics.length - candidates.length, failed: 0, total: candidates.length };
    let done = 0;
    let next = 0;
    const report = (current = '') => onProgress?.({ done, total: candidates.length, current });
    report();

    async function summarize(topic) {
      report(topic.title || '');
      try {
        const text = summarizableTopicText(await getTopic(topic));
        if (!text) {
          result.skipped += 1;
          return;
        }
        const description = normalizeTopicDescription(await aiTopicDescriptionGenerator(text, buildCourseAiContext(course, topic)));
        if (!description) {
          result.failed += 1;
          return;
        }
        const target = updatedCourse.topicFromId(topic.id);
        if (!target || target.description === description) {
          result.unchanged += 1;
          return;
        }
        target.description = description;
        result.updated += 1;
      } catch {
        result.failed += 1;
      } finally {
        done += 1;
        report(done < candidates.length ? topic.title || '' : '');
      }
    }

    // A small worker pool: faster than one-at-a-time without flooding the AI endpoint.
    const workers = Array.from({ length: Math.max(1, Math.min(concurrency, candidates.length)) }, async () => {
      while (next < candidates.length) {
        await summarize(candidates[next++]);
      }
    });
    await Promise.all(workers);

    if (result.updated > 0) {
      await _updateCourseStructure(token, updatedCourse, 'update(course) AI topic description summaries');
      if (learningSession?.course?.id === courseId) {
        setLearningSession({ ...learningSession, course: updatedCourse });
      }
    }
    return result;
  }

  // Single-topic version of regenerateTopicDescriptions, for the topic editor: summarizes the given
  // markdown (the editor's current text, so uncommitted major changes are reflected) with the same
  // AI generator + normalization. Returns '' when the content is too short to summarize.
  async function generateTopicDescription(topic, markdown) {
    const course = learningSession?.course;
    if (!course || !topic) throw new Error('No topic is open.');
    const text = summarizableTopicText(markdown);
    if (!text) return '';
    return normalizeTopicDescription(await aiTopicDescriptionGenerator(text, buildCourseAiContext(course, topic)));
  }

  // Replaces one topic's course.json `description` (no other structure changes).
  async function updateTopicDescription(topicId, description) {
    const course = learningSession?.course;
    if (!course) throw new Error('No course is open.');
    const token = user.getSetting('gitHubToken', course.id);
    if (!user.isEditor(course.id) || !token) {
      throw new Error('A GitHub token is required to update the topic description.');
    }
    const updatedCourse = Course.copy(course);
    const target = updatedCourse.topicFromId(topicId);
    if (!target) throw new Error('Topic not found.');
    const nextDescription = String(description || '').trim();
    if (target.description === nextDescription) return;
    target.description = nextDescription;
    const savedCourse = await _updateCourseStructure(token, updatedCourse, `update(course) description for topic ${target.title}`);
    const currentTopic = learningSession?.topic;
    setLearningSession({
      ...learningSession,
      course: savedCourse,
      topic: currentTopic?.id === topicId ? { ...currentTopic, description: nextDescription } : currentTopic,
    });
  }

  function cleanMarkdownForIndexing(md) {
    let text = md;

    // Remove code blocks (```...``` and single backticks)
    text = text.replace(/```[\s\S]*?```/g, '');
    text = text.replace(/`[^`]+`/g, '');

    // Remove HTML tags
    text = text.replace(/<[^>]+>/g, '');

    // Remove images ![alt](url)
    text = text.replace(/!\[([^\]]*)\]\([^\)]+\)/g, '$1');

    // Remove links [text](url) but keep the text
    text = text.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1');

    // Remove footnote references [^1]
    text = text.replace(/\[\^\d+\]/g, '');

    // Remove headers (#, ##, etc.)
    text = text.replace(/^#{1,6}\s+/gm, '');

    // Remove horizontal rules
    text = text.replace(/^[-*_]{3,}$/gm, '');

    // Remove bold and italic (**text**, *text*, __text__, _text_)
    text = text.replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1');

    // Remove strikethrough (~~text~~)
    text = text.replace(/~~([^~]+)~~/g, '$1');

    // Remove task list markers (- [ ] or - [x])
    text = text.replace(/^-\s+\[[ x]\]\s+/gm, '');

    // Remove list markers (-, *, +, 1., 2., etc.)
    text = text.replace(/^[\s]*[-*+]\s+/gm, '');
    text = text.replace(/^[\s]*\d+\.\s+/gm, '');

    // Remove blockquote markers (>)
    text = text.replace(/^>\s*/gm, '');

    // Remove table formatting (|)
    text = text.replace(/\|/g, ' ');

    // Remove mentions (@username)
    text = text.replace(/@[\w-]+/g, '');

    // Remove issue/PR references (#123, user/repo#123)
    text = text.replace(/[\w-]+\/[\w-]+#\d+/g, '');
    text = text.replace(/#\d+/g, '');

    // Remove emoji shortcodes (:smile:, :rocket:, etc.)
    text = text.replace(/:[a-z_+-]+:/g, '');

    // Remove color codes (#0969DA)
    text = text.replace(/#[0-9A-Fa-f]{6}/g, '');

    // Normalize whitespace (multiple spaces, tabs, newlines)
    text = text.replace(/\s+/g, ' ').trim();

    return text.trim();
  }

  function transformSearchResults(results) {
    const transformedResults = results.map((item) => ({
      topic: learningSession.course.topicFromId(item.id),
      headlines: item.headline.split(' ... '),
    }));

    return transformedResults.filter((res) => res.topic);
  }

  function setCurrentCourse(updatedCourse) {
    if (updatedCourse) {
      courseCache.current.delete(updatedCourse.id);
      // Keep the session's enrollment (and observe state) for the same course. Saving course Settings
      // used to replace the session with { course, topic }, dropping the editor's enrollment, so
      // progress until the next route change was recorded without one.
      setLearningSession((prev) => {
        const sameCourse = prev?.course?.id === updatedCourse.id;
        return { ...(sameCourse ? prev : {}), course: updatedCourse, topic: updatedCourse.allTopics[0] };
      });
    } else if (learningSession?.course) {
      courseCache.current.delete(learningSession.course.id);
      setLearningSession(null);
    }
  }

  async function updateCourseStructure(course, updatedTopic, commitMessage = 'update course structure') {
    const token = user.getSetting('gitHubToken', course.id);
    if (user.isEditor(course.id) && token) {
      const updatedCourse = await _updateCourseStructure(token, course, commitMessage);
      const topic = updatedTopic || learningSession?.topic;
      if (topic) {
        setLearningSession({ ...learningSession, course: updatedCourse, topic });
      }
    }
  }

  async function _updateCourseStructure(token, course, commitMessage = 'update course structure') {
    const schedule = course.schedule
      ? {
          id: course.schedule.id || generateId(),
          files: Array.isArray(course.schedule.files)
            ? course.schedule.files.map((file) => ({
                id: file.id,
                title: file.title,
                path: String(file.path || '').replace(`${course.links.gitHub.rawUrl}/`, ''),
                default: Boolean(file.default),
                state: file.state,
                // Legacy, read-only metadata that older course.json schedule files may carry
                // (which term/dates a schedule covers). Date ranges are now owned by the DB
                // `schedule` row and edited in the Terms & Sections view; this only preserves
                // any pre-existing values so a course.json rewrite never drops them.
                startDate: file.startDate || undefined,
                endDate: file.endDate || undefined,
              }))
            : [],
        }
      : undefined;

    const courseData = {
      title: course.title,
      links: course.links ? Object.fromEntries(Object.entries(course.links).filter(([key]) => key !== 'gitHub')) : undefined,
      externalRefs: course.externalRefs,
      schedule,
      modules: course.modules.map((module) => ({
        title: module.title,
        externalRefs: module.externalRefs,
        topics: module.topics.map((topic) => ({
          title: topic.title,
          type: topic.type,
          points: topic.points,
          path: topic.path.replace(`${course.links.gitHub.rawUrl}/`, ''),
          id: topic.id || generateId(),
          state: topic.state,
          interactions: topic.interactions,
          description: topic.description,
          externalRefs: topic.externalRefs,
        })),
      })),
    };

    const courseJson = JSON.stringify(courseData, null, 2);
    const gitHubUrl = `${course.links.gitHub.apiUrl}/course.json`;

    const commitSha = await service.updateGitHubFile(gitHubUrl, courseJson, token, commitMessage);
    await service.saveCatalogEntry({ id: course.id, gitHub: { ...course.gitHub } });
    invalidateCourseReadCache(course, commitSha);
    courseCache.current.set(course.id, course);

    return course;
  }

  function defaultPointsForTopicType(topicType) {
    if (topicType === 'exam') {
      return 200;
    }
    if (topicType === 'project' || topicType === 'dra' || topicType === 'interview') {
      return 100;
    }
    return undefined;
  }

  async function addModule(title) {
    if (!learningSession?.course) return;
    if (!title.trim()) return;
    const updatedCourse = Course.copy(learningSession.course);
    updatedCourse.modules.push({
      id: generateId(),
      title: title.trim(),
      topics: [],
    });
    updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);

    await updateCourseStructure(updatedCourse, null, `add(module) ${title.trim()}`);
  }

  async function renameModule(moduleIndex, newTitle) {
    if (!newTitle || !newTitle.trim()) return;
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const updatedCourse = Course.copy(course);
    const mod = updatedCourse.modules[moduleIndex];
    if (!mod) return;
    mod.title = newTitle.trim();
    updatedCourse.modules[moduleIndex] = mod;
    updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);

    await updateCourseStructure(updatedCourse, null, `rename(module) ${mod.title}`);
  }

  async function removeModule(moduleIndex) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const mod = course.modules[moduleIndex];
    if (!mod) return;

    // Remove topics in reverse order to avoid index shifting
    for (let i = mod.topics.length - 1; i >= 0; i--) {
      const topic = mod.topics[i];
      await removeTopic(moduleIndex, i, course, topic);
    }

    // Remove the module itself and commit
    const updatedCourse = Course.copy(learningSession.course);
    updatedCourse.modules.splice(moduleIndex, 1);
    updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);
    await updateCourseStructure(updatedCourse, null, `remove(module) ${mod.title}`);
  }

  async function generateTopic(topicId, prompt) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const token = user.getSetting('gitHubToken', course.id);
    if (user.isEditor(course.id) && token) {
      try {
        const updatedCourse = Course.copy(course);
        const topic = updatedCourse.topicFromId(topicId);
        topic.description = prompt;
        topic.state = 'published';

        const basicContent = await generateTopicContent(topic, prompt, updatedCourse);
        if (basicContent) {
          const gitHubUrl = topic.path.replace(course.links.gitHub.rawUrl, course.links.gitHub.apiUrl);
          await service.updateGitHubFile(gitHubUrl, basicContent, token, `add(topic) ${topic.title}`);
        }

        await updateCourseStructure(updatedCourse, topic, `add(course) topic '${topic.title}'`);
      } catch (error) {
        throw new Error(`Failed to generate topic. ${error.message}`);
      }
    }
  }

  async function generateTopics(topicList, progressCallback, isCancelled) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const token = user.getSetting('gitHubToken', course.id);
    if (user.isEditor(course.id) && token) {
      try {
        const updatedCourse = Course.copy(course);
        for (let i = 0; i < topicList.length && !isCancelled(); i++) {
          const topic = updatedCourse.topicFromId(topicList[i].id);
          progressCallback && (await progressCallback(topic, i));
          topic.state = 'published';

          const basicContent = await generateTopicContent(topic, topic.description, updatedCourse);
          if (basicContent) {
            console.log('Generated content:', basicContent.substring(0, 200) + '...');
            const gitHubUrl = topic.path.replace(course.links.gitHub.rawUrl, course.links.gitHub.apiUrl);
            await service.updateGitHubFile(gitHubUrl, basicContent, token, `add(topic) ${topic.title}`);
          }
        }

        await updateCourseStructure(updatedCourse, null, `add(course) topics`);
      } catch (error) {
        throw new Error(`Failed to generate topics. ${error.message}`);
      }
    }
  }

  async function addTopic(moduleIndex, topicTitle, topicDescription, topicType, topicPoints) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    topicTitle = topicTitle.trim();
    topicType = topicType || 'instruction';
    if (!topicTitle) return;
    if (topicType === 'schedule') {
      throw new Error('Schedule is managed at the course level and cannot be created as a topic.');
    }

    const token = user.getSetting('gitHubToken', course.id);
    if (user.isEditor(course.id) && token) {
      try {
        const updatedCourse = Course.copy(course);
        const existingPaths = new Set(updatedCourse.allTopics.map((topic) => topic.path));
        const basePath = _generateTopicPath(course, topicTitle, topicDescription, topicType);
        const resolvedPath = _resolveUniqueTopicPath(course, basePath, existingPaths);

        const newTopic = {
          id: generateId(),
          title: topicTitle,
          type: topicType,
          points: topicPoints ?? defaultPointsForTopicType(topicType),
          path: resolvedPath,
          description: topicDescription,
        };

        const module = updatedCourse.modules[moduleIndex];
        module.topics.push(newTopic);

        updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);

        const basicContent = await generateTopicContent(newTopic, topicDescription, updatedCourse);
        if (basicContent) {
          const gitHubUrl = newTopic.path.replace(course.links.gitHub.rawUrl, course.links.gitHub.apiUrl);
          await service.commitGitHubFile(gitHubUrl, basicContent, token, `add(topic) ${newTopic.title}`);
        }

        await updateCourseStructure(updatedCourse, newTopic, `add(course) topic '${newTopic.title}'`);
      } catch (error) {
        showAlert({ message: `Failed to add topic: ${error.message}`, type: 'error' });
      }
    }
  }

  async function getTopic(topic, commit = null) {
    if (!topic || topic?.type === 'video' || topic?.type === 'embedded') return '';

    if (learningSession?.course?.offlineCached || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const cached = await findOfflineCourse(learningSession?.course?.id, user?.id);
      if (cached) topic.snapshotPath = offlineTopicSnapshotPath(topic, cached);
      return cached?.contents?.[topic.id] || '';
    }

    let url = topic.path;
    if (commit) {
      url = topic.path.replace(/(\/main\/)/, `/${commit}/`);
    } else {
      const token = user?.getSetting?.('gitHubToken', learningSession?.course?.id);
      url = await resolveSnapshotRawUrl(topic.path, token, async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }));
    }

    topic.snapshotPath = url;

    if (learningSession?.course && learningSession.course.markdownCache.has(url)) {
      return learningSession.course.markdownCache.get(url);
    }

    // Retries brief GitHub failures and throws if the file still can't be read, so an error page is
    // never cached or shown as the topic.
    const markdown = await fetchTextWithRetry(url);
    if (learningSession?.course) {
      learningSession.course.markdownCache.set(url, markdown);
    }

    return markdown;
  }

  function downloadCourseOffline(courseId, enrollment = null) {
    const taskKey = `${user?.id || 'anonymous'}:${courseId}`;
    if (offlineDownloadTasks.has(taskKey)) return offlineDownloadTasks.get(taskKey);
    const task = performOfflineCourseDownload(courseId, enrollment).finally(() => {
      if (offlineDownloadTasks.get(taskKey) === task) offlineDownloadTasks.delete(taskKey);
      signalOfflineDownloadsChanged();
    });
    offlineDownloadTasks.set(taskKey, task);
    signalOfflineDownloadsChanged();
    return task;
  }

  function isOfflineCourseDownloading(courseId) {
    return offlineDownloadTasks.has(`${user?.id || 'anonymous'}:${courseId}`);
  }

  async function performOfflineCourseDownload(courseId, enrollment = null) {
    if (!navigator.onLine || !user?.id) throw new Error('Connect to the internet and sign in to download a course.');
    const previousPackage = await findOfflineCourse(courseId, user.id);
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course is unavailable.');
    const catalogEntry = service.catalogEntry(courseId);
    const contents = {};
    const topicSnapshotUrls = {};
    const imageUrls = new Set();
    let imageBytes = 0;
    for (const topic of course.allTopics) {
      if (topic.state === 'published' && !['video', 'embedded'].includes(topic.type)) {
        const markdown = await getTopic(topic);
        contents[topic.id] = markdown;
        topicSnapshotUrls[topic.id] = topic.snapshotPath || topic.path;
        collectOfflineImageUrls(markdown, topicSnapshotUrls[topic.id], imageUrls);
      }
    }
    const scheduleTopic = getScheduleTopic(course, enrollment?.sectionId);
    const scheduleFiles = scheduleTopic ? getScheduleFiles(scheduleTopic, course, enrollment?.sectionId) : [];
    const scheduleContent = {};
    const scheduleSnapshotUrls = {};
    for (const file of scheduleFiles) {
      scheduleContent[file.id] = await getScheduleTopicContent(scheduleTopic, file.id, false, course, enrollment?.sectionId || null);
      scheduleSnapshotUrls[file.id] = scheduleTopic.snapshotPath || file.rawUrl;
      collectOfflineImageUrls(scheduleContent[file.id], scheduleSnapshotUrls[file.id], imageUrls);
    }
    for (const url of imageUrls) {
      try {
        let response;
        try { response = await fetchWithRetry(url); }
        catch { response = await fetch(url, { mode: 'no-cors' }); }
        if (response.ok || response.type === 'opaque') {
          const image = response.clone();
          if (typeof caches !== 'undefined') await (await caches.open('static-assets')).put(url, image);
          const declaredSize = Number(response.headers.get('content-length'));
          imageBytes += Number.isFinite(declaredSize) && declaredSize > 0 ? declaredSize : (await response.blob()).size;
        }
      } catch { /* an image may be unavailable offline; the text remains useful */ }
    }
    const publishedModules = (course.modules || []).map((module) => ({
      ...module,
      topics: (module.topics || []).filter((topic) => topic.state === 'published' && !['video', 'embedded'].includes(topic.type)),
    })).filter((module) => module.topics.length > 0);
    const serialCourse = { ...course, modules: publishedModules, allTopics: undefined, markdownCache: undefined };
    const sizeBytes = new Blob([JSON.stringify({ serialCourse, contents, scheduleContent })]).size + imageBytes;
    const enrollmentSnapshot = offlineEnrollmentSnapshot(enrollment);
    const snapshotPath = course.allTopics.find((topic) => topicSnapshotUrls[topic.id])?.snapshotPath;
    const snapshotSha = rawGitHubPathParts(snapshotPath)?.ref || '';
    await saveOfflineCourse({ courseId, ownerId: user.id, sectionId: enrollment?.sectionId || null, enrollment: enrollmentSnapshot, catalogEntry, course: serialCourse, contents, topicSnapshotUrls, scheduleFiles, scheduleContent, scheduleSnapshotUrls, sections: course.sections || [], schedules: course.schedules || [], terms: course.terms || [], imageUrls: [...imageUrls], snapshotSha, downloadedAt: new Date().toISOString(), sizeBytes });
    if (previousPackage && typeof caches !== 'undefined') {
      const referencedImages = new Set((await listOfflineCourses()).flatMap((item) => item.imageUrls || []));
      const cache = await caches.open('static-assets');
      for (const url of previousPackage.imageUrls || []) if (!referencedImages.has(url)) await cache.delete(url);
    }
    signalOfflineDownloadsChanged();
    return { sizeBytes };
  }

  async function getOfflineCourses() { return (await listOfflineCourses()).filter((item) => item.ownerId === user?.id); }
  async function updateOfflineEnrollmentSnapshot(courseId, enrollment) {
    const existing = await findOfflineCourse(courseId, user?.id);
    if (!existing || !enrollment) return;
    await saveOfflineCourse({ ...existing, enrollment: offlineEnrollmentSnapshot(enrollment) });
  }
  async function deleteOfflineCourse(courseId) {
    const existing = await findOfflineCourse(courseId, user?.id);
    if (!existing) return;
    await removeOfflineCourse(courseId, user.id);
    if (typeof caches !== 'undefined') {
      const remainingImageUrls = new Set((await listOfflineCourses()).flatMap((item) => item.imageUrls || []));
      const cache = await caches.open('static-assets');
      for (const url of existing.imageUrls || []) {
        if (!remainingImageUrls.has(url)) await cache.delete(url);
      }
    }
    signalOfflineDownloadsChanged();
  }

  // Load a topic's LATEST content (default-branch HEAD, bypassing the per-session read snapshot) plus
  // the blob sha it is based on, for the editor. Loading HEAD means edit mode starts from the newest
  // commit even if another machine pushed after this session loaded; the sha is passed back on commit
  // so a concurrent push is detected (optimistic concurrency) rather than silently overwritten.
  async function getTopicForEdit(topic) {
    if (!topic || topic.type === 'video' || topic.type === 'embedded') {
      return { content: topic?.path || '', baseSha: null };
    }
    const course = learningSession?.course;
    const token = user?.getSetting?.('gitHubToken', course?.id);
    const contentPath = topic.path?.match(/\/main\/(.+)$/);
    if (!course?.links?.gitHub?.apiUrl || !contentPath) {
      return { content: await getTopic(topic), baseSha: null };
    }
    const apiUrl = `${course.links.gitHub.apiUrl}/${contentPath[1]}`;
    const file = await service.getGitHubFileAtHead(apiUrl, token);
    return { content: file?.content ?? '', baseSha: file?.sha ?? null };
  }

  async function updateTopic(topic, content, commitMessage = `update(${topic.title})`, baseSha = undefined) {
    const token = user.getSetting('gitHubToken', learningSession.course.id);
    const newBaseSha = await _updateTopic(token, learningSession.course, topic, content, commitMessage, baseSha);
    if (topic?.state !== 'stub') {
      service.indexCourse(learningSession.course.id, [{ id: topic.id, content }]);
    }
    return newBaseSha;
  }

  async function _updateTopic(token, course, topic, content, commitMessage = `update(${topic.title})`, baseSha = undefined) {
    const contentPath = topic.path.match(/\/main\/(.+)$/);

    let updatedCourse = Course.copy(course);
    const updatedTopic = updatedCourse.topicFromId(topic.id);
    let structureChanged = false;
    // The blob sha the editor should base its NEXT optimistic commit on (the bytes we just committed).
    let newBaseSha = null;

    if (updatedTopic.type === 'video' || updatedTopic.type === 'embedded') {
      const nextPath = String(content || '').trim();
      if (updatedTopic.path !== nextPath) {
        updatedTopic.path = nextPath;
        structureChanged = true;
      }
    } else {
      const existingIds = new Set((updatedCourse.modules || []).flatMap((m) => (m.topics || []).filter((t) => t.id !== topic.id).flatMap((t) => (Array.isArray(t.interactions) ? t.interactions : []))));
      const normalizedContent = normalizeInteractionIds(content, undefined, existingIds);
      const nextInteractions = _extractInteractionIds(normalizedContent);
      const previousInteractions = Array.isArray(updatedTopic.interactions) ? updatedTopic.interactions : [];
      updatedTopic.interactions = nextInteractions;
      structureChanged = !_areStringArraysEqual(previousInteractions, nextInteractions);

      const gitHubUrl = `${course.links.gitHub.apiUrl}/${contentPath[1]}`;
      const commitSha = await service.updateGitHubFile(gitHubUrl, normalizedContent, token, commitMessage, baseSha);
      invalidateCourseReadCache(course, commitSha);
      course.markdownCache.set(topic.path, normalizedContent);
      newBaseSha = await gitBlobSha(normalizedContent);
    }

    if (structureChanged) {
      updatedCourse = await _updateCourseStructure(token, updatedCourse, `update(course) topic ${topic.title}`);
      setLearningSession({ ...learningSession, course: updatedCourse, topic: updatedTopic });
      return newBaseSha;
    }

    if (learningSession?.topic?.id === topic.id) {
      setLearningSession({ ...learningSession, topic: { ...learningSession.topic, interactions: updatedTopic.interactions } });
    }
    return newBaseSha;
  }

  async function renameTopic(moduleIdx, topicIdx, newTitle, newDescription, newType, newPoints) {
    if (!newTitle.trim()) return;
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const updatedCourse = Course.copy(course);
    const topic = updatedCourse.modules[moduleIdx].topics[topicIdx];
    if (!topic) return;
    topic.title = newTitle.trim();
    topic.description = newDescription.trim();
    topic.type = newType || topic.type;
    topic.points = newPoints ?? defaultPointsForTopicType(topic.type);
    updatedCourse.modules[moduleIdx].topics[topicIdx] = topic;
    updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);

    await updateCourseStructure(updatedCourse, topic, `rename(course) topic ${topic.title} with type ${topic.type}`);
  }

  async function removeTopic(moduleIndex, topicIndex, course, topic) {
    const token = user.getSetting('gitHubToken', course.id);
    const contentPath = topic.path.match(/\/main\/(.+)\/[^\/]+\.md$/);
    if (contentPath) {
      const gitHubUrl = `${course.links.gitHub.apiUrl}/${contentPath[1]}`;
      await service.deleteGitHubFolder(gitHubUrl, token, `remove(topic) ${topic.title}`);
    }

    const updatedCourse = Course.copy(course);
    updatedCourse.modules[moduleIndex].topics.splice(topicIndex, 1);
    updatedCourse.allTopics = updatedCourse.modules.flatMap((m) => m.topics);

    // If the removed topic was the current topic, navigate to the first topic
    let currentTopic = learningSession?.topic;
    if (currentTopic && currentTopic.path === topic.path) {
      const firstTopic = updatedCourse.allTopics[0];
      if (firstTopic) {
        currentTopic = firstTopic;
      }
    }

    await updateCourseStructure(updatedCourse, currentTopic, `remove(course) topic ${topic.title}`);
  }

  function getAdjacentTopic(direction = 'prev') {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    return course.adjacentTopic(learningSession.topic.path, direction);
  }

  // Synthetic topic for the course Attendance view. Only available when attendance is enabled
  // in the course settings.
  // Attendance is enabled per section. True when any section of the course has it enabled - used by
  // staff views (roster/export) to decide whether to surface attendance at all.
  function courseHasAttendance(course = learningSession?.course) {
    const cached = course?.id ? courseCache.current.get(course.id) || course : course;
    const sections = Array.isArray(cached?.sections) ? cached.sections : [];
    return sections.some((section) => section?.attendanceEnabled);
  }

  function getAttendanceTopic(course = learningSession?.course) {
    if (!course?.id) return null;
    const observing = Boolean(observeSession?.active && observeSession?.courseId === course.id);
    // Staff (when not observing) always see the attendance affordance so they can reach the admin
    // view to enable/open attendance per section. A learner - or a staff member observing a learner -
    // sees it only when the (observed) learner's section has attendance enabled.
    if (!observing && user?.isStaff?.(course.id)) {
      return { id: 'attendance', title: 'Attendance', type: 'attendance', path: 'attendance', state: 'published' };
    }
    const sectionId = learningSession?.enrollment?.sectionId;
    if (!sectionId) return null;
    const cached = courseCache.current.get(course.id) || course;
    const section = (Array.isArray(cached?.sections) ? cached.sections : []).find((s) => s.id === sectionId);
    if (!section?.attendanceEnabled) return null;
    return { id: 'attendance', title: 'Attendance', type: 'attendance', path: 'attendance', state: 'published' };
  }

  // Terms & Sections is an editor/root-only management surface that renders in the classroom
  // content pane (like Schedule/Attendance) so it reads as part of the course. Learners never
  // see it. Synthetic topic - no GitHub content, so it carries a sentinel path.
  function getSectionsTopic(course = learningSession?.course) {
    if (!course?.id) return null;
    if (!user?.canManageCourse?.(course.id)) return null;
    return { id: 'sections', title: 'Terms & Sections', type: 'sections', path: 'sections', state: 'published' };
  }

  // Mastery renders in the classroom content pane (like Schedule/Sections). A staff member sees the
  // course roster; an enrolled learner sees their own progress. Synthetic topic - no GitHub content.
  function getMasteryTopic(course = learningSession?.course, enrollment = learningSession?.enrollment) {
    if (!course?.id || !user) return null;
    if (!user.isStaff?.(course.id) && !enrollment) return null;
    return { id: 'mastery', title: 'Mastery', type: 'mastery', path: 'mastery', state: 'published' };
  }

  // Returns the legacy schedule-file id a LEARNER is locked to via their section, or null when the
  // viewer should see the full schedule picker (staff, or no resolvable section). The learner's
  // section maps (via schedule.legacyFileId) to exactly one course.json schedule file; locking to it
  // reuses the existing file-descriptor/content-fetch machinery during the dual-read period.
  // The course's DB-backed schedule rows (the source of truth). When present, they drive schedule
  // resolution; otherwise the legacy course.json schedule.files are used (dual-read during migration).
  function _courseScheduleRows(course) {
    const cached = course?.id ? courseCache.current.get(course.id) || course : course;
    return Array.isArray(cached?.schedules) ? cached.schedules.filter((row) => row && row.contentPath) : [];
  }

  // The descriptor id a LEARNER is locked to via their section (null for a staff member picker). In DB
  // mode this is the schedule row's id; in legacy mode it is the matching course.json file id.
  function getLockedScheduleFileId(course, sectionIdOverride = null) {
    if (!course?.id) return null;
    // When observing a learner, lock to that learner's section schedule (learningSession.enrollment is
    // the observed learner's enrollment). Otherwise staff keep the picker to inspect sections, and
    // a learner is locked to their own section.
    const observing = Boolean(observeSession?.active && observeSession?.courseId === course.id);
    if (!observing && user?.isStaff?.(course.id)) return null;
    const sectionId = sectionIdOverride ?? learningSession?.enrollment?.sectionId;
    if (!sectionId) return null;
    const cached = courseCache.current.get(course.id) || course;
    const resolved = resolveLearnerSchedule({ sectionId, sections: cached.sections || [], schedules: cached.schedules || [] });
    if (resolved?.source !== 'section') return null;
    return _courseScheduleRows(course).length > 0 ? resolved.scheduleId || resolved.schedule.id : resolved.schedule.legacyFileId || null;
  }

  function getScheduleTopic(course = learningSession?.course, sectionIdOverride = null) {
    if (!course) return null;
    const dbRows = _courseScheduleRows(course);
    const legacyFiles = Array.isArray(course.schedule?.files) ? course.schedule.files.filter((file) => file && file.path) : [];
    if (dbRows.length === 0 && legacyFiles.length === 0) return null;

    const lockedId = getLockedScheduleFileId(course, sectionIdOverride);
    let title;
    let path;
    if (dbRows.length > 0) {
      const defaultRow = (lockedId && dbRows.find((row) => row.id === lockedId)) || dbRows[0];
      title = defaultRow.title || 'Schedule';
      path = defaultRow.contentPath;
    } else {
      const defaultFile = (lockedId && legacyFiles.find((file) => file.id === lockedId)) || legacyFiles.find((file) => file.default) || legacyFiles[0];
      title = defaultFile.title || 'Schedule';
      path = defaultFile.path;
    }

    return {
      id: course.schedule?.id || 'schedule',
      title,
      type: 'schedule',
      path,
      state: 'published',
    };
  }

  function getScheduleFiles(topic = learningSession?.topic, courseOverride = null, sectionIdOverride = null) {
    const course = courseOverride || getWorkingCourse();
    if (!course) return [];
    const scheduleTopic = getScheduleTopic(course, sectionIdOverride);
    if (!scheduleTopic) return [];

    const dbRows = _courseScheduleRows(course);
    let resolvedFiles;
    if (dbRows.length > 0) {
      // DB schedules: the first (oldest) is treated as the default. contentPath is a GitHub URL, so
      // resolveScheduleFile derives the rawUrl/repoPath the same way it does for legacy files.
      resolvedFiles = dbRows.map((row, index) => resolveScheduleFile(scheduleTopic, row.contentPath, row.id, row.title || 'Schedule', index === 0, { startDate: row.startDate, endDate: row.endDate }, course));
    } else {
      let files = Array.isArray(course.schedule?.files) ? course.schedule.files.filter((file) => file && file.path) : [];
      if (!files.length) return [];
      if (!files.some((file) => file.default)) {
        files[0] = { ...files[0], default: true };
        course.schedule.files = files;
      }
      resolvedFiles = files.map((file, index) => {
        if (!file.id) {
          file.id = generateId();
        }
        return resolveScheduleFile(scheduleTopic, file.path, file.id || `schedule-${index + 1}`, file.title || file.path, Boolean(file.default), { startDate: file.startDate, endDate: file.endDate }, course);
      });
    }

    // A learner is locked to their section's schedule: expose only that one file so the read view
    // and due-date sync use it and the picker cannot switch away. Staff see all files.
    const lockedId = getLockedScheduleFileId(course, sectionIdOverride);
    if (lockedId) {
      const locked = resolvedFiles.find((file) => file.id === lockedId);
      if (locked) {
        return [locked];
      }
    }

    return resolvedFiles;
  }

  function getSelectedScheduleFile(topic = learningSession?.topic, scheduleFiles = null) {
    const files = scheduleFiles || getScheduleFiles();
    if (!files.length) return null;

    const settings = getEnrollmentUiSettings(learningSession?.course?.id);
    const selectedId = settings?.selectedScheduleFile;

    return files.find((file) => file.id === selectedId) || files.find((file) => file.default) || files[0];
  }

  function setSelectedScheduleFile(topic, fileId) {
    if (!learningSession?.course || !fileId) return;

    saveEnrollmentUiSettings(learningSession.course.id, { selectedScheduleFile: fileId });
  }

  async function createSchedule(scheduleTitle = 'Schedule') {
    const course = getWorkingCourse();
    if (!course) {
      return null;
    }

    const title = (scheduleTitle || '').trim();
    if (!title) {
      throw new Error('Schedule title is required.');
    }

    const token = user.getSetting('gitHubToken', course.id);
    if (!user.isEditor(course.id) || !token) {
      throw new Error('You do not have permission to create schedules for this course.');
    }
    if (course.schedule?.id) {
      throw new Error('This course already has a schedule.');
    }

    const updatedCourse = Course.copy(course);
    const scheduleId = generateId();
    const defaultFileId = generateId();
    const defaultPath = `${course.links.gitHub.rawUrl}/schedule/schedule.md`;

    updatedCourse.schedule = {
      id: scheduleId,
      files: [
        {
          id: defaultFileId,
          title,
          path: defaultPath,
          default: true,
          state: 'published',
        },
      ],
    };

    const scheduleTopic = getScheduleTopic(updatedCourse);
    const resolved = resolveScheduleFile(scheduleTopic, defaultPath, defaultFileId, title, true, {}, course);
    const initialMarkdown = createInitialScheduleMarkdown(title);

    await service.commitGitHubFile(resolved.apiUrl, initialMarkdown, token, `add(schedule) ${title}`);
    updatedCourse.markdownCache.set(resolved.rawUrl, initialMarkdown);
    await _updateCourseStructure(token, updatedCourse, `update(course) add schedule ${title}`);

    setSelectedScheduleFile(scheduleTopic, defaultFileId);
    setLearningSession({ ...learningSession, course: updatedCourse, topic: scheduleTopic });
    return resolved;
  }

  async function renameScheduleFile() {
    throw new Error('Renaming schedule files is not supported. File names are generated from the original schedule title.');
  }

  async function deleteCourseSchedule() {
    const course = getWorkingCourse();
    if (!course) return;
    const token = user.getSetting('gitHubToken', course.id);
    if (!user.isEditor(course.id) || !token) {
      throw new Error('You do not have permission to delete schedules for this course.');
    }
    if (!course.schedule?.id) {
      throw new Error('No schedule exists for this course.');
    }

    const updatedCourse = Course.copy(course);
    const scheduleTopic = getScheduleTopic(updatedCourse);
    const scheduleFiles = getScheduleFiles(scheduleTopic);

    for (const file of scheduleFiles) {
      await service.deleteGitHubFile(file.apiUrl, token, `remove(schedule) ${file.title || file.path}`);
      updatedCourse.markdownCache.delete(file.rawUrl);
    }

    updatedCourse.schedule = undefined;

    const nextTopic = updatedCourse.defaultTopic();
    await _updateCourseStructure(token, updatedCourse, `update(course) delete schedule`);
    setLearningSession({ ...learningSession, course: updatedCourse, topic: nextTopic });
  }

  function sanitizeSchedulePath(rawPath) {
    let normalized = String(rawPath || '')
      .trim()
      .toLowerCase()
      .replace(/\.md$/i, '')
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-/]+|[-/]+$/g, '');

    if (!normalized) {
      normalized = `schedule-${Date.now()}`;
    }

    const parts = normalized
      .split('/')
      .map((part) => part.replace(/^-+|-+$/g, ''))
      .filter(Boolean);

    if (!parts.includes('schedule')) {
      parts.unshift('schedule');
    }

    return `${parts.join('/')}.md`;
  }

  // The schedule's name lives in the DB `schedule` row (or legacy course.json metadata), not in
  // the markdown, so the initial content is just an empty week table - no `# ` title heading.
  // The `title` argument is kept for call-site compatibility but is intentionally not written.
  function createInitialScheduleMarkdown(_title) {
    return `| Week | Date | Module | Due | Topics Covered | Slides |\n| :--: | ---- | ------ | --- | -------------- | ------ |\n|  1   |      |        |     |                |        |\n`;
  }

  function resolveScheduleFile(topic, configuredPath, id, title, isDefault = false, { startDate, endDate } = {}, courseOverride = null) {
    const course = courseOverride || learningSession?.course || getWorkingCourse();
    const rawRoot = course?.links?.gitHub?.rawUrl;
    const apiRoot = course?.links?.gitHub?.apiUrl;
    if (!rawRoot || !apiRoot) throw new Error('Course repository links are unavailable; reload the course and try again.');
    const topicRepoPath = String(topic.path || '').replace(`${rawRoot}/`, '');
    const topicDir = topicRepoPath.substring(0, topicRepoPath.lastIndexOf('/'));

    if (configuredPath.startsWith('http://') || configuredPath.startsWith('https://')) {
      const repoPath = configuredPath.replace(`${rawRoot}/`, '');
      const apiUrl = configuredPath.startsWith(rawRoot) ? `${apiRoot}/${repoPath}` : null;
      return { id, title, path: configuredPath, rawUrl: configuredPath, apiUrl, repoPath, default: isDefault, startDate, endDate };
    }

    let relativePath = '';
    if (configuredPath.startsWith('/')) {
      relativePath = configuredPath.slice(1);
    } else if (configuredPath.startsWith('./') || configuredPath.startsWith('../')) {
      relativePath = `${topicDir}/${configuredPath}`;
    } else if (configuredPath.includes('/')) {
      relativePath = configuredPath;
    } else {
      relativePath = `${topicDir}/${configuredPath}`;
    }

    const normalizedRepoPath = relativePath.replace(/^\.\//, '');

    return {
      id,
      title,
      path: configuredPath,
      rawUrl: `${rawRoot}/${normalizedRepoPath}`,
      apiUrl: `${apiRoot}/${normalizedRepoPath}`,
      repoPath: normalizedRepoPath,
      default: isDefault,
      startDate,
      endDate,
    };
  }

  // Purely a fetch - it must NOT persist `fileId` as the learner's chosen schedule.
  // Callers that represent a genuine user selection (the read view's and editor's file
  // dropdowns) already persist synchronously themselves via setSelectedScheduleFile the
  // moment the user picks a file. Background/incidental readers of schedule content (the
  // sidebar's due-date sync, the "copy from" source read) call this same function but must
  // never be able to change what's selected as a side effect of merely reading it - and
  // because this is async, even a legitimate caller's own stale in-flight request (for a
  // selectedFileId that has since changed) could otherwise persist the wrong file whenever
  // it happens to resolve, regardless of resolution order.
  async function getScheduleTopicContent(topic, fileId, forceRefresh = false, courseOverride = null, sectionIdOverride = null) {
    if (!topic) return '';
    if (learningSession?.course?.offlineCached || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const cached = await findOfflineCourse(learningSession?.course?.id, user?.id);
      topic.snapshotPath = cached?.scheduleSnapshotUrls?.[fileId] || cached?.scheduleFiles?.find((file) => file.id === fileId)?.rawUrl || topic.path;
      return cached?.scheduleContent?.[fileId] || '';
    }

    const files = getScheduleFiles(topic, courseOverride, sectionIdOverride);
    const selectedFile = files.find((file) => file.id === fileId) || getSelectedScheduleFile(topic, files) || files[0];
    if (!selectedFile) return '';

    const token = user?.getSetting?.('gitHubToken', learningSession?.course?.id);
    const fetchUrl = await resolveSnapshotRawUrl(selectedFile.rawUrl, token, async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }));
    topic.snapshotPath = fetchUrl;

    if (!forceRefresh && learningSession?.course?.markdownCache.has(fetchUrl)) {
      return learningSession.course.markdownCache.get(fetchUrl);
    }

    const markdown = await fetchTextWithRetry(fetchUrl, { cache: 'no-store' });
    learningSession?.course?.markdownCache.set(fetchUrl, markdown);

    return markdown;
  }

  // Latest-HEAD load of a schedule file for the editor (parallels getTopicForEdit): bypass the read
  // snapshot and return the newest content plus its blob sha for optimistic-concurrency commits.
  // Schedules are conflict-heavy early in a term, so starting from HEAD matters most here.
  async function getScheduleTopicContentForEdit(topic, fileId) {
    if (!topic) return { content: '', baseSha: null };
    const files = getScheduleFiles(topic);
    const selectedFile = files.find((file) => file.id === fileId) || getSelectedScheduleFile(topic, files) || files[0];
    if (!selectedFile?.apiUrl) {
      return { content: await getScheduleTopicContent(topic, fileId, true), baseSha: null };
    }
    const token = user?.getSetting?.('gitHubToken', learningSession?.course?.id);
    const file = await service.getGitHubFileAtHead(selectedFile.apiUrl, token);
    return { content: file?.content ?? '', baseSha: file?.sha ?? null };
  }

  async function updateScheduleTopicContent(topic, fileId, content, commitMessage = `update(${topic.title})`, baseSha = undefined) {
    const course = getWorkingCourse();
    if (!course || !topic) return null;

    const files = getScheduleFiles(topic);
    const selectedFile = files.find((file) => file.id === fileId) || getSelectedScheduleFile(topic, files);
    if (!selectedFile) return null;

    const token = user.getSetting('gitHubToken', course.id);
    const commitSha = await service.updateGitHubFile(selectedFile.apiUrl, content, token, commitMessage, baseSha);
    invalidateCourseReadCache(course, commitSha);

    // The schedule's name is owned by the DB `schedule` row and edited in the Terms & Sections
    // view - it is no longer derived from the markdown's `# ` heading, so committing content
    // never rewrites course structure. Just refresh the cached content for this schedule.
    course.markdownCache.set(selectedFile.rawUrl, content);
    setSelectedScheduleFile(topic, selectedFile.id);
    return await gitBlobSha(content);
  }

  async function deleteTopicFiles(topic, files) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const token = user.getSetting('gitHubToken', course.id);
    const contentPath = topic.path.match(/\/main\/((?:.+\/)?)[^\/]+\.md$/);
    if (!contentPath) return;

    for (const file of files) {
      const gitHubUrl = `${course.links.gitHub.apiUrl}/${contentPath[1]}${file}`;
      await service.deleteGitHubFile(gitHubUrl, token, `remove(topic) file ${file}`);
    }

    invalidateCourseReadCache(course);
  }

  function readFileAsUint8Array(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(reader.error || new Error('Failed to read file for upload.'));
      reader.readAsArrayBuffer(file);
    });
  }

  async function addTopicFiles(files) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    const token = user.getSetting('gitHubToken', course.id);
    const commitMessage = `enhance(topic) ${learningSession.topic.title} with new file`;
    const contentPath = learningSession.topic.path.match(/\/main\/((?:.+\/)?)[^\/]+\.md$/);
    if (!contentPath) return;

    let latestCommitSha = null;
    for (const file of files) {
      const gitHubUrl = `${course.links.gitHub.apiUrl}/${contentPath[1]}${file.name}`;
      const content = await readFileAsUint8Array(file.props);
      latestCommitSha = await service.commitGitHubFile(gitHubUrl, content, token, commitMessage);
    }

    invalidateCourseReadCache(course, latestCommitSha);
    return await getTopicFiles(latestCommitSha);
  }

  async function getTopicFiles(ref) {
    if (!learningSession?.course) return;
    const course = learningSession.course;
    let fetchUrl = learningSession.topic.path.substring(0, learningSession.topic.path.lastIndexOf('/'));
    fetchUrl = fetchUrl.replace(course.links.gitHub.rawUrl, course.links.gitHub.apiUrl);
    if (ref) fetchUrl += `?ref=${ref}`;
    const token = user.getSetting('gitHubToken', course.id);
    const res = await service.makeGitHubApiRequest(token, fetchUrl);

    if (res.ok) {
      const data = await res.json();

      const files = data.filter((file) => file.type !== 'dir');

      let topicPath = _getTopicPath();
      files.forEach((file) => {
        file.path = `${topicPath}${file.name}`;
      });

      return files;
    }
    return [];
  }

  async function downloadTopicFiles(fileNames) {
    if (!learningSession?.course || !Array.isArray(fileNames) || fileNames.length === 0) {
      return [];
    }

    const course = learningSession.course;
    const token = user.getSetting('gitHubToken', course.id);
    const contentPath = learningSession.topic.path.match(/\/main\/((?:.+\/)?)[^\/]+\.md$/);
    if (!contentPath) {
      return [];
    }

    const downloadedFiles = [];
    for (const fileName of fileNames) {
      if (!fileName) {
        continue;
      }

      const encodedName = encodeURIComponent(fileName);
      const gitHubUrl = `${course.links.gitHub.apiUrl}/${contentPath[1]}${encodedName}`;
      const response = await service.makeGitHubApiRequest(token, gitHubUrl, 'GET', undefined, 'application/vnd.github.raw');

      if (!response.ok) {
        throw new Error(`Failed to download ${fileName}: ${response.status}`);
      }

      downloadedFiles.push({
        name: fileName,
        blob: await response.blob(),
      });
    }

    return downloadedFiles;
  }

  function _getTopicPath() {
    let topicPath = '';
    const match = learningSession.topic.path.match(/\/main\/(.+\/)[^\/]+\.md$/);
    if (match) {
      topicPath = match[1];
    }
    return topicPath;
  }

  async function generateTopicContent(topic, topicDescription, courseContext = learningSession.course) {
    let basicContent = `
# ${topic.title}

![Topic Cover](https://raw.githubusercontent.com/csinstructiontemplate/emptycourse/refs/heads/main/coursecover.jpg)

${topicDescription || 'overview content placeholder'}`;

    switch (topic.type) {
      case 'video':
      case 'embedded':
        return null;
      case 'schedule':
        basicContent = createInitialScheduleMarkdown(topic.title || 'Schedule');
        break;
      case 'dra':
        basicContent = createInitialDraMarkdown(topic.title || 'Disciplinary Reasoning Assessment');
        break;
      case 'interview':
        basicContent = createInitialInterviewMarkdown(topic.title || 'Interview Assessment');
        break;
      case 'exam':
        if (topicDescription && topicDescription.trim().length > 0) {
          const module = courseContext.moduleFromTopic?.(topic);
          // The exam covers the module's other (non-exam) topics.
          const coveredTopics = (module?.topics || []).filter((t) => t.id !== topic.id && t.type !== 'exam').map((t) => ({ title: t.title, description: t.description }));
          basicContent = await aiExamGenerator(courseContext.description, topic.title, topicDescription, {
            courseTitle: courseContext.title || '',
            moduleTitle: module?.title || '',
            audienceLevel: resolveAudienceLevel(courseContext),
            coveredTopics,
          });
        }
        break;
      case 'project':
        basicContent = `# Project: ${topic.title}\n\n## Objectives\n\n- Objective 1\n- Objective 2\n\n## Instructions\n\n1. Step 1\n2. Step 2\n3. Step 3\n\n## Deliverables\n\n- Deliverable 1\n- Deliverable 2\n`;
        break;
      default:
        if (topicDescription && topicDescription.trim().length > 0) {
          const module = courseContext.moduleFromTopic(topic);
          const otherTopicDescriptions = (module?.topics || [])
            .filter((t) => t.id !== topic.id)
            .map((t) => `- ${t.title}${t.description ? `: ${t.description}` : ''}`)
            .join('\n');
          const allTopics = courseContext.allTopics || [];
          const topicIndex = allTopics.findIndex((t) => t.id === topic.id);
          const previousTopic = topicIndex > 0 ? allTopics[topicIndex - 1] : null;
          basicContent = await aiTopicGenerator(courseContext.description, topic.title, topicDescription, module?.title || '', otherTopicDescriptions, {
            courseTitle: courseContext.title || '',
            audienceLevel: resolveAudienceLevel(courseContext),
            previousTopic: previousTopic ? { title: previousTopic.title, description: previousTopic.description } : null,
          });
        }
        break;
    }

    return basicContent;
  }

  // Interaction AI calls take an optional `context` (from buildInteractionAiContext in
  // src/utils/aiContext.js): course, audience level, topic, the topic instruction preceding the
  // interaction, and the learner's previous attempt.
  async function getChoiceInteractionFeedback(data, context = null) {
    return aiChoiceInteractionFeedbackGenerator(data, user, context);
  }

  async function getEssayInteractionFeedback(data, context = null) {
    return aiEssayInteractionFeedbackGenerator(data, user, context);
  }

  async function getPromptResponse(promptOrRequest) {
    const request = typeof promptOrRequest === 'string' ? { prompt: promptOrRequest } : promptOrRequest || {};
    return makeSimpleAiRequest(buildPromptInteractionRequest(request), user);
  }

  async function getAiWebPageFeedback(data, context = null) {
    return aiWebPageFeedbackGenerator(data, user, context);
  }

  async function getCriteriaTargetFeedback(data, gradingCriteria, urlPrompt, context = null) {
    return aiUrlFeedbackGenerator(data, gradingCriteria, urlPrompt, user, context);
  }

  async function getGithubInteractionFeedback(data, gradingCriteria, context = null) {
    return service.makeGithubGradeRequest({
      url: data.url,
      title: data.title,
      body: data.body,
      gradingCriteria,
      ...githubGradeContextFields(context),
    });
  }

  // github-questions: AI-written questions about the learner's own repository (pinned to its latest
  // commit and signed by the edge function), then grading of the learner's answers to them.
  async function getGithubQuestions({ title, body, url, gradingCriteria, questionCount, previousQuestions = [] }, context = null) {
    return service.makeGithubGradeRequest({ mode: 'questions', url, title, body, gradingCriteria, questionCount, previousQuestions, ...githubGradeContextFields(context) });
  }

  async function gradeGithubAnswers({ title, body, url, gradingCriteria, commitSha, questions, questionsToken, answers }, context = null) {
    return service.makeGithubGradeRequest({ mode: 'answers', url, title, body, gradingCriteria, commitSha, questions, questionsToken, answers, ...githubGradeContextFields(context) });
  }

  async function getFileInteractionFeedback(data, gradingCriteria, context = null) {
    return aiFileInteractionFeedbackGenerator({ ...data, gradingCriteria }, user, context);
  }

  async function getAiWebPageResponse({ prompt, directions = '', gradingCriteria = '', currentHtml = '', context = null }) {
    const data = buildAiWebPageGenerationRequest({ prompt, directions, gradingCriteria, currentHtml, context });
    return makeSimpleAiRequest(data, user);
  }

  async function validateUrlFromServer({ url, timeoutMs = 8000 }) {
    return service.makeUrlValidationRequest({ url, timeoutMs });
  }

  async function getExamState() {
    if (learningSession?.enrollment && learningSession?.topic) {
      const progress = await service.getProgress({ types: ['exam'], topicId: learningSession.topic.id, enrollmentId: learningSession.enrollment.id });
      if (progress && progress.data.length > 0) {
        return progress.data[0];
      }
    }
    return { details: { state: 'notStarted' } };
  }

  // Reads storage directly: a missing file means "not started", and any other read failure throws
  // (so the DRA shows a retry instead of an empty state that a later save would write over). The old
  // `progress` pre-check was dropped because getProgress swallows errors, so a failed query read as
  // "never started" too.
  async function getDraState() {
    if (learningSession?.enrollment && learningSession?.topic) {
      const state = await service.loadDraState(learningSession.enrollment.id, learningSession.topic.id);
      if (state) return state;
    }
    return { practiceScenarios: [], selectedPracticeScenarioId: null, finalScenario: null };
  }

  async function saveDraState(state) {
    if (observeSession?.active && learningSession?.observeMode) return;
    if (learningSession?.enrollment && learningSession?.topic) {
      await service.saveDraState(learningSession.enrollment.id, learningSession.topic.id, state);
    }
  }

  // Roll a DRA run summary into enrollment.progress (always) and append a `dra` history
  // row (throttled to 15 min, unless `force` for generate/complete). `summary` carries
  // { state, mode, itemsCompleted, totalItems, masteryScore }.
  async function updateDraProgress(summary = {}, { force = false } = {}) {
    if (observeSession?.active && learningSession?.observeMode) return null;
    return addProgress(null, null, 'draUpdate', 0, { draState: summary.state, ...summary }, { throttleRowMs: PROGRESS_ROW_THROTTLE_MS, force });
  }

  async function generateDraScenario(params) {
    return aiDraScenarioGenerator(params || {});
  }

  async function getDraStakeholderResponse(scenario, primaryTarget, listenerTargets, messages, stakeholders, resources, difficulty, activeStage) {
    return aiDraStakeholderResponseGenerator(scenario, primaryTarget, listenerTargets, messages, stakeholders, resources, difficulty, activeStage);
  }

  async function getDraEvaluation(scenario, transcripts, reasoningRecord, difficulty, previousEvaluation) {
    return aiDraEvaluationGenerator(scenario, transcripts, reasoningRecord, difficulty, previousEvaluation);
  }

  async function getDraCoaching(scenario, transcripts, reasoningRecord, activeStage, difficulty, evaluation) {
    return aiDraCoachGenerator(scenario, transcripts, reasoningRecord, activeStage, difficulty, evaluation);
  }

  async function getInterviewState() {
    if (learningSession?.enrollment && learningSession?.topic) {
      const state = await service.loadInterviewState(learningSession.enrollment.id, learningSession.topic.id);
      if (state) return state;
    }
    return { practiceRuns: [], selectedPracticeRunId: null, finalRun: null };
  }

  async function saveInterviewState(state) {
    if (observeSession?.active && learningSession?.observeMode) return;
    if (learningSession?.enrollment && learningSession?.topic) {
      await service.saveInterviewState(learningSession.enrollment.id, learningSession.topic.id, state);
    }
  }

  async function updateInterviewProgress(summary = {}, { force = false } = {}) {
    if (observeSession?.active && learningSession?.observeMode) return null;
    return addProgress(null, null, 'interviewUpdate', 0, { interviewState: summary.state, ...summary }, { throttleRowMs: PROGRESS_ROW_THROTTLE_MS, force });
  }

  // Records that the learner opened an external video link in the current topic's content as a
  // `videoLinkView` progress row (details carry the url + provider). It only captures the click
  // (the "link was executed"), never watch time — playback happens on the provider's origin.
  // addProgress already no-ops under observe mode / offline and requires an enrollment+topic, so
  // only a real learner reading a real topic records. Errors are swallowed: a tracking miss must
  // never interfere with the learner following the link.
  async function recordVideoLinkView({ url, provider } = {}) {
    if (!url) return null;
    try {
      return await addProgress(null, null, 'videoLinkView', 0, { url, provider: provider || null });
    } catch {
      return null;
    }
  }

  async function generateInterviewScenario(params) {
    return aiInterviewScenarioGenerator(params || {});
  }

  async function getInterviewSessionResponse(scenario, session, interviewers, messages, difficulty) {
    return aiInterviewSessionResponseGenerator(scenario, session, interviewers, messages, difficulty);
  }

  async function getInterviewEvaluation(scenario, sessions, interviewers, difficulty, previousEvaluation) {
    return aiInterviewEvaluationGenerator(scenario, sessions, interviewers, difficulty, previousEvaluation);
  }

  async function getInterviewCoaching(scenario, sessions, interviewers, difficulty, evaluation) {
    return aiInterviewCoachGenerator(scenario, sessions, interviewers, difficulty, evaluation);
  }

  async function generateInterviewJobDescription(params) {
    return aiInterviewJobDescriptionGenerator(params || {});
  }

  async function uploadSubmissionFile({ interactionId, file }) {
    const enrollmentId = learningSession?.enrollment?.id;
    if (!enrollmentId) throw new Error('Not enrolled in this course.');
    return service.uploadSubmissionFile(enrollmentId, interactionId, file);
  }

  async function clearSubmissionFolder({ interactionId }) {
    const enrollmentId = learningSession?.enrollment?.id;
    if (!enrollmentId) return;
    const paths = await service.listSubmissionFolder(enrollmentId, interactionId);
    if (paths.length > 0) {
      await service.removeSubmissionFiles(paths);
    }
  }

  async function getSubmissionFileUrl(storagePath) {
    return service.getSubmissionFileUrl(storagePath);
  }

  // Throttle how often a heartbeat/snapshot progress ROW is inserted, per (topic, type),
  // so long sessions don't accumulate thousands of records. The cached enrollment summary
  // is always updated (below), so MasteryView stays current between rows.
  // Still used by DRA/interview updates, which pass `throttleRowMs: PROGRESS_ROW_THROTTLE_MS` explicitly.
  const PROGRESS_ROW_THROTTLE_MS = 15 * 60 * 1000;
  const lastProgressRowAtRef = React.useRef({});

  function _progressCacheUpdatePayload(topic, interactionId, type, details = {}, duration = 0) {
    if (!topic?.id) return {};

    const cacheUpdate = {
      touchActivity: true,
      touchTopic: false,
      touchTopicActivity: false,
      timeSpentDelta: Math.max(0, Math.round(Number(duration || 0))),
    };

    if (type === 'instructionView' || type === 'embeddedView' || type === 'draView' || type === 'quizSubmit' || type === 'canvasGradebookSubmit') {
      cacheUpdate.touchTopic = true;
      cacheUpdate.touchTopicActivity = true;

      if (type === 'quizSubmit' && interactionId) {
        const score = Number(details?.percentCorrect);
        cacheUpdate.score = {
          interactionId,
          percentCorrect: Number.isFinite(score) ? score : null,
        };
      }

      if (((type === 'quizSubmit' && details?.syncGrade === true) || type === 'canvasGradebookSubmit') && topic.type === 'project') {
        cacheUpdate.projectSubmission = true;
      }
    } else if (type === 'note') {
      cacheUpdate.touchTopic = true;
      cacheUpdate.notes = true;
    } else if (type === 'exam' && details?.state === 'completed') {
      cacheUpdate.touchTopic = true;
      cacheUpdate.examCompleted = true;
    } else if (type === 'draUpdate') {
      cacheUpdate.touchTopic = true;
      cacheUpdate.touchTopicActivity = true;
      if (details?.draState || details?.state) cacheUpdate.draState = details.draState || details.state;
      if (details?.mode) cacheUpdate.mode = details.mode;
      if (Number.isFinite(Number(details?.itemsCompleted))) cacheUpdate.itemsCompleted = Number(details.itemsCompleted);
      if (Number.isFinite(Number(details?.totalItems))) cacheUpdate.totalItems = Number(details.totalItems);
      if (Number.isFinite(Number(details?.masteryScore))) cacheUpdate.masteryScore = Number(details.masteryScore);
      if (details?.state === 'completed') cacheUpdate.draCompleted = true;
    } else if (type === 'interviewUpdate') {
      cacheUpdate.touchTopic = true;
      cacheUpdate.touchTopicActivity = true;
      if (details?.interviewState || details?.state) cacheUpdate.interviewState = details.interviewState || details.state;
      if (details?.mode) cacheUpdate.mode = details.mode;
      if (Number.isFinite(Number(details?.sessionsCompleted))) cacheUpdate.sessionsCompleted = Number(details.sessionsCompleted);
      if (Number.isFinite(Number(details?.totalSessions))) cacheUpdate.totalSessions = Number(details.totalSessions);
      if (Number.isFinite(Number(details?.masteryScore))) cacheUpdate.masteryScore = Number(details.masteryScore);
      if (details?.state === 'completed') cacheUpdate.interviewCompleted = true;
    } else if (cacheUpdate.timeSpentDelta > 0) {
      cacheUpdate.touchTopic = true;
      cacheUpdate.touchTopicActivity = true;
    }

    return cacheUpdate;
  }

  function _applyRecordedEnrollment(enrollment) {
    if (!enrollment) return;
    const mastery = calculateProgressMastery(enrollment.progress, learningSession?.course);
    const enriched = { ...enrollment, progress: { ...enrollment.progress, mastery } };
    // Merge the fresh enrollment into the CURRENT session with a functional update, not the closure's
    // (possibly stale) `learningSession`. A closing time-flush runs the departing topic's addProgress,
    // which resolves *after* the learner has already navigated to the next topic; spreading the stale
    // closure here would clobber the rendered topic back to the one being left (the topic/URL mismatch).
    setLearningSession((prev) => mergeRecordedEnrollment(prev, enriched));
    _scheduleMasteryCanvasSync(enriched);
  }

  // Posts a final DRA/interview score+feedback to Canvas as a suggested (non-authoritative)
  // grade - autoGrade is always false here, so it lands as a comment for the instructor to
  // review rather than a posted grade. Mirrors the exam sync block in addProgress, but for
  // topic types whose completion is only known once an AI evaluation has been computed.
  async function _syncFinalAssessmentToCanvas({ topicType, topic, course, learnerEmail, percentCorrect, feedback }) {
    if (!Number.isFinite(percentCorrect) || !topic.externalRefs?.canvasAssignmentId) return;
    const pointsPossible = Number(topic?.points ?? defaultPointsForTopicType(topicType));
    if (!Number.isFinite(pointsPossible) || pointsPossible <= 0) return;

    try {
      await service.makeCanvasGradebookRequest({
        courseId: String(course.externalRefs.canvasCourseId),
        catalogId: course.id,
        topicType,
        percentCorrect,
        pointsPossible,
        canvasAssignmentId: topic.externalRefs.canvasAssignmentId,
        learnerEmail,
        autoGrade: false,
        feedback,
        // Posts a minimal text-entry submission so Canvas registers a real submission record
        // and shows its "needs grading" indicator in the gradebook - without this, autoGrade:
        // false plus no submission leaves no visible signal that the learner completed the
        // assessment (see canvasSync.js's submissionTypesForTopic).
        submissionText: 'Completed in MasteryLS. See the feedback comment below for the AI-generated evaluation and feedback result.',
      });
    } catch (error) {
      console.error(`Unable to sync Canvas grade for topic '${topic.title}': ${error.message}`);
    }
  }

  async function addProgress(providedUser, interactionId, type, duration = 0, details = {}, options = {}) {
    if (learningSession?.course?.offlineCached || (typeof navigator !== 'undefined' && !navigator.onLine)) return null;
    if (observeSession?.active && learningSession?.observeMode) {
      return null;
    }
    const progressUser = providedUser || user;
    if (progressUser) {
      // Any progress activity (topic-time flush, interaction, assessment) marks the user active for the
      // active-users logs metric. Throttled inside observability, so this adds negligible Loki volume.
      recordUserActive();
      // A time-tracking flush from useProgressTracking carries window options: every flush folds its
      // tick into the cached summary (timeSpentDelta = `duration`), but a history ROW is written only
      // when the view window closes, and that row's duration is the window's whole active time
      // (`windowRowSeconds`), not just this tick. Other callers keep the legacy behavior (always insert,
      // unless they ask for a time throttle via `throttleRowMs`).
      const isWindowFlush = options.windowRowSeconds != null;
      let insertProgress = true;
      let rowDuration = duration;
      if (isWindowFlush) {
        insertProgress = options.commitWindowRow === true;
        rowDuration = Math.max(0, Math.round(Number(options.windowRowSeconds) || 0));
      } else {
        const throttleMs = options.throttleRowMs != null ? options.throttleRowMs : 0;
        if (throttleMs > 0 && !options.force) {
          const key = `${learningSession?.topic?.id || ''}:${type}`;
          const now = Date.now();
          const lastAt = lastProgressRowAtRef.current[key] || 0;
          if (now - lastAt < throttleMs) {
            insertProgress = false; // cache updated; skip the row this time
          } else {
            lastProgressRowAtRef.current[key] = now;
          }
        }
      }

      let saved = null;
      if (learningSession?.course?.id && learningSession?.enrollment?.id && learningSession?.topic?.id) {
        const result = await service.recordProgress({
          catalogId: learningSession.course.id,
          enrollmentId: learningSession.enrollment.id,
          topicId: learningSession.topic.id,
          interactionId,
          type,
          // Row duration (whole-window time for a window flush); the cache still accrues only this tick.
          duration: rowDuration,
          details,
          cacheUpdate: _progressCacheUpdatePayload(learningSession.topic, interactionId, type, details, duration),
          insertProgress,
        });
        saved = result?.progress || null;
        _applyRecordedEnrollment(result?.enrollment);
      } else if (!canRecordCourseProgress(learningSession)) {
        // A course without an enrollment is read-only: record nothing. This direct-insert fallback
        // once wrote course progress with a null enrollmentId (an unenrolled viewer, or a session
        // whose enrollment lookup had failed), which no mastery view ever counts.
        return null;
      } else if (insertProgress) {
        saved = await service.addProgress(progressUser.id, learningSession?.course?.id, learningSession?.enrollment?.id, learningSession?.topic?.id, interactionId, type, rowDuration, details);
      }

      if (!insertProgress) {
        return null;
      }

      const topic = learningSession?.topic;
      const course = learningSession?.course;
      if (topic && course?.externalRefs?.canvasCourseId && topic.type === 'exam') {
        const shouldSyncExam = type === 'exam' && details?.state === 'completed';

        if (shouldSyncExam) {
          const percentCorrect = Number(details?.results?.ai?.percentCorrect);
          const pointsPossible = Number(topic?.points ?? 200);

          if (Number.isFinite(percentCorrect) && Number.isFinite(pointsPossible) && pointsPossible > 0) {
            try {
              await service.makeCanvasGradebookRequest({
                courseId: String(course.externalRefs.canvasCourseId),
                catalogId: course.id,
                topicType: 'exam',
                percentCorrect,
                pointsPossible,
                canvasAssignmentId: topic.externalRefs?.canvasAssignmentId,
                canvasQuizId: topic.externalRefs?.canvasQuizId,
                learnerEmail: progressUser.email,
              });
            } catch (error) {
              console.error(`Unable to sync Canvas grade for topic '${topic.title}': ${error.message}`);
            }
          }
        }
      } else if (topic && course?.externalRefs?.canvasCourseId && topic.type === 'dra' && type === 'draUpdate' && details?.mode === 'final' && details?.state === 'completed') {
        await _syncFinalAssessmentToCanvas({
          topicType: 'dra',
          topic,
          course,
          learnerEmail: progressUser.email,
          // Not pre-coerced with Number(): masteryScore is `null` when no evaluation exists
          // yet, and Number(null) === 0 would wrongly read as a real 0% score. Passing the
          // raw value lets Number.isFinite() below correctly reject null/undefined.
          percentCorrect: details?.masteryScore,
          feedback: markdownToHtml(formatDraFeedbackForCanvas(details?.evaluation)),
        });
      } else if (topic && course?.externalRefs?.canvasCourseId && topic.type === 'interview' && type === 'interviewUpdate' && details?.mode === 'final' && details?.state === 'completed') {
        await _syncFinalAssessmentToCanvas({
          topicType: 'interview',
          topic,
          course,
          learnerEmail: progressUser.email,
          percentCorrect: details?.masteryScore,
          // One score in the comment, identical to the grade above (the comment once recomputed it at
          // the default difficulty, so learners saw two different numbers).
          feedback: markdownToHtml(formatInterviewFeedbackForCanvas(details?.evaluation, details?.difficulty, details?.masteryScore)),
        });
      }

      // Log the important learner actions (no-op unless observability is enabled). Only reached
      // when a history row was actually written (the throttled-skip path returned earlier).
      // Engagement is tracked as metrics only (recordTopicView/recordInteraction). We deliberately
      // do NOT also log these per-event to Loki: that audit trail already lives in the Supabase
      // `progress` records (append-only, with course/topic ids, duration, and details).
      const courseName = learningSession?.course?.title || learningSession?.course?.name;
      const topicName = learningSession?.topic?.title;
      if (type === 'quizSubmit') {
        recordInteraction(courseName, topicName);
      } else if (typeof type === 'string' && type.endsWith('View') && !details?.continuation) {
        // Count one topic view per visit (the window's first row), not per 5-minute continuation row.
        recordTopicView(courseName, topicName);
      }

      return saved;
    }
  }

  async function syncProjectInteractionGrade(providedUser, interactionId, details = {}) {
    if (observeSession?.active && learningSession?.observeMode) {
      throw new Error('Gradebook sync is disabled while observing a learner.');
    }
    const progressUser = providedUser || user;
    const topic = learningSession?.topic;
    const course = learningSession?.course;

    if (!progressUser) {
      throw new Error('Unable to sync grade without an authenticated learner.');
    }

    if (!topic || !course || topic.type !== 'project') {
      throw new Error('Gradebook submission is only supported for project topics.');
    }

    if (!course?.externalRefs?.canvasCourseId) {
      throw new Error('This project is not linked to a Gradebook course.');
    }

    if (!details?.syncGrade) {
      throw new Error('This interaction is not configured for Gradebook submission.');
    }

    const percentCorrect = Number(details?.percentCorrect);
    if (!Number.isFinite(percentCorrect)) {
      throw new Error('A numeric grade is required before syncing to Canvas.');
    }

    const pointsPossible = Number(topic?.points ?? 100);
    if (!Number.isFinite(pointsPossible) || pointsPossible <= 0) {
      throw new Error('Unable to determine valid points possible for this project.');
    }

    const learnerEmail = String(progressUser?.email || '').trim();
    if (!learnerEmail) {
      throw new Error('Unable to submit grade because learner email is missing.');
    }

    const scheduleDueDates = await getScheduleDueDatesByTopicId(course, course.externalRefs?.canvasScheduleFileId || null).catch(() => ({}));
    const graceDaysLine = formatGraceDaysLine(calculateGraceDays(scheduleDueDates?.[topic.id], new Date()));
    const feedbackMarkdown = [graceDaysLine, unescapeDoubleEscapedText(String(details?.feedback || '').trim())].filter(Boolean).join('\n\n');
    const interactionFeedback = markdownToHtml(feedbackMarkdown);
    const submissionUrl = typeof details?.url === 'string' ? details.url.trim() : '';
    const autoGrade = details?.autoGrade === true;

    const gradebookResult = await service.makeCanvasGradebookRequest({
      courseId: String(course.externalRefs.canvasCourseId),
      catalogId: course.id,
      topicType: 'project',
      percentCorrect,
      pointsPossible,
      canvasAssignmentId: topic.externalRefs?.canvasAssignmentId,
      canvasQuizId: topic.externalRefs?.canvasQuizId,
      learnerEmail,
      autoGrade,
      feedback: interactionFeedback,
      submissionUrl: submissionUrl || undefined,
    });

    const canvasSubmittedAt = new Date().toISOString();
    const { canvasSyncState: _canvasSyncState, canvasSyncMessage: _canvasSyncMessage, ...detailsWithoutTransientSync } = details || {};
    const syncedDetails = {
      ...detailsWithoutTransientSync,
      canvasSubmittedAt,
      canvasPostedGrade: gradebookResult?.postedGrade,
      canvasSyncState: 'success',
      canvasSyncMessage: 'Grade submitted to Gradebook.',
    };

    await addProgress(progressUser, interactionId, 'canvasGradebookSubmit', 0, syncedDetails, { force: true });

    return { ...gradebookResult, canvasSubmittedAt };
  }

  async function isLearnerInCanvasCourse(providedUser = null, providedCourse = null) {
    const progressUser = providedUser || user;
    const course = providedCourse || learningSession?.course;
    const canvasCourseId = String(course?.externalRefs?.canvasCourseId || '').trim();
    const learnerEmail = String(progressUser?.email || '').trim();

    if (course?.offlineCached || (typeof navigator !== 'undefined' && !navigator.onLine)) return false;

    return canvasMembershipChecker.current.isLearnerInCanvasCourse(canvasCourseId, learnerEmail, course?.id);
  }

  /*
   * enrollment.progress structure:
   * {
   *   mastery: 99,
   *   lastActivityAt: '2026-06-01T10:00:00Z',
   *   [topicId]: {
   *     // `scores` is the source of truth for completed interactions: keys are the
   *     // completed interaction ids, values are percentCorrect (null = unscored type).
   *     scores: { 'interactionId1': 85, 'interactionId2': null },
   *     // `interactions` is a legacy completed-id array from before `scores` existed.
   *     // It is read (unioned via completedInteractionIds) but no longer written, and
   *     // is folded into `scores` and removed the next time the topic sees activity.
   *     interactions: ['interactionId1', 'interactionId2'],
   *     lastInteractionAt: '2026-06-01T10:00:00Z',
   *     notes: true,
   *     examCompleted: true,
   *     projectSubmission: true,
   *   }
   * }
   *
   * Note progress details:
   * {
   *   "type": "note",
   *   "content": "Here is my note",
   *   "section": "heading text"
   *   }
   * }
   */
  // Schedule a (coalesced) post of the learner's mastery to the Canvas mastery assignment. No-op
  // unless the course is linked, the mastery assignment exists, and this learner is a Canvas
  // student (eligibility precomputed once per session). Observe mode never reaches here because
  // addProgress short-circuits before mutating a learner's progress.
  function _scheduleMasteryCanvasSync(enrollment) {
    const course = learningSession?.course;
    const canvasCourseId = course?.externalRefs?.canvasCourseId;
    const canvasAssignmentId = course?.externalRefs?.canvasMasteryAssignmentId;
    if (!canvasCourseId || !canvasAssignmentId || !canSubmitToCanvasGradebook || !user?.email) {
      return;
    }
    masteryCanvasSync.current.schedule({
      canvasCourseId,
      catalogId: course.id,
      canvasAssignmentId,
      learnerEmail: user.email,
      mastery: enrollment?.progress?.mastery,
    });
  }

  // Open a new attendance session for a section. Returns the session including its code.
  async function openAttendance(courseId, sectionId, questions = []) {
    return service.openAttendance(courseId, sectionId, questions);
  }

  async function closeAttendance(sessionId) {
    return service.closeAttendance(sessionId);
  }

  async function getOpenAttendance(courseId, sectionId) {
    return service.getOpenAttendance(courseId, sectionId);
  }

  // Attendance sessions for a course; pass a sectionId to scope sessions + the enrolledCount
  // denominator to that section (so the learner chart can show an honest "attended N of M").
  async function getAttendanceSessions(courseId, sectionId = null) {
    return service.getAttendanceSessions(courseId, sectionId);
  }

  // Enable/disable attendance for a section (editor/root only, enforced by RLS).
  async function setSectionAttendanceEnabled(sectionId, enabled) {
    await service.setSectionAttendanceEnabled(sectionId, enabled);
  }

  // ---- Term / Schedule / Section management (editor/root) ----
  async function getCourseTerms(courseId) {
    return service.getCourseTerms(courseId);
  }
  async function createTerm(courseId, values) {
    return service.createTerm(courseId, values);
  }
  async function updateTerm(id, patch) {
    await service.updateTerm(id, patch);
  }
  async function createSection(courseId, values) {
    return service.createSection(courseId, values);
  }
  async function updateSection(id, patch) {
    await service.updateSection(id, patch);
  }
  async function deleteSection(id) {
    await service.deleteSection(id);
  }
  async function deleteTerm(id) {
    await service.deleteTerm(id);
  }
  async function setEnrollmentSection(enrollmentId, sectionId) {
    await service.setEnrollmentSection(enrollmentId, sectionId);
  }
  async function getCourseSectionsAndSchedules(courseId) {
    const [sections, schedules, terms] = await Promise.all([service.getCourseSections(courseId), service.getCourseSchedules(courseId), service.getCourseTerms(courseId)]);
    return { sections, schedules, terms };
  }
  async function updateSchedule(id, patch) {
    await service.updateScheduleRow(id, patch);
  }

  // Keep the cached course's sections/schedules in sync after a change, so schedule resolution and
  // the management view see the latest without a full course reload.
  async function _refreshCourseSchedules(course) {
    try {
      const [sections, schedules] = await Promise.all([service.getCourseSections(course.id), service.getCourseSchedules(course.id)]);
      const cached = courseCache.current.get(course.id);
      if (cached) {
        cached.sections = sections;
        cached.schedules = schedules;
      }
    } catch {
      // Non-fatal; the view reloads its own copy.
    }
  }

  // Create a new DB-backed schedule for a course: commit an initial markdown file to GitHub and
  // insert a schedule row whose contentPath points at it. Takes courseId explicitly because this is
  // callable from the management view (outside the classroom/learningSession context).
  async function createCourseSchedule(courseId, { title, termId = null, startDate = null, endDate = null } = {}) {
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course not found.');
    const cleanTitle = (title || '').trim();
    if (!cleanTitle) throw new Error('Schedule title is required.');
    const token = user.getSetting('gitHubToken', courseId);
    if (!user.canManageCourse(courseId) || !token) throw new Error('You do not have permission (and a GitHub token) to create schedules for this course.');

    const path = sanitizeSchedulePath(`${cleanTitle}-${Math.random().toString(36).slice(2, 6)}`);
    const rawUrl = `${course.links.gitHub.rawUrl}/${path}`;
    const apiUrl = `${course.links.gitHub.apiUrl}/${path}`;
    const initialMarkdown = createInitialScheduleMarkdown(cleanTitle);
    const commitSha = await service.commitGitHubFile(apiUrl, initialMarkdown, token, `add(schedule) ${cleanTitle}`);
    // The read snapshot is pinned to the pre-commit SHA, which does not contain this new file - advance
    // it to the new commit (and drop stale cached reads) so an immediate View resolves the right commit.
    // Pre-seed the new content under its snapshot URL so the View doesn't race GitHub's raw CDN either.
    invalidateCourseReadCache(course, commitSha);
    if (commitSha) {
      course.markdownCache?.set?.(replaceRawGitHubRef(rawUrl, commitSha), initialMarkdown);
    }

    const row = await service.createScheduleRow(courseId, { title: cleanTitle, termId, startDate, endDate, contentPath: rawUrl });
    await _refreshCourseSchedules(course);
    return row;
  }

  // Copy an existing schedule (its content + dates/term) into a new DB schedule + GitHub file. When
  // `firstSessionDate` (YYYY-MM-DD) is given, every dated row in the copied content is shifted so the
  // first session lands on that date, keeping the spacing between sessions (see remapScheduleToStartDate).
  async function copyCourseSchedule(courseId, sourceScheduleId, { title, firstSessionDate = null } = {}) {
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course not found.');
    const token = user.getSetting('gitHubToken', courseId);
    if (!user.canManageCourse(courseId) || !token) throw new Error('You do not have permission (and a GitHub token) to copy schedules for this course.');

    const schedules = await service.getCourseSchedules(courseId);
    const source = schedules.find((s) => s.id === sourceScheduleId);
    if (!source) throw new Error('Source schedule not found.');
    const cleanTitle = (title || `${source.title || 'Schedule'} copy`).trim();

    let content;
    try {
      content = await fetchTextWithRetry(source.contentPath, { cache: 'no-store' });
    } catch {
      content = createInitialScheduleMarkdown(cleanTitle);
    }

    if (firstSessionDate) {
      content = serializeScheduleMarkdown(remapScheduleToStartDate(parseScheduleMarkdown(content || ''), firstSessionDate));
    }

    const path = sanitizeSchedulePath(`${cleanTitle}-${Math.random().toString(36).slice(2, 6)}`);
    const rawUrl = `${course.links.gitHub.rawUrl}/${path}`;
    const apiUrl = `${course.links.gitHub.apiUrl}/${path}`;
    const commitSha = await service.commitGitHubFile(apiUrl, content, token, `copy(schedule) ${cleanTitle}`);
    // Advance the read snapshot to the new commit (and drop stale cached reads), then pre-seed the new
    // content under its snapshot URL so an immediate View resolves the right commit without racing the CDN.
    invalidateCourseReadCache(course, commitSha);
    if (commitSha) {
      course.markdownCache?.set?.(replaceRawGitHubRef(rawUrl, commitSha), content);
    }

    const row = await service.createScheduleRow(courseId, { title: cleanTitle, termId: source.termId || null, startDate: source.startDate || null, endDate: source.endDate || null, contentPath: rawUrl });
    await _refreshCourseSchedules(course);
    return row;
  }

  // Delete a DB-backed schedule: its backing GitHub markdown file and the schedule row. Refuses if
  // any section still references the schedule (reassign or remove those sections first). Callable
  // from the Terms & Sections view, so it takes courseId explicitly.
  async function deleteCourseScheduleById(courseId, scheduleId) {
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course not found.');
    const token = user.getSetting('gitHubToken', courseId);
    if (!user.canManageCourse(courseId) || !token) throw new Error('You do not have permission (and a GitHub token) to delete schedules for this course.');

    const [schedules, sections] = await Promise.all([service.getCourseSchedules(courseId), service.getCourseSections(courseId)]);
    const target = schedules.find((s) => s.id === scheduleId);
    if (!target) throw new Error('Schedule not found.');
    if ((sections || []).some((sec) => sec.scheduleId === scheduleId)) {
      throw new Error('This schedule is assigned to one or more sections. Reassign or remove those sections before deleting it.');
    }

    if (target.contentPath && target.contentPath.startsWith(course.links.gitHub.rawUrl)) {
      const apiUrl = target.contentPath.replace(course.links.gitHub.rawUrl, course.links.gitHub.apiUrl);
      try {
        await service.deleteGitHubFile(apiUrl, token, `remove(schedule) ${target.title || scheduleId}`);
      } catch {
        // The markdown file may already be gone; removing the DB row is what matters.
      }
      course.markdownCache?.delete?.(target.contentPath);
    }

    await service.deleteScheduleRow(scheduleId);
    await _refreshCourseSchedules(course);
  }

  // The section of the enrollment in the current session (the learner's own, or the observed
  // learner's during observe). Lets the learner attendance chart scope to "attended N of M".
  function getCurrentSectionId() {
    return learningSession?.enrollment?.sectionId || null;
  }

  // The term and section of the enrollment in the current session ("Winter 2027 · Section 1 online"),
  // or null for staff and unsectioned courses. Shown to the learner (and an observer) in the TOC.
  function getCurrentSectionLabel() {
    const course = learningSession?.course;
    // Staff aren't in sections (some older staff enrollments still are); observing shows the learner's.
    if (!learningSession?.observeMode && user?.isStaff?.(course?.id)) return null;
    return learnerSectionLabel({ sectionId: getCurrentSectionId(), sections: course?.sections || [], terms: course?.terms || [] });
  }

  // Attendance progress rows for a learner in a course (one per attended session).
  async function getLearnerAttendance(courseId, userId) {
    const result = await service.getProgress({ courseId, userId, types: ['attendance'], limit: 1000 });
    return result.data;
  }

  // Attendance progress rows for a session, joined with the learner's name and email.
  async function getAttendanceResponses(courseId, sessionId) {
    const [progress, learners] = await Promise.all([service.getProgress({ courseId, interactionId: sessionId, types: ['attendance'], limit: 1000 }), service.getEnrolledUsersForCourse(courseId).catch(() => [])]);
    const learnersById = new Map(learners.map((learner) => [learner.id, learner]));
    return progress.data.map((row) => ({ ...row, user: learnersById.get(row.userId) || null }));
  }

  // Record the current user's attendance with the code shown in class. When the session has
  // questions and no answers are given, the result has status 'questions' and nothing is recorded.
  // A newly recorded check-in also posts the learner's attendance points to Canvas.
  async function recordAttendance(courseId, code, answers = null) {
    if (observeSession?.active && learningSession?.observeMode) {
      throw new Error('Attendance cannot be recorded while observing a learner.');
    }
    const result = await service.recordAttendance(courseId, code, answers);
    if (result?.status === 'recorded') {
      await _syncAttendanceToCanvas(result.attended);
    }
    return result;
  }

  async function _syncAttendanceToCanvas(attended) {
    if (!canSubmitToCanvasGradebook) return;
    const request = buildAttendanceGradeRequest({ course: learningSession?.course, learnerEmail: user?.email, attended });
    if (!request) return;
    try {
      await service.makeCanvasGradebookRequest(request);
    } catch (ex) {
      console.error('Failed to sync attendance to Canvas:', ex);
    }
  }

  async function getProgress({ courseId, enrollmentId, userId, topicId = null, interactionId = null, types = null, startDate = null, endDate = null, page = 1, limit = 100 }) {
    return service.getProgress({ courseId, enrollmentId, userId, topicId, interactionId, types, startDate, endDate, page, limit });
  }

  // Delete the learner's own note. Blocked while observing (never mutate the observed learner's notes).
  async function deleteNote(noteId) {
    if (observeSession?.active && learningSession?.observeMode) return;
    if (!noteId) return;
    await service.deleteNote(noteId);
  }

  // Aggregated topic-view counts for the Metrics tab (server-side RPC; no row cap).
  async function getTopicViewsEvidence({ catalogId, startAt = null, endAt = null, sectionId = null, learnerId = null, termId = null }) {
    return service.getTopicViewsEvidence({ catalogId, startAt, endAt, sectionId, learnerId, termId });
  }

  async function repairCourseProgressCache(courseId) {
    const course = await getCourse(courseId);
    if (!course) throw new Error('Course not found for progress repair.');

    const enrollments = await service.allEnrollments(courseId);
    const enrollmentsById = new Map((enrollments || []).filter((enrollment) => enrollment?.id).map((enrollment) => [String(enrollment.id), enrollment]));
    const enrollmentsByLearnerId = new Map((enrollments || []).filter((enrollment) => enrollment?.learnerId).map((enrollment) => [String(enrollment.learnerId), enrollment]));
    const progressRowsByEnrollmentId = new Map();
    let progressRowsProcessed = 0;
    let page = 1;
    const limit = 1000;

    while (true) {
      const result = await service.getProgress({ courseId, page, limit });
      const rows = Array.isArray(result?.data) ? result.data : [];
      progressRowsProcessed += rows.length;

      for (const row of rows) {
        const enrollment = row.enrollmentId ? enrollmentsById.get(String(row.enrollmentId)) : enrollmentsByLearnerId.get(String(row.userId || ''));
        if (!enrollment?.id) {
          continue;
        }
        const key = String(enrollment.id);
        if (!progressRowsByEnrollmentId.has(key)) {
          progressRowsByEnrollmentId.set(key, []);
        }
        progressRowsByEnrollmentId.get(key).push(row);
      }

      if (!result?.hasMore || rows.length === 0) {
        break;
      }
      page += 1;
    }

    let enrollmentsUpdated = 0;
    for (const enrollment of enrollments || []) {
      const rows = progressRowsByEnrollmentId.get(String(enrollment.id)) || [];
      const repairedProgress = repairEnrollmentProgressCache({ enrollment, course, progressRows: rows });
      if (JSON.stringify(enrollment.progress || {}) === JSON.stringify(repairedProgress)) {
        continue;
      }

      const repairedEnrollment = { ...enrollment, progress: repairedProgress };
      await service.saveEnrollment(repairedEnrollment);
      enrollmentsUpdated += 1;

      if (learningSession?.enrollment?.id === enrollment.id) {
        setLearningSession({ ...learningSession, enrollment: repairedEnrollment });
      }
    }

    return {
      enrollmentsScanned: (enrollments || []).length,
      enrollmentsUpdated,
      progressRowsProcessed,
    };
  }

  // Returns identity + progress for a course's enrollments. Without learnerId: the roster with a
  // trimmed progress blob (the client derives metrics and sorts/filters/paginates locally),
  // optionally restricted to enrollments created within [startDate, endDate]. With learnerId:
  // that one learner's full progress blob (the drill-down needs the detail; date range ignored).
  async function getMasteryOverview({ courseId, learnerId = '', sectionId = '', termId = '', startDate = '', endDate = '', includeAttendance = false }) {
    return service.makeMasteryOverviewRequest({
      courseId,
      ...(learnerId ? { learnerId } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(termId ? { termId } : {}),
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(includeAttendance ? { includeAttendance: true } : {}),
    });
  }

  async function unenrollLearner({ enrollmentId }) {
    if (!enrollmentId) {
      throw new Error('An enrollment id is required to unenroll a learner.');
    }
    await service.deleteEnrollment({ id: enrollmentId });
  }

  async function collectLearnerAnalysisEvidence(learnerRow, course, { onProgress = () => {} } = {}) {
    const publishedTopics = Array.isArray(course?.allTopics) ? course.allTopics.filter((t) => t?.state === 'published') : [];
    const progress = learnerRow.progress && typeof learnerRow.progress === 'object' ? learnerRow.progress : {};
    const topicById = new Map(publishedTopics.map((topic) => [String(topic.id), topic]));
    const topicByTitle = new Map(publishedTopics.map((topic) => [String(topic.title || '').trim().toLowerCase(), topic]).filter(([title]) => title));
    const topicSummaries = publishedTopics.map((topic) => {
      const topicProgress = progress[topic.id] || {};
      const interactionCount = Array.isArray(topic.interactions) ? topic.interactions.length : 0;
      const completedCount = completedInteractionCount(topicProgress);
      return {
        topicId: topic.id,
        title: topic.title,
        interactionCount,
        completedInteractionCount: completedCount,
        completion: interactionCount > 0 ? (completedCount >= interactionCount ? 'complete' : 'incomplete') : 'not tracked by interactions',
        ...(Number.isFinite(Number(topicProgress.masteryScore)) ? { masteryPercent: Number(topicProgress.masteryScore) } : {}),
        ...(Number.isFinite(Number(topicProgress.timeSpent)) && Number(topicProgress.timeSpent) > 0 ? { timeSpentSeconds: Number(topicProgress.timeSpent) } : {}),
        ...(topicProgress.lastInteractionAt ? { lastInteractionAt: topicProgress.lastInteractionAt } : {}),
        ...(topicProgress.examCompleted === true ? { examCompleted: true } : {}),
        ...(topicProgress.projectSubmission === true ? { projectSubmitted: true } : {}),
      };
    });
    const completedTopicCount = topicSummaries.filter((topic) => topic.completion === 'complete').length;
    const overallMastery = calculateProgressMastery(progress, course);

    // Fetch Canvas data independently so a missing link, unmatched learner, or API failure does
    // not prevent the email. The model receives an explicit unavailable state instead of zeros.
    let canvasContext = { status: 'not linked' };
    let canvasDeadlineAssignments = [];
    const canvasCourseId = course?.externalRefs?.canvasCourseId;
    if (canvasCourseId && learnerRow.learnerEmail) {
      onProgress('Loading Canvas grades…');
      try {
        const gradeResult = await service.getCanvasGrades({
          courseId: String(canvasCourseId),
          catalogId: course.id,
          learnerEmail: learnerRow.learnerEmail,
          includeAssignmentDueDates: true,
        });
        canvasDeadlineAssignments = gradeResult.assignments || [];
        const dateSourceByName = new Map((gradeResult.assignmentDueDates || [])
          .map((source) => [String(source.name || '').trim().toLowerCase(), source]));
        canvasDeadlineAssignments = canvasDeadlineAssignments.map((assignment) => {
          const source = dateSourceByName.get(String(assignment.name || '').trim().toLowerCase());
          const learnerDueAt = source ? source.learnerDueAt : assignment.dueAt || null;
          const courseDueAt = source?.baseDueAt || source?.courseDueAt || null;
          const dueDateAdjustment = comparePulseCanvasDueDates(learnerDueAt, courseDueAt);
          return {
            ...assignment,
            dueAt: learnerDueAt,
            learnerDueAt,
            courseDueAt,
            learnerDueDate: canvasTimestampToPulseDate(learnerDueAt),
            courseDueDate: canvasTimestampToPulseDate(courseDueAt),
            ...(dueDateAdjustment ? { dueDateAdjustment } : {}),
          };
        });
        const assignments = [...canvasDeadlineAssignments].sort((a, b) => {
          if (Boolean(a.missing) !== Boolean(b.missing)) return a.missing ? -1 : 1;
          const percent = (assignment) => Number.isFinite(assignment.score) && Number.isFinite(assignment.pointsPossible) && assignment.pointsPossible > 0
            ? (assignment.score / assignment.pointsPossible) * 100
            : null;
          const aPercent = percent(a);
          const bPercent = percent(b);
          if (aPercent != null && bPercent != null && aPercent !== bPercent) return aPercent - bPercent;
          if (aPercent != null && bPercent == null) return -1;
          if (aPercent == null && bPercent != null) return 1;
          return String(a.dueAt || '').localeCompare(String(b.dueAt || ''));
        });
        canvasContext = gradeResult.found
          ? { status: 'available', overall: { ...gradeResult.overall, score: roundWholePercent(gradeResult.overall?.score) }, assignments: assignments.slice(0, 20) }
          : { status: 'learner not found in linked Canvas course' };
        if (gradeResult.error) canvasContext = { status: 'unavailable', reason: gradeResult.error };
      } catch (error) {
        canvasContext = { status: 'unavailable', reason: String(error?.message || error).slice(0, 240) };
      }
    }

    // Select the learner's actual schedule: section-derived schedule first, then their saved
    // legacy schedule selection. Never compare a learner against another section's calendar.
    let scheduleContext = { status: 'unavailable' };
    let scheduleTiming = {};
    const scheduleDeadlineItems = [];
    onProgress('Reading the learner’s schedule…');
    try {
      const resolved = resolveLearnerSchedule({
        sectionId: learnerRow.sectionId || null,
        sections: course?.sections || [],
        schedules: course?.schedules || [],
        legacyFiles: course?.schedule?.files || [],
        selectedScheduleFileId: learnerRow.selectedScheduleFileId || null,
      });
      const selectedSchedule = resolved?.source === 'section' ? resolved.schedule : resolved?.legacyFile;
      if (selectedSchedule) {
        scheduleTiming = buildScheduleTimingContext({
          startDate: selectedSchedule.startDate || null,
          endDate: selectedSchedule.endDate || null,
          asOf: new Date(),
        });
      }
      if (resolved?.contentPath) {
        const rawRoot = course?.links?.gitHub?.rawUrl;
        const configuredPath = resolved.contentPath;
        const rawUrl = /^https?:\/\//i.test(configuredPath)
          ? configuredPath
          : rawRoot ? `${rawRoot}/${configuredPath.replace(/^\//, '')}` : null;
        if (!rawUrl) throw new Error('Schedule content path could not be resolved');
        const token = user?.getSetting?.('gitHubToken', course?.id);
        const fetchUrl = await resolveSnapshotRawUrl(rawUrl, token, async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }));
        const response = await fetchWithRetry(fetchUrl, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Schedule request failed (${response.status})`);
        const model = parseScheduleMarkdown(await response.text());
        const overdue = [];
        const upcoming = [];
        for (const week of model?.weeks || []) {
          if (!week.date) continue;
          const dateStatus = scheduleDateStatus(week.date);
          const items = (week.dueItems || []).map((item) => {
            const title = String(item?.text || '').trim();
            if (!title) return null;
            const topic = topicByTitle.get(title.toLowerCase());
            if (!topic) return { title, status: 'unknown' };
            const topicProgress = progress[topic.id] || {};
            const interactions = Array.isArray(topic.interactions) ? topic.interactions : [];
            const interactionTypes = interactions.map((interaction) => String(interaction?.type || '').toLowerCase());
            let status = 'unknown';
            if (interactionTypes.includes('exam')) status = topicProgress.examCompleted === true ? 'complete' : 'incomplete';
            else if (interactionTypes.includes('project')) status = topicProgress.projectSubmission === true ? 'complete' : 'incomplete';
            else if (interactions.length > 0) status = completedInteractionCount(topicProgress) >= interactions.length ? 'complete' : 'incomplete';
            return { title, status };
          }).filter(Boolean);
          const entry = { date: week.date, items };
          for (const item of items) scheduleDeadlineItems.push({ date: week.date, title: item.title, status: item.status });
          if (dateStatus === 'past') overdue.push(entry);
          else if (dateStatus === 'today' || dateStatus === 'future') upcoming.push(entry);
        }
        scheduleContext = { status: 'available', ...scheduleTiming, overdue: overdue.slice(-6), upcoming: upcoming.slice(0, 4) };
      } else if (!resolved) {
        scheduleContext = { status: 'no schedule available' };
      } else {
        scheduleContext = { status: 'schedule content unavailable', ...scheduleTiming };
      }
    } catch (error) {
      scheduleContext = { status: 'unavailable', ...scheduleTiming, reason: String(error?.message || error).slice(0, 240) };
    }
    scheduleContext = {
      ...scheduleContext,
      deadlines: summarizeUpcomingDeadlines({ scheduleItems: scheduleDeadlineItems, canvasAssignments: canvasDeadlineAssignments }),
    };
    // Use the progress event history for a bounded, exact activity summary and for essay examples.
    // The history is also where section attendance check-ins and their self-reported answers live.
    let progressRecords = [];
    let progressHistoryAvailable = false;
    let progressHistoryTruncated = false;
    let activityContext = { status: 'unavailable' };
    onProgress('Reviewing learning activity…');
    try {
      const recordsResult = await service.getProgress({ courseId: course.id, enrollmentId: learnerRow.enrollmentId, page: 1, limit: 1000 });
      progressRecords = recordsResult?.data || [];
      progressHistoryAvailable = true;
      progressHistoryTruncated = recordsResult?.hasMore === true;
      activityContext = summarizeLearnerActivity(progressRecords, {
        topicTitleById: new Map(publishedTopics.map((topic) => [String(topic.id), topic.title])),
        olderRecordsOmitted: recordsResult?.hasMore === true,
      });
    } catch {
      // The current cached last-activity value remains available, but don't invent a timeline.
    }

    let attendanceContext = { status: 'not enabled for learner section' };
    const learnerSection = (course?.sections || []).find((section) => String(section.id) === String(learnerRow.sectionId || ''));
    if (learnerSection?.attendanceEnabled === true) {
      onProgress('Summarizing class attendance…');
      if (!progressHistoryAvailable) {
        attendanceContext = { status: 'unavailable' };
      } else {
        try {
          const attendanceResult = await service.getAttendanceSessions(course.id, learnerSection.id);
          let attendanceRecords = progressRecords.filter((record) => record.type === 'attendance');
          // Activity evidence is capped at 1,000 rows. If that window was truncated, retrieve
          // the learner's complete attendance-only history so old sessions aren't misreported
          // as absences simply because they fell outside the activity window.
          if (progressHistoryTruncated) {
            attendanceRecords = [];
            let page = 1;
            let hasMore = true;
            while (hasMore) {
              const attendancePage = await service.getProgress({ courseId: course.id, enrollmentId: learnerRow.enrollmentId, types: ['attendance'], page, limit: 1000 });
              attendanceRecords.push(...(attendancePage?.data || []));
              hasMore = attendancePage?.hasMore === true;
              page += 1;
            }
          }
          attendanceContext = summarizeSectionAttendance(
            attendanceResult?.sessions || [],
            attendanceRecords,
          );
        } catch {
          attendanceContext = { status: 'unavailable' };
        }
      }
    }

    // Include a few recent essay examples, paired with the prompt where the topic content can be
    // resolved. Keep excerpts short and treat them as untrusted learner-provided text in the prompt.
    const essayExamples = [];
    if (progressHistoryAvailable) {
      onProgress('Reviewing essay responses…');
      try {
        const seen = new Set();
        const essayRows = progressRecords.filter((record) => record?.type === 'quizSubmit' && record?.details?.type === 'essay' && typeof record.details.essay === 'string' && record.details.essay.trim());
        for (const record of essayRows) {
          const interactionId = String(record.interactionId || '');
          if (interactionId && seen.has(interactionId)) continue;
          if (interactionId) seen.add(interactionId);
          const topic = topicById.get(String(record.topicId || ''));
          let question = '';
          if (topic?.path) {
            try {
              let markdownUrl = topic.path;
              const token = user?.getSetting?.('gitHubToken', course?.id);
              markdownUrl = await resolveSnapshotRawUrl(markdownUrl, token, async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }));
              const topicResponse = await fetchWithRetry(markdownUrl, { cache: 'no-store' });
              if (topicResponse.ok) {
                const markdown = await topicResponse.text();
                const blocks = markdown.matchAll(/```masteryls\s*\n?([\s\S]*?)```/g);
                for (const block of blocks) {
                  const parsed = parseInteractionMeta(block[1]);
                  if (parsed.meta?.id === interactionId && parsed.meta?.type === 'essay') {
                    question = String(parsed.body || '').slice(0, 500);
                    break;
                  }
                }
              }
            } catch {}
          }
          essayExamples.push({
            topic: topic?.title || 'Unknown topic',
            question: question || 'Question text unavailable',
            response: String(record.details.essay).trim().slice(0, 1200),
            evaluationFeedback: String(record.details.feedback || '').trim().slice(0, 700),
            submittedAt: record.createdAt || null,
            ...(Number.isFinite(Number(record.details.percentCorrect)) ? { scorePercent: Number(record.details.percentCorrect) } : {}),
          });
          if (essayExamples.length >= 3) break;
        }
      } catch {
        // Essay history is optional evidence; do not block generation if it cannot be read.
      }
    }

    const focusTopics = [...topicSummaries]
      .filter((topic) => topic.completion === 'incomplete' || (Number.isFinite(topic.masteryPercent) && topic.masteryPercent < 80))
      .sort((a, b) => (a.completion === b.completion ? (a.masteryPercent ?? 101) - (b.masteryPercent ?? 101) : a.completion === 'incomplete' ? -1 : 1))
      .slice(0, 12);
    const focusTopicIds = new Set(focusTopics.map((topic) => topic.topicId));
    for (const topic of [...topicSummaries]
      .filter((entry) => !focusTopicIds.has(entry.topicId) && Number.isFinite(entry.timeSpentSeconds))
      .sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds)) {
      if (focusTopics.length >= 12) break;
      focusTopics.push(topic);
    }
    const totalInteractionCount = topicSummaries.reduce((sum, topic) => sum + topic.interactionCount, 0);
    const completedInteractionTotal = topicSummaries.reduce((sum, topic) => sum + topic.completedInteractionCount, 0);
    const totalTimeSpentSeconds = topicSummaries.reduce((sum, topic) => sum + (topic.timeSpentSeconds || 0), 0);
    const hasTrackedInteractions = totalInteractionCount > 0;
    const hasTimeData = topicSummaries.some((topic) => Number.isFinite(topic.timeSpentSeconds));
    const analysisEvidence = {
      generatedAt: new Date().toISOString(),
      overall: {
        masteryPercent: overallMastery,
        publishedTopicCount: publishedTopics.length,
        fullyCompletedInteractionTopics: hasTrackedInteractions ? completedTopicCount : null,
        completedInteractions: hasTrackedInteractions ? completedInteractionTotal : null,
        totalTrackedInteractions: hasTrackedInteractions ? totalInteractionCount : null,
        interactionCompletionPercent: hasTrackedInteractions ? Math.round((completedInteractionTotal / totalInteractionCount) * 100) : null,
        totalTimeSpentSeconds: hasTimeData ? totalTimeSpentSeconds : null,
        lastActivityAt: activityContext.status === 'available' ? activityContext.latestActivityAt : learnerRow.lastActivityAt || null,
      },
      topicProgress: focusTopics,
      canvas: canvasContext,
      schedule: scheduleContext,
      activity: activityContext,
      attendance: attendanceContext,
      essayExamples,
    };
    return analysisEvidence;
  }

  async function collectCourseSectionPulseEvidence({ rows, course, term, sections = [], sectionId = null, onProgress = () => {} }) {
    const roster = Array.isArray(rows) ? rows : [];
    const selectedSections = sections.filter((section) => section?.attendanceEnabled === true);
    const snapshotAt = new Date();
    const startDate = term?.startDate ? `${term.startDate}T00:00:00.000Z` : null;
    const termEnd = term?.endDate ? new Date(`${term.endDate}T23:59:59.999Z`) : null;
    const endDate = termEnd && termEnd.getTime() < snapshotAt.getTime() ? termEnd.toISOString() : snapshotAt.toISOString();
    const dateBounds = { startDate, endDate };
    const evidence = {
      generatedAt: snapshotAt.toISOString(),
      term: { title: term?.title || null, startDate: term?.startDate || null, endDate: term?.endDate || null },
      sources: {},
    };

    onProgress('Summarizing course activity and essays…');
    try {
      const progressSummary = await service.getPulseProgressEvidence({
        catalogId: course.id,
        startAt: startDate,
        endAt: endDate,
        sectionId,
      });

      // Essay prompts are read once per topic, even if several learners submitted in that topic.
      const essayTopicIds = [...new Set(progressSummary.essayExamples.map((essay) => essay.topicId).filter(Boolean))];
      const essayQuestionByKey = new Map();
      for (const topicId of essayTopicIds) {
        const topic = (course.allTopics || []).find((entry) => String(entry.id) === String(topicId));
        if (!topic?.path) continue;
        try {
          const token = user?.getSetting?.('gitHubToken', course.id);
          const markdownUrl = await resolveSnapshotRawUrl(topic.path, token, async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }));
          const response = await fetchWithRetry(markdownUrl, { cache: 'no-store' });
          if (!response.ok) continue;
          const markdown = await response.text();
          for (const block of markdown.matchAll(/```masteryls\s*\n?([\s\S]*?)```/g)) {
            const parsed = parseInteractionMeta(block[1]);
            if (parsed.meta?.type === 'essay') essayQuestionByKey.set(`${topicId}:${parsed.meta.id}`, String(parsed.body || '').slice(0, 500));
          }
        } catch {}
      }
      evidence.sources.progressActivity = decoratePulseProgressEvidence(progressSummary, course.allTopics || [], essayQuestionByKey);
    } catch (error) {
      evidence.sources.progressActivity = { status: 'unavailable', reason: String(error?.message || error).slice(0, 240) };
    }

    if (selectedSections.length) {
      onProgress('Summarizing class attendance…');
      try {
        const sessionGroups = await Promise.all(selectedSections.map(async (section) => {
          const attendance = await service.getAttendanceSessions(course.id, section.id);
          return { sectionId: section.id, enrolledCount: attendance.enrolledCount, sessions: attendance.sessions };
        }));
        evidence.sources.attendance = summarizePulseAttendance(sessionGroups, sections, dateBounds);
      } catch (error) {
        evidence.sources.attendance = { status: 'unavailable', reason: String(error?.message || error).slice(0, 240) };
      }
    } else {
      evidence.sources.attendance = { status: 'not enabled for the selected roster' };
    }

    onProgress('Reading schedules and deadlines…');
    try {
      const rosterSectionIds = new Set(roster.map((row) => String(row.sectionId || '')).filter(Boolean));
      const sectionById = new Map((course.sections || []).map((section) => [String(section.id), section]));
      const scheduleIds = new Set([...rosterSectionIds].map((id) => sectionById.get(id)?.scheduleId).filter(Boolean).map(String));
      const schedules = (course.schedules || []).filter((schedule) => scheduleIds.has(String(schedule.id)));
      const topicByTitle = new Map((course.allTopics || []).map((topic) => [String(topic.title || '').trim().toLowerCase(), topic]));
      const deadlineItems = [];
      const unavailableSchedules = [];
      const rosterWithoutAssignedSchedule = roster.filter((row) => !sectionById.get(String(row.sectionId || ''))?.scheduleId).length;
      for (const schedule of schedules) {
        if (!schedule.contentPath) {
          unavailableSchedules.push({ title: schedule.title, status: 'content path unavailable' });
          continue;
        }
        try {
          const rawRoot = course?.links?.gitHub?.rawUrl;
          const contentPath = schedule.contentPath;
          const rawUrl = /^https?:\/\//i.test(contentPath) ? contentPath : rawRoot ? `${rawRoot}/${contentPath.replace(/^\//, '')}` : null;
          if (!rawUrl) throw new Error('Schedule content path could not be resolved');
          const token = user?.getSetting?.('gitHubToken', course.id);
          const fetchUrl = await resolveSnapshotRawUrl(rawUrl, token, async ({ owner, repository, ref }) => service.resolveGitHubSnapshotRef({ owner, repository, ref }));
          const response = await fetchWithRetry(fetchUrl, { cache: 'no-store' });
          if (!response.ok) throw new Error(`Schedule request failed (${response.status})`);
          const scheduleModel = parseScheduleMarkdown(await response.text());
          const assignedRows = roster.filter((row) => String(sectionById.get(String(row.sectionId || ''))?.scheduleId || '') === String(schedule.id));
          const scheduledDueItems = getPulseScheduleDueItems(scheduleModel?.weeks, {
            startDate: term?.startDate,
            endDate: term?.endDate,
            referenceDate: snapshotAt,
          });
          for (const dueItem of scheduledDueItems) {
            const title = dueItem.item;
            const topic = topicByTitle.get(title.toLowerCase());
            const interactionTypes = (topic?.interactions || []).map((interaction) => String(interaction?.type || '').toLowerCase());
            let completeCount = 0;
            let incompleteCount = 0;
            let unknownCount = 0;
            for (const row of assignedRows) {
              const topicProgress = topic ? row.progress?.[topic.id] || {} : null;
              if (!topicProgress || interactionTypes.length === 0) {
                unknownCount += 1;
              } else if (interactionTypes.includes('exam')) {
                topicProgress.examCompleted === true ? completeCount++ : incompleteCount++;
              } else if (interactionTypes.includes('project')) {
                topicProgress.projectSubmission === true ? completeCount++ : incompleteCount++;
              } else {
                const completed = Number(topicProgress.completedCount) || 0;
                completed >= interactionTypes.length ? completeCount++ : incompleteCount++;
              }
            }
            deadlineItems.push({
              schedule: schedule.title,
              date: dueItem.date,
              displayDate: dueItem.displayDate,
              item: title,
              learnersAssigned: assignedRows.length,
              // Default completion source. Upgraded to 'canvas' during reconciliation when the course
              // is linked to Canvas and this milestone matches a Canvas assignment. When it stays
              // 'in-app' (course not linked to Canvas, or no matching assignment), the inApp* counts
              // ARE the authoritative completion; when it becomes 'canvas', they are only the subset
              // who submitted through MasteryLS and must not be used as the milestone completion.
              completionSource: 'in-app',
              inAppCompleted: completeCount,
              inAppIncomplete: incompleteCount,
              inAppStatusUnavailableFor: unknownCount,
              timing: scheduleDateStatus(dueItem.date, snapshotAt),
              completionAsOf: snapshotAt.toISOString(),
            });
          }
        } catch (error) {
          unavailableSchedules.push({ title: schedule.title, status: String(error?.message || error).slice(0, 180) });
        }
      }
      evidence.sources.schedule = {
        status: schedules.length ? 'available' : 'no schedule assigned to this roster',
        termStart: term?.startDate || null,
        termEnd: term?.endDate || null,
        rosterWithoutAssignedSchedule,
        deadlines: deadlineItems.sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 40),
        unavailableSchedules,
      };
    } catch (error) {
      evidence.sources.schedule = { status: 'unavailable', reason: String(error?.message || error).slice(0, 240) };
    }

    if (course?.externalRefs?.canvasCourseId && roster.some((row) => row.learnerEmail)) {
      onProgress('Loading Canvas grade summaries…');
      try {
        // One edge-function request batches three paginated Canvas API reads for the whole roster;
        // this avoids one gradebook request per learner.
        const canvas = await service.getCanvasRosterGrades({
          courseId: String(course.externalRefs.canvasCourseId),
          catalogId: course.id,
          emails: roster.map((row) => row.learnerEmail).filter(Boolean),
          startDate: term?.startDate || null,
          endDate: term?.endDate || null,
        });
        const canvasSummary = summarizeCanvasRosterGrades(canvas.gradesByEmail, roster, sections, canvas);
        evidence.sources.canvas = reconcilePulseCanvasAssignments(canvasSummary, evidence.sources.schedule?.deadlines);
        // Canvas is authoritative for milestone completion; attach it to the schedule deadlines so a
        // Canvas-graded milestone reports Canvas submissions, not the MasteryLS in-app subset.
        if (evidence.sources.schedule && Array.isArray(evidence.sources.schedule.deadlines)) {
          evidence.sources.schedule.deadlines = reconcileScheduleDeadlinesWithCanvas(evidence.sources.schedule.deadlines, evidence.sources.canvas.assignments);
        }
      } catch (error) {
        evidence.sources.canvas = { status: 'unavailable', reason: String(error?.message || error).slice(0, 240) };
      }
    } else {
      evidence.sources.canvas = { status: 'not linked' };
    }

    return evidence;
  }

  async function generateLearnerFeedback(learnerRow, course, { onProgress = () => {} } = {}) {
    const senderName = user?.name || 'Your Instructor';
    const analysisEvidence = await collectLearnerAnalysisEvidence(learnerRow, course, { onProgress });
    onProgress('Drafting learner feedback…');
    const result = await aiLearnerFeedbackGenerator(senderName, { ...learnerRow, feedbackContext: analysisEvidence }, course);
    if (typeof result === 'string') {
      return { subject: `Your progress in ${course?.title || 'the course'}`, body: result };
    }
    return result;
  }

  // Record that a pulse was generated. Observability (log + metric) fires for EVERY pulse; a
  // progress-table audit row is written only when a learner takes their OWN pulse — a staff member
  // generating a learner/section/course pulse is not the learner's activity, and the progress RLS
  // only permits inserting a row for your own userId. A failed audit row never blocks the pulse.
  async function recordPulseGenerated({ course, targetType, targetId, enrollmentId, pulseType = 'pulse', termId = null, pulseId = null }) {
    const courseName = course?.title || course?.name;
    const metricType = pulseType === 'feedback' ? 'feedback' : 'analysis';
    recordPulse(courseName, { target: targetType, type: metricType });

    if (targetType === 'learner' && enrollmentId && String(user?.id) === String(targetId)) {
      try {
        await service.addProgress(user.id, course?.id, enrollmentId, null, null, 'pulse', 0, { pulseType, pulseId, termId });
      } catch (error) {
        console.error(`Unable to record pulse progress: ${error.message}`);
      }
    }
  }

  async function getTopicProgress(types = ['quizSubmit', 'canvasGradebookSubmit']) {
    if (!learningSession?.enrollment || !learningSession?.topic) return {};

    const progressItems = await getProgress({ topicId: learningSession.topic.id, enrollmentId: learningSession.enrollment.id, types, limit: 1000 });
    return progressItems.data.reduce((acc, item) => {
      const interactionId = item.interactionId;
      if (!acc[interactionId] || new Date(item.createdAt) > new Date(acc[interactionId].createdAt)) {
        acc[interactionId] = item;
      }
      return acc;
    }, {});
  }

  async function getSurveySummary(interactionId) {
    const progressItems = await getProgress({ interactionId, types: ['quizSubmit'], limit: 1000 });
    // Only use the user's latest submission
    const voters = progressItems.data.reduce((acc, item) => {
      const userId = item.userId;
      if (!acc[userId] || new Date(item.createdAt) > new Date(acc[userId].creationDate)) {
        acc[userId] = item;
      }
      return acc;
    }, {});

    const votes = {};
    Object.values(voters).forEach((userProgress) => {
      const answers = userProgress.details.selected;
      answers.forEach((answer) => {
        votes[answer] = votes[answer] ? (votes[answer] += 1) : 1;
      });
    });

    return { voters: Object.keys(voters).length, votes };
  }

  async function getLikertSummary(interactionId, { questions = [], scaleValues = [], startDate = null, endDate = null } = {}) {
    const progressItems = await getProgress({ interactionId, types: ['quizSubmit'], limit: 1000, startDate: startDate || undefined, endDate: endDate || undefined });

    // Only use each learner's latest submission.
    const voters = progressItems.data.reduce((acc, item) => {
      const userId = item.userId;
      if (!acc[userId] || new Date(item.createdAt) > new Date(acc[userId].creationDate)) {
        acc[userId] = item;
      }
      return acc;
    }, {});

    const latestResponsesByUser = Object.values(voters).map((item) => ({
      responses: item?.details?.responses || {},
    }));

    return summarizeLikertResponses({
      questions,
      scaleValues,
      latestResponsesByUser,
    });
  }

  async function renderCanvasTopicHtml(course, topic) {
    if (topic.type === 'video' || topic.type === 'embedded') {
      return `<iframe style="width: 1280px; height: 720px; max-width: 100%;" src="${topic.path}" title="${topic.title} YouTube video player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />`;
    }

    let md = await getTopic(topic);
    // Canvas inserts its own title header, so remove any top-level headers from the markdown.
    md = md.replace(/^\w*#\s.+\n/gm, '');
    return ReactDOMServer.renderToStaticMarkup(<MarkdownStatic course={course} topic={topic} content={md} languagePlugins={[]} />);
  }

  const canvasSync = createCanvasSync({ service, renderTopicHtml: renderCanvasTopicHtml });

  async function verifyCanvasAccess(course) {
    const token = user.getSetting('gitHubToken', course.id);
    if (!(await service.verifyGitHubAccount(token))) {
      throw new Error('You do not have permission to associate this course with canvas.');
    }
  }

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

  function parseScheduleDateToIso(dateText) {
    const raw = String(dateText || '').trim();
    if (!raw) {
      return null;
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const parsed = new Date(`${raw}T23:59:00`);
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    }

    const partsMatch = raw.match(/^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s+(\d{4}))?$/);
    if (partsMatch) {
      const year = partsMatch[3] ? Number(partsMatch[3]) : new Date().getFullYear();
      const parsed = new Date(`${partsMatch[1]} ${Number(partsMatch[2])}, ${year} 23:59:00`);
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    }

    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      parsed.setHours(23, 59, 0, 0);
      return parsed.toISOString();
    }

    return null;
  }

  // Every schedule a Canvas link can read due dates from: the course's DB schedule rows (oldest
  // first = default). Never section-locked - this is a course-level choice.
  function getCanvasScheduleChoices(course) {
    return _courseScheduleRows(course).map((row) => ({ id: row.id, title: row.title || 'Schedule', path: row.contentPath }));
  }

  function _selectCanvasSchedule(course, selectedScheduleFileId) {
    const choices = getCanvasScheduleChoices(course);
    return choices.find((file) => file.id === selectedScheduleFileId) || choices[0] || null;
  }

  async function getScheduleDueDatesByTopicId(course, selectedScheduleFileId = null) {
    const selected = _selectCanvasSchedule(course, selectedScheduleFileId);
    if (!selected?.path) {
      return {};
    }

    const markdown = await fetchTextWithRetry(selected.path, { cache: 'no-store' });
    const model = parseScheduleMarkdown(markdown || '');
    const rawRoot = course.links?.gitHub?.rawUrl;
    const selectedRepoPath = repoRelativePathFromRawUrl(selected.path, rawRoot);

    const topicByRepoPath = new Map();
    const topicByTitle = new Map();
    course.allTopics.forEach((topic) => {
      const repoPath = repoRelativePathFromRawUrl(topic.path, rawRoot);
      if (repoPath) {
        topicByRepoPath.set(repoPath, topic.id);
      }
      if (topic.title) {
        topicByTitle.set(topic.title.trim().toLowerCase(), topic.id);
      }
    });

    const dueDatesByTopicId = {};
    const weeks = Array.isArray(model?.weeks) ? model.weeks : [];
    weeks.forEach((row) => {
      const dueAt = parseScheduleDateToIso(row?.date || '');
      if (!dueAt) {
        return;
      }

      const dueItems = Array.isArray(row?.dueItems) ? row.dueItems : [];
      dueItems.forEach((item) => {
        const href = String(item?.href || '').trim();
        const text = String(item?.text || '').trim();

        let topicId = null;
        if (href) {
          const repoPath = resolveRelativeRepoPath(selectedRepoPath, href);
          topicId = topicByRepoPath.get(repoPath) || null;
        }
        if (!topicId && text) {
          topicId = topicByTitle.get(text.toLowerCase()) || null;
        }
        if (!topicId) {
          return;
        }

        const topic = course.topicFromId(topicId);
        if (topic?.type === 'exam' || topic?.type === 'project') {
          dueDatesByTopicId[topicId] = dueAt;
        }
      });
    });

    return dueDatesByTopicId;
  }

  async function repairCanvas(course, canvasCourseId, setUpdateMessage) {
    await verifyCanvasAccess(course);
    const updatedCourse = Course.copy(course);
    await canvasSync.repairCanvasReferences({ updatedCourse, canvasCourseId, setUpdateMessage });

    setUpdateMessage(`Updating course information`);
    await updateCourseStructure(updatedCourse, null, `linked to canvas courseId ${canvasCourseId}`);
  }

  async function unlinkFromCanvas(course, deleteExisting = false, setUpdateMessage = () => {}) {
    await verifyCanvasAccess(course);

    const updatedCourse = Course.copy(course);

    if (deleteExisting && updatedCourse.externalRefs?.canvasCourseId) {
      setUpdateMessage(`Cleaning up existing Canvas course content`);
      await canvasSync.cleanCanvasCourse({ canvasCourseId: updatedCourse.externalRefs.canvasCourseId, catalogId: updatedCourse.id, setUpdateMessage });
    }

    setUpdateMessage(`Removing Canvas references`);
    canvasSync.removeCanvasReferences(updatedCourse);

    setUpdateMessage(`Updating course information`);
    await updateCourseStructure(updatedCourse, null, `unlinked from canvas`);
  }

  async function linkToCanvas(course, canvasCourseId, deleteExisting, setUpdateMessage, selectedScheduleFileId = null, selectedTopicIds = []) {
    await verifyCanvasAccess(course);

    const updatedCourse = Course.copy(course);
    const selectedSchedule = _selectCanvasSchedule(updatedCourse, selectedScheduleFileId);
    updatedCourse.externalRefs = {
      ...updatedCourse.externalRefs,
      canvasCourseId,
      ...(selectedSchedule?.id ? { canvasScheduleFileId: selectedSchedule.id } : {}),
    };
    if (!selectedSchedule?.id && updatedCourse.externalRefs?.canvasScheduleFileId) {
      const { canvasScheduleFileId, ...remainingRefs } = updatedCourse.externalRefs;
      updatedCourse.externalRefs = remainingRefs;
    }

    if (deleteExisting) {
      setUpdateMessage(`Cleaning up existing Canvas course content`);
      await canvasSync.cleanCanvasCourse({ canvasCourseId, catalogId: updatedCourse.id, setUpdateMessage });
      // The wipe deleted the Reading interactions / Attendance assignments too.
      canvasSync.clearCourseAssignmentRefs(updatedCourse);
    }

    const dueDatesByTopicId = await getScheduleDueDatesByTopicId(updatedCourse, selectedSchedule?.id || null);
    await canvasSync.linkCourseResources({
      updatedCourse,
      canvasCourseId,
      setUpdateMessage,
      dueDatesByTopicId,
      selectedTopicIds,
      onTopicUpdateError: (topic, error) => {
        console.error(`Failed to link topic '${topic.title}' to Canvas: ${error.message}`);
        setUpdateMessage(`Failed to link topic '${topic.title}' to Canvas: ${error.message}`);
      },
    });

    setUpdateMessage(`Updating course information`);
    await updateCourseStructure(updatedCourse, null, `linked to canvas courseId ${canvasCourseId}`);
  }

  async function updateCanvasPage(course, topic, canvasCourseId) {
    return canvasSync.updateCanvasTopic({ course, topic, canvasCourseId });
  }

  // Create the course-level "Reading interactions" Canvas assignment that mirrors learner mastery,
  // and persist its id on course.externalRefs so later mastery posts can target it. Idempotent:
  // returns the course unchanged if the assignment already exists.
  async function createMasteryAssignment(course) {
    await verifyCanvasAccess(course);
    const canvasCourseId = course?.externalRefs?.canvasCourseId;
    if (!canvasCourseId) {
      throw new Error('Link the course to Canvas before creating the mastery assignment.');
    }
    if (course?.externalRefs?.canvasMasteryAssignmentId) {
      return course;
    }

    const assignment = await canvasSync.createMasteryAssignment({ canvasCourseId, catalogId: course.id });
    const updatedCourse = Course.copy(course);
    updatedCourse.externalRefs = { ...updatedCourse.externalRefs, canvasMasteryAssignmentId: assignment.id };
    await updateCourseStructure(updatedCourse, null, 'add(canvas) reading interactions mastery assignment');
    return updatedCourse;
  }

  // Create the course-level "Attendance" Canvas assignment and persist its id and point values on
  // course.externalRefs.attendance. Idempotent: returns the course unchanged if it already exists.
  async function createAttendanceAssignment(course, { pointsPerSession = DEFAULT_ATTENDANCE_POINTS_PER_SESSION, pointsPossible = DEFAULT_ATTENDANCE_POINTS_POSSIBLE } = {}) {
    await verifyCanvasAccess(course);
    const canvasCourseId = course?.externalRefs?.canvasCourseId;
    if (!canvasCourseId) {
      throw new Error('Link the course to Canvas before creating the attendance assignment.');
    }
    if (course?.externalRefs?.attendance?.canvasAssignmentId) {
      return course;
    }
    pointsPerSession = Number(pointsPerSession);
    pointsPossible = Number(pointsPossible);
    if (!(pointsPerSession > 0) || !(pointsPossible > 0)) {
      throw new Error('Attendance points must be greater than zero.');
    }

    const assignment = await canvasSync.createAttendanceAssignment({ canvasCourseId, catalogId: course.id, pointsPerSession, pointsPossible });
    const updatedCourse = Course.copy(course);
    updatedCourse.externalRefs = { ...updatedCourse.externalRefs, attendance: { canvasAssignmentId: assignment.id, pointsPerSession, pointsPossible } };
    await updateCourseStructure(updatedCourse, null, 'add(canvas) attendance assignment');
    return updatedCourse;
  }

  function _generateTopicPath(course, topicTitle, topicDescription, topicType) {
    if (topicType === 'embedded') {
      return topicDescription || `https://www.youtube.com/embed/HXNx_Gp0jyM`;
    }

    const slugTitle = topicTitle
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/--+/g, '-')
      .trim('-');
    const topicFolder = topicType === 'schedule' ? 'schedule' : 'instruction';
    return `${course.links.gitHub.rawUrl}/${topicFolder}/${slugTitle}/${slugTitle}.md`;
  }

  function _resolveUniqueTopicPath(course, topicPath, existingPaths) {
    const rawRoot = course?.links?.gitHub?.rawUrl;
    if (!rawRoot || !topicPath || !existingPaths) {
      return topicPath;
    }

    const isExternalHttpPath = /^https?:\/\//i.test(topicPath) && !topicPath.startsWith(`${rawRoot}/`);
    if (isExternalHttpPath) {
      return topicPath;
    }

    const match = topicPath.match(new RegExp(`^${rawRoot.replace(/[.*+?^${}()|[\\]\\]/g, '\\\\$&')}/([^/]+)/([^/]+)/\\2\\.md$`));
    if (!match) {
      return topicPath;
    }

    const folder = match[1];
    const baseSlug = match[2];
    let suffix = 1;
    let candidatePath = topicPath;

    while (existingPaths.has(candidatePath)) {
      suffix += 1;
      const nextSlug = `${baseSlug}-${suffix}`;
      candidatePath = `${rawRoot}/${folder}/${nextSlug}/${nextSlug}.md`;
    }

    return candidatePath;
  }

  function _extractInteractionIds(content) {
    return extractInteractionMetas(content)
      .filter((meta) => meta.id && isSubmittableInteractionType(meta.type))
      .map((meta) => meta.id);
  }

  function invalidateCourseReadCache(course = learningSession?.course, nextSnapshotSha = null) {
    const rawRoot = course?.links?.gitHub?.rawUrl;
    if (!rawRoot) {
      return;
    }

    if (nextSnapshotSha) {
      setRawGitHubSnapshot(rawRoot, nextSnapshotSha);
    } else {
      invalidateRawGitHubSnapshot(rawRoot);
    }

    if (course?.markdownCache?.clear) {
      course.markdownCache.clear();
    }
  }

  function _areStringArraysEqual(left, right) {
    if (left === right) {
      return true;
    }

    if (!Array.isArray(left) || !Array.isArray(right)) {
      return false;
    }

    if (left.length !== right.length) {
      return false;
    }

    for (let i = 0; i < left.length; i += 1) {
      if (left[i] !== right[i]) {
        return false;
      }
    }

    return true;
  }

  return {
    login,
    logout,
    updateUserProfile,
    user,
    getEnrollmentUiSettings,
    saveEnrollmentUiSettings,
    setEnrollmentPulsePromptsDisabled,
    toggleSidebar,
    setDiscussionToggleHandler,
    toggleDiscussion,
    courseCatalog,
    getCourse,
    downloadCourseOffline,
    isOfflineCourseDownloading,
    getOfflineCourses,
    updateOfflineEnrollmentSnapshot,
    deleteOfflineCourse,
    searchCourse,
    reindexCourse,
    regenerateTopicDescriptions,
    generateTopicDescription,
    updateTopicDescription,
    setCurrentCourse,
    getTemplateRepositories,
    createCourse,
    updateCourseStructure,
    addModule,
    renameModule,
    removeModule,
    addTopic,
    generateTopic,
    generateTopics,
    getTopic,
    getTopicForEdit,
    removeTopic,
    renameTopic,
    updateTopic,
    getAdjacentTopic,
    getScheduleTopic,
    getScheduleFiles,
    getCanvasScheduleChoices,
    getSelectedScheduleFile,
    setSelectedScheduleFile,
    createSchedule,
    renameScheduleFile,
    deleteCourseSchedule,
    getScheduleTopicContent,
    getScheduleTopicContentForEdit,
    updateScheduleTopicContent,
    addTopicFiles,
    deleteTopicFiles,
    getTopicFiles,
    downloadTopicFiles,
    getEssayInteractionFeedback,
    getChoiceInteractionFeedback,
    getPromptResponse,
    getAiWebPageFeedback,
    getCriteriaTargetFeedback,
    getGithubInteractionFeedback,
    getGithubQuestions,
    gradeGithubAnswers,
    getFileInteractionFeedback,
    getAiWebPageResponse,
    validateUrlFromServer,
    addProgress,
    repairCourseProgressCache,
    uploadSubmissionFile,
    clearSubmissionFolder,
    getSubmissionFileUrl,
    syncProjectInteractionGrade,
    isLearnerInCanvasCourse,
    canSubmitToCanvasGradebook,
    getProgress,
    deleteNote,
    getTopicViewsEvidence,
    getMasteryOverview,
    unenrollLearner,
    collectLearnerAnalysisEvidence,
    collectCourseSectionPulseEvidence,
    generateLearnerFeedback,
    recordPulseGenerated,
    getTopicProgress,
    getSurveySummary,
    getLikertSummary,
    getExamState,
    getDraState,
    saveDraState,
    updateDraProgress,
    generateDraScenario,
    getDraStakeholderResponse,
    getDraEvaluation,
    getDraCoaching,
    getInterviewState,
    saveInterviewState,
    updateInterviewProgress,
    recordVideoLinkView,
    generateInterviewScenario,
    generateInterviewJobDescription,
    getInterviewSessionResponse,
    getInterviewEvaluation,
    getInterviewCoaching,
    repairCanvas,
    unlinkFromCanvas,
    linkToCanvas,
    updateCanvasPage,
    createMasteryAssignment,
    createAttendanceAssignment,
    getAttendanceTopic,
    getSectionsTopic,
    getMasteryTopic,
    courseHasAttendance,
    setSectionAttendanceEnabled,
    getCourseTerms,
    createTerm,
    updateTerm,
    createSection,
    updateSection,
    deleteSection,
    deleteTerm,
    setEnrollmentSection,
    getCourseSectionsAndSchedules,
    updateSchedule,
    createCourseSchedule,
    copyCourseSchedule,
    deleteCourseScheduleById,
    getCurrentSectionId,
    getCurrentSectionLabel,
    openAttendance,
    closeAttendance,
    getOpenAttendance,
    getAttendanceSessions,
    getLearnerAttendance,
    getAttendanceResponses,
    recordAttendance,
    service,
  };
}

export default useCourseOperations;
