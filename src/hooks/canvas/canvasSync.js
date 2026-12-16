// project, dra, and interview topics are all "graded assignment" targets: they submit a
// score + non-authoritative feedback comment to the Canvas gradebook (see
// useCourseOperations.jsx's addProgress Canvas-sync branch for dra/interview).
const ASSIGNMENT_TOPIC_TYPES = ['project', 'dra', 'interview'];

// dra/interview backing files hold only author configuration (discipline, difficulty, job
// description, ...), not learner-facing content - the actual scenario is generated
// per-learner and lives entirely in MasteryLS, so there's nothing meaningful to render into
// the Canvas assignment description.
const MASTERYLS_ONLY_TOPIC_TYPES = ['dra', 'interview'];

// Names of the course-level Canvas assignments MasteryLS creates; repair matches them by name.
export const MASTERY_ASSIGNMENT_NAME = 'Reading interactions';
export const ATTENDANCE_ASSIGNMENT_NAME = 'Attendance';

function topicCanvasTarget(topic) {
  if (topic?.type === 'exam') {
    return 'quiz';
  }
  if (ASSIGNMENT_TOPIC_TYPES.includes(topic?.type)) {
    return 'assignment';
  }
  return 'page';
}

function pointsForTopic(topic) {
  if (topic?.type === 'exam') {
    return Number(topic?.points ?? 200);
  }
  if (ASSIGNMENT_TOPIC_TYPES.includes(topic?.type)) {
    return Number(topic?.points ?? 100);
  }
  return undefined;
}

function submissionTypesForTopic(topic) {
  // dra/interview never collect an actual submission through Canvas - completion happens in
  // MasteryLS, which then posts a minimal text-entry "submission" (see
  // useCourseOperations.jsx's addProgress Canvas-sync branch) purely so Canvas registers a
  // real submission record. That's what makes Canvas show its "needs grading" indicator in
  // the gradebook, the same way it does for project topics that submit a URL - without a
  // submission record at all (submission_types: ['none']), nothing signals to the instructor
  // that the student completed the work.
  return MASTERYLS_ONLY_TOPIC_TYPES.includes(topic?.type) ? ['online_text_entry'] : ['online_url'];
}

export function hasCanvasTopicLink(topic) {
  return !!(topic?.externalRefs?.canvasPageId || topic?.externalRefs?.canvasQuizId || topic?.externalRefs?.canvasAssignmentId);
}

export function getCanvasCourseUrl(canvasCourseId) {
  if (!canvasCourseId) {
    return null;
  }
  return `https://byu.instructure.com/courses/${canvasCourseId}`;
}

// A learner's Canvas grades page for a course. Canvas's web route needs the numeric Canvas
// user id (resolved server-side via the canvasgradebook `userLookup` mode).
export function getCanvasGradesUrl(canvasCourseId, canvasUserId) {
  if (!canvasCourseId || !canvasUserId) {
    return null;
  }
  return `https://byu.instructure.com/courses/${canvasCourseId}/grades/${canvasUserId}`;
}

export function getCanvasTopicUrl(canvasCourseId, topic) {
  if (!canvasCourseId || !topic?.externalRefs) {
    return null;
  }

  if (topic.externalRefs.canvasPageId) {
    return `https://byu.instructure.com/courses/${canvasCourseId}/pages/${topic.externalRefs.canvasPageId}`;
  }
  if (topic.externalRefs.canvasQuizId) {
    return `https://byu.instructure.com/courses/${canvasCourseId}/quizzes/${topic.externalRefs.canvasQuizId}`;
  }
  if (topic.externalRefs.canvasAssignmentId) {
    return `https://byu.instructure.com/courses/${canvasCourseId}/assignments/${topic.externalRefs.canvasAssignmentId}`;
  }

  return null;
}

export function createCanvasSync({ service, renderTopicHtml }) {
  function buildMasteryLsLinkHtml(course, topic) {
    return `<div style="font-family: helvetica, arial, sans-serif; font-size: 1.5em; padding: 1em; border: 3px solid #e58e00; border-radius: 4px; background-color: #fffaf0; color: #262626;">
        View this content in <a style="color: #262626;" href="https://masteryls.com/course/${course.id}/topic/${topic.id}">MasteryLS</a>.
      </div>`;
  }

  function shouldLinkTopic(topic, selectedTopicIdSet) {
    if (!selectedTopicIdSet) {
      return true;
    }
    return !!topic?.id && selectedTopicIdSet.has(topic.id);
  }

  function clearCanvasTopicRefs(topic) {
    if (!topic?.externalRefs) {
      return;
    }
    const { canvasPageId, canvasQuizId, canvasAssignmentId, ...remainingTopicRefs } = topic.externalRefs;
    topic.externalRefs = Object.keys(remainingTopicRefs).length > 0 ? remainingTopicRefs : undefined;
  }

  async function listAllCanvasItems(endpointBase, catalogId) {
    let pagePos = 1;
    const desiredCount = 20;
    let count = desiredCount;
    const items = [];

    while (count == desiredCount) {
      const pageItems = await service.makeCanvasApiRequest(`${endpointBase}?page=${pagePos}&per_page=${desiredCount}`, 'GET', undefined, catalogId);
      items.push(...pageItems);
      count = pageItems.length;
      pagePos++;
    }

    return items;
  }

  async function createCanvasModule(module, canvasCourseId, catalogId) {
    const body = {
      module: {
        name: module.title,
        published: true,
      },
    };

    return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/modules`, 'POST', body, catalogId);
  }

  async function publishCanvasModule(module, canvasCourseId, catalogId) {
    const body = {
      module: {
        published: true,
      },
    };

    return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/modules/${module.externalRefs.canvasModuleId}`, 'PUT', body, catalogId);
  }

  async function addPageToModule(canvasModule, canvasPage, canvasCourseId, catalogId) {
    const body = {
      module_item: {
        type: 'Page',
        page_url: canvasPage.url,
        title: canvasPage.title,
        published: true,
      },
    };

    return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/modules/${canvasModule.id}/items`, 'POST', body, catalogId);
  }

  async function addQuizToModule(canvasModule, canvasQuiz, canvasCourseId, catalogId) {
    const body = {
      module_item: {
        type: 'Quiz',
        content_id: canvasQuiz.id,
        title: canvasQuiz.title,
        published: true,
      },
    };

    return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/modules/${canvasModule.id}/items`, 'POST', body, catalogId);
  }

  async function addAssignmentToModule(canvasModule, canvasAssignment, canvasCourseId, catalogId) {
    const body = {
      module_item: {
        type: 'Assignment',
        content_id: canvasAssignment.id,
        title: canvasAssignment.name,
        published: true,
      },
    };

    return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/modules/${canvasModule.id}/items`, 'POST', body, catalogId);
  }

  async function createCanvasPage(topic, canvasCourseId, catalogId, canvasModule = null) {
    const body = {
      wiki_page: {
        title: topic.title,
        body: `<h1>${topic.title}</h1>`,
        published: true,
        front_page: false,
      },
    };

    const canvasPage = await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/pages`, 'POST', body, catalogId);

    if (canvasModule) {
      await addPageToModule(canvasModule, canvasPage, canvasCourseId, catalogId);
    }
    return canvasPage;
  }

  async function createCanvasQuiz(topic, canvasCourseId, catalogId, canvasModule = null, dueAt = null) {
    const body = {
      quiz: {
        title: topic.title,
        description: `<h1>${topic.title}</h1>`,
        points_possible: pointsForTopic(topic),
        ...(dueAt ? { due_at: dueAt } : {}),
        published: true,
      },
    };

    const canvasQuiz = await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/quizzes`, 'POST', body, catalogId);

    if (canvasModule) {
      await addQuizToModule(canvasModule, canvasQuiz, canvasCourseId, catalogId);
    }
    return canvasQuiz;
  }

  async function createCanvasAssignment(topic, canvasCourseId, catalogId, canvasModule = null, dueAt = null) {
    const body = {
      assignment: {
        name: topic.title,
        description: `<h1>${topic.title}</h1>`,
        points_possible: pointsForTopic(topic),
        grading_type: 'points',
        submission_types: submissionTypesForTopic(topic),
        ...(dueAt ? { due_at: dueAt } : {}),
        published: true,
      },
    };

    const canvasAssignment = await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/assignments`, 'POST', body, catalogId);

    if (canvasModule) {
      await addAssignmentToModule(canvasModule, canvasAssignment, canvasCourseId, catalogId);
    }
    return canvasAssignment;
  }

  // Course-level "Reading interactions" assignment that mirrors the learner's overall mastery.
  // Worth 80 points with mastery posted as raw points, so mastery over 80 is extra credit. It
  // collects no student submission - MasteryLS posts the grade directly (see masteryCanvasSync).
  async function createMasteryAssignment({ canvasCourseId, catalogId }) {
    const body = {
      assignment: {
        name: MASTERY_ASSIGNMENT_NAME,
        description: '<p>Automatically updated from your MasteryLS reading-interaction progress. Reaching 80% mastery earns full marks; going beyond earns extra credit.</p>',
        points_possible: 80,
        grading_type: 'points',
        submission_types: ['none'],
        published: true,
      },
    };

    const canvasAssignment = await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/assignments`, 'POST', body, catalogId);
    return canvasAssignment;
  }

  // Course-level "Attendance" assignment. Learners earn pointsPerSession for every class they check
  // in to, up to pointsPossible. It collects no student submission - MasteryLS posts the grade
  // directly (see attendanceCanvasSync).
  async function createAttendanceAssignment({ canvasCourseId, catalogId, pointsPerSession, pointsPossible }) {
    const body = {
      assignment: {
        name: ATTENDANCE_ASSIGNMENT_NAME,
        description: `<p>Automatically updated when you check in to class with MasteryLS. Each class attended earns ${pointsPerSession} points, up to ${pointsPossible} points.</p>`,
        points_possible: pointsPossible,
        grading_type: 'points',
        submission_types: ['none'],
        published: true,
      },
    };

    const canvasAssignment = await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/assignments`, 'POST', body, catalogId);
    return canvasAssignment;
  }

  async function updateCanvasTopic({ course, topic, canvasCourseId, dueDatesByTopicId = {}, useStaticHtml = false }) {
    const masteryLsHeaderHtml = buildMasteryLsLinkHtml(course, topic);
    const skipContent = useStaticHtml || MASTERYLS_ONLY_TOPIC_TYPES.includes(topic.type);
    const html = skipContent ? masteryLsHeaderHtml : `${masteryLsHeaderHtml}${await renderTopicHtml(course, topic)}`;
    const dueAt = dueDatesByTopicId?.[topic.id] || null;
    const catalogId = course?.id;

    if (topic.type === 'exam' && topic.externalRefs?.canvasQuizId) {
      const quizBody = {
        quiz: {
          title: topic.title,
          description: html,
          points_possible: pointsForTopic(topic),
          ...(dueAt ? { due_at: dueAt } : {}),
          published: true,
        },
      };

      return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/quizzes/${topic.externalRefs.canvasQuizId}`, 'PUT', quizBody, catalogId);
    }

    if (ASSIGNMENT_TOPIC_TYPES.includes(topic.type) && topic.externalRefs?.canvasAssignmentId) {
      const assignmentBody = {
        assignment: {
          name: topic.title,
          description: html,
          points_possible: pointsForTopic(topic),
          grading_type: 'points',
          submission_types: submissionTypesForTopic(topic),
          ...(dueAt ? { due_at: dueAt } : {}),
          published: true,
        },
      };

      return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/assignments/${topic.externalRefs.canvasAssignmentId}`, 'PUT', assignmentBody, catalogId);
    }

    const body = {
      wiki_page: {
        title: topic.title,
        body: html,
        published: true,
      },
    };

    return service.makeCanvasApiRequest(`/courses/${canvasCourseId}/pages/${topic.externalRefs.canvasPageId}`, 'PUT', body, catalogId);
  }

  async function cleanCanvasCourse({ canvasCourseId, catalogId, setUpdateMessage }) {
    const pages = await listAllCanvasItems(`/courses/${canvasCourseId}/pages`, catalogId);
    for (const page of pages) {
      // Canvas refuses to delete the course front page (the "Home" page): unset the flag first. When
      // the course home is "Pages Front Page" Canvas refuses that too, so keep the page and go on.
      if (page.front_page) {
        setUpdateMessage(`Unsetting Canvas front page '${page.title}'`);
        try {
          await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/pages/${page.page_id}`, 'PUT', { wiki_page: { front_page: false } }, catalogId);
        } catch {
          setUpdateMessage(`Keeping Canvas front page '${page.title}' (it is the course home page)`);
          continue;
        }
      }
      setUpdateMessage(`Deleting Canvas page '${page.title}'`);
      await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/pages/${page.page_id}`, 'DELETE', undefined, catalogId);
    }

    const quizzes = await listAllCanvasItems(`/courses/${canvasCourseId}/quizzes`, catalogId);
    for (const quiz of quizzes) {
      setUpdateMessage(`Deleting Canvas quiz '${quiz.title || quiz.name || quiz.id}'`);
      await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/quizzes/${quiz.id}`, 'DELETE', undefined, catalogId);
    }

    const assignments = await listAllCanvasItems(`/courses/${canvasCourseId}/assignments`, catalogId);
    for (const assignment of assignments) {
      setUpdateMessage(`Deleting Canvas assignment '${assignment.name || assignment.id}'`);
      await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/assignments/${assignment.id}`, 'DELETE', undefined, catalogId);
    }

    const modules = await listAllCanvasItems(`/courses/${canvasCourseId}/modules`, catalogId);
    for (const module of modules) {
      setUpdateMessage(`Deleting Canvas module '${module.name}'`);
      await service.makeCanvasApiRequest(`/courses/${canvasCourseId}/modules/${module.id}`, 'DELETE', undefined, catalogId);
    }
  }

  async function repairCanvasReferences({ updatedCourse, canvasCourseId, setUpdateMessage }) {
    updatedCourse.externalRefs = { ...updatedCourse.externalRefs, canvasCourseId };
    const catalogId = updatedCourse?.id;

    const pages = await listAllCanvasItems(`/courses/${canvasCourseId}/pages`, catalogId);
    for (const page of pages) {
      setUpdateMessage(`Updating Canvas page reference for '${page.title}'`);
      const topic = updatedCourse.allTopics.find((item) => item.title === page.title);
      if (topic) {
        topic.externalRefs = { ...topic.externalRefs, canvasPageId: page.page_id };
      }
    }

    const quizzes = await listAllCanvasItems(`/courses/${canvasCourseId}/quizzes`, catalogId);
    for (const quiz of quizzes) {
      setUpdateMessage(`Updating Canvas quiz reference for '${quiz.title}'`);
      const topic = updatedCourse.allTopics.find((item) => item.title === quiz.title);
      if (topic) {
        topic.externalRefs = { ...topic.externalRefs, canvasQuizId: quiz.id };
      }
    }

    const assignments = await listAllCanvasItems(`/courses/${canvasCourseId}/assignments`, catalogId);
    for (const assignment of assignments) {
      setUpdateMessage(`Updating Canvas assignment reference for '${assignment.name}'`);
      const topic = updatedCourse.allTopics.find((item) => item.title === assignment.name);
      if (topic) {
        topic.externalRefs = { ...topic.externalRefs, canvasAssignmentId: assignment.id };
      }
    }

    setUpdateMessage('Updating course assignment references');
    reconcileCourseAssignmentRefs(updatedCourse, assignments);
  }

  // Course-level assignments (Reading interactions, Attendance) are tracked on course.externalRefs.
  // Drop them when the Canvas content was wiped so the link form offers to create them again.
  function clearCourseAssignmentRefs(updatedCourse) {
    if (!updatedCourse.externalRefs) return;
    const { canvasMasteryAssignmentId, attendance, ...remainingRefs } = updatedCourse.externalRefs;
    updatedCourse.externalRefs = remainingRefs;
  }

  // Point the course-level assignment refs at what Canvas actually has: keep a stored id that still
  // exists, else adopt an assignment with the expected name, else drop the ref.
  function reconcileCourseAssignmentRefs(updatedCourse, assignments) {
    const refs = { ...(updatedCourse.externalRefs || {}) };
    const findAssignment = (storedId, name) => assignments.find((a) => storedId && String(a.id) === String(storedId)) || assignments.find((a) => a.name === name) || null;

    const mastery = findAssignment(refs.canvasMasteryAssignmentId, MASTERY_ASSIGNMENT_NAME);
    if (mastery) refs.canvasMasteryAssignmentId = mastery.id;
    else delete refs.canvasMasteryAssignmentId;

    const attendance = findAssignment(refs.attendance?.canvasAssignmentId, ATTENDANCE_ASSIGNMENT_NAME);
    if (attendance) {
      refs.attendance = {
        ...refs.attendance,
        canvasAssignmentId: attendance.id,
        pointsPossible: refs.attendance?.pointsPossible ?? attendance.points_possible,
      };
    } else {
      delete refs.attendance;
    }

    updatedCourse.externalRefs = refs;
  }

  function removeCanvasReferences(updatedCourse) {
    if (updatedCourse.externalRefs) {
      const { canvasCourseId, canvasScheduleFileId, canvasMasteryAssignmentId, attendance, ...remainingCourseRefs } = updatedCourse.externalRefs;
      updatedCourse.externalRefs = Object.keys(remainingCourseRefs).length > 0 ? remainingCourseRefs : undefined;
    }

    for (const module of updatedCourse.modules) {
      if (module.externalRefs) {
        const { canvasModuleId, ...remainingModuleRefs } = module.externalRefs;
        module.externalRefs = Object.keys(remainingModuleRefs).length > 0 ? remainingModuleRefs : undefined;
      }

      for (const topic of module.topics) {
        if (topic.externalRefs) {
          const { canvasPageId, canvasQuizId, canvasAssignmentId, ...remainingTopicRefs } = topic.externalRefs;
          topic.externalRefs = Object.keys(remainingTopicRefs).length > 0 ? remainingTopicRefs : undefined;
        }
      }
    }
  }

  async function linkCourseResources({ updatedCourse, canvasCourseId, setUpdateMessage, dueDatesByTopicId = {}, selectedTopicIds = [], onTopicUpdateError }) {
    const selectedTopicIdSet = new Set(Array.isArray(selectedTopicIds) ? selectedTopicIds : []);
    const catalogId = updatedCourse?.id;

    // create the modules and resources first
    for (const module of updatedCourse.modules) {
      const topicsToLink = module.topics.filter((topic) => shouldLinkTopic(topic, selectedTopicIdSet));
      const skippedTopics = module.topics.filter((topic) => !shouldLinkTopic(topic, selectedTopicIdSet));
      skippedTopics.forEach(clearCanvasTopicRefs);

      if (topicsToLink.length === 0) {
        if (module.externalRefs?.canvasModuleId) {
          const { canvasModuleId, ...remainingModuleRefs } = module.externalRefs;
          module.externalRefs = Object.keys(remainingModuleRefs).length > 0 ? remainingModuleRefs : undefined;
        }
        continue;
      }

      setUpdateMessage(`Creating module '${module.title}' in Canvas`);
      const canvasModule = await createCanvasModule(module, canvasCourseId, catalogId);
      module.externalRefs = { ...module.externalRefs, canvasModuleId: canvasModule.id };
      for (const topic of topicsToLink) {
        const target = topicCanvasTarget(topic);

        if (target === 'quiz') {
          setUpdateMessage(`Creating quiz '${topic.title}' in Canvas`);
          const canvasQuiz = await createCanvasQuiz(topic, canvasCourseId, catalogId, canvasModule, dueDatesByTopicId?.[topic.id] || null);
          topic.externalRefs = { ...topic.externalRefs, canvasQuizId: canvasQuiz.id };
        } else if (target === 'assignment') {
          setUpdateMessage(`Creating assignment '${topic.title}' in Canvas`);
          const canvasAssignment = await createCanvasAssignment(topic, canvasCourseId, catalogId, canvasModule, dueDatesByTopicId?.[topic.id] || null);
          topic.externalRefs = { ...topic.externalRefs, canvasAssignmentId: canvasAssignment.id };
        } else {
          setUpdateMessage(`Creating topic '${topic.title}' in Canvas`);
          const canvasPage = await createCanvasPage(topic, canvasCourseId, catalogId, canvasModule);
          topic.externalRefs = { ...topic.externalRefs, canvasPageId: canvasPage.page_id };
        }
      }
    }

    // now update each resource with content
    for (const module of updatedCourse.modules) {
      const topicsToLink = module.topics.filter((topic) => shouldLinkTopic(topic, selectedTopicIdSet));
      if (topicsToLink.length === 0 || !module.externalRefs?.canvasModuleId) {
        continue;
      }

      await publishCanvasModule(module, canvasCourseId, catalogId);
      for (const topic of topicsToLink) {
        try {
          setUpdateMessage(`Linking topic '${topic.title}' to Canvas`);
          await updateCanvasTopic({
            course: updatedCourse,
            topic,
            canvasCourseId,
            dueDatesByTopicId,
            useStaticHtml: false,
          });
        } catch (error) {
          if (onTopicUpdateError) {
            onTopicUpdateError(topic, error);
          }
        }
      }
    }
  }

  return {
    cleanCanvasCourse,
    repairCanvasReferences,
    removeCanvasReferences,
    clearCourseAssignmentRefs,
    linkCourseResources,
    updateCanvasTopic,
    createMasteryAssignment,
    createAttendanceAssignment,
  };
}
