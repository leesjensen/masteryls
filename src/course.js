import { generateId } from './utils/utils.js';
import { resolveSnapshotRawUrl } from './utils/githubRawSnapshot.js';
import { courseContentMirror, resolveContentReadUrl } from './utils/contentMirror.js';
import { fetchWithRetry, isTransientHttpStatus, isGitHubContentUnavailableError, GitHubContentUnavailableError } from './utils/githubRawFetch.js';

export default class Course {
  static async load(catalogEntry, options = {}) {
    try {
      const courseDefinition = await loadFromDefinition(catalogEntry, options);
      return new Course(courseDefinition);
    } catch (error) {
      // GitHub being briefly unavailable is not "no such course": let the classroom offer a retry.
      if (isGitHubContentUnavailableError(error)) throw error;
      return null;
    }
  }

  constructor(courseDefinition = { modules: [] }) {
    Object.assign(this, courseDefinition);

    this.markdownCache = new Map();
    this.allTopics = this.modules.flatMap((m) => m.topics);
  }

  static copy(course) {
    const newModules = course.modules.map((module) => ({
      ...module,
      topics: module.topics.map((topic) => ({ ...topic })),
    }));
    const newCourse = new Course({
      ...course,
      modules: newModules,
      schedule: course.schedule
        ? {
            ...course.schedule,
            files: Array.isArray(course.schedule.files) ? course.schedule.files.map((file) => ({ ...file })) : [],
          }
        : undefined,
    });

    newCourse.markdownCache = new Map(course.markdownCache);
    newCourse.allTopics = newCourse.modules.flatMap((m) => m.topics);

    return newCourse;
  }

  copyWithNewSettings(catalogEntry) {
    const newCourse = Course.copy(this);
    Object.assign(newCourse, catalogEntry);
    return newCourse;
  }

  moduleIndexOf(path) {
    return this.modules.findIndex((module) => module.topics.some((topic) => topic.path === path));
  }

  defaultTopic() {
    if (this.allTopics.length === 0 || !this.allTopics[0].id) return null;
    return this.allTopics[0];
  }

  adjacentTopic(path, direction = 'prev') {
    let topicIndex = this.allTopics.findIndex((t) => t.path === path);
    topicIndex += direction === 'prev' ? -1 : 1;

    while (topicIndex >= 0 && topicIndex < this.allTopics.length) {
      const topic = this.allTopics[topicIndex];
      if (topic && (!topic.state || topic.state === 'published')) {
        return topic;
      }
      topicIndex += direction === 'prev' ? -1 : 1;
    }
    return null;
  }

  topicFromId(id) {
    const topic = this.allTopics.find((t) => t.id === id);
    if (topic) {
      return topic;
    }
    return null;
  }

  topicFromTitle(title, defaultToFirst = true) {
    const topic = this.allTopics.find((t) => t.title === title);
    if (topic) {
      return topic;
    } else if (!topic && defaultToFirst) {
      return this.allTopics[0];
    }
    return null;
  }

  topicFromPath(path, defaultToFirst = true) {
    const topic = this.allTopics.find((t) => t.path.endsWith(path));
    if (topic) {
      return topic;
    } else if (!topic && defaultToFirst) {
      return this.allTopics[0];
    }
    return null;
  }

  moduleFromTopic(topic) {
    return this.modules.find((module) => module.topics.find((t) => t.path === topic.path));
  }

  map(op) {
    return this.modules.map(op);
  }
}

async function loadFromDefinition(catalogEntry, options = {}) {
  const gitHubLinks = {
    url: `https://github.com/${catalogEntry.gitHub.account}/${catalogEntry.gitHub.repository}/blob/main`,
    apiUrl: `https://api.github.com/repos/${catalogEntry.gitHub.account}/${catalogEntry.gitHub.repository}/contents`,
    rawUrl: `https://raw.githubusercontent.com/${catalogEntry.gitHub.account}/${catalogEntry.gitHub.repository}/main`,
  };

  const courseDefinitionUrl = await resolveContentReadUrl(`${gitHubLinks.rawUrl}/course.json`, courseContentMirror(catalogEntry), (url) => resolveSnapshotRawUrl(url, undefined, options?.snapshotRefResolver));

  let response;
  try {
    response = await fetchWithRetry(courseDefinitionUrl);
  } catch (error) {
    throw new GitHubContentUnavailableError(courseDefinitionUrl, null, error);
  }
  if (!response.ok) {
    if (isTransientHttpStatus(response.status)) throw new GitHubContentUnavailableError(courseDefinitionUrl, response.status);
    throw new Error(`Unable to load course data file from ${courseDefinitionUrl}`);
  }

  // Prefer the information in the catalog entry
  const courseDefinition = await response.json();
  courseDefinition.name = catalogEntry.name || '';
  courseDefinition.title = catalogEntry.title || '';
  courseDefinition.description = catalogEntry.description || '';
  courseDefinition.id = catalogEntry.id;
  courseDefinition.links = catalogEntry.links || {};
  courseDefinition.links.gitHub = gitHubLinks;
  courseDefinition.gitHub = catalogEntry.gitHub;
  courseDefinition.settings = catalogEntry.settings || { state: 'published' };

  // Make the topic paths absolute while executing (these are not stored in the course definition)
  for (const module of courseDefinition.modules) {
    for (const topic of module.topics) {
      if (!topic.path.startsWith('http')) {
        topic.path = `${gitHubLinks.rawUrl}/${topic.path}`;
      }
      if (!topic.state) {
        topic.state = 'published';
      }
      if (topic.type === 'exam' && topic.points === undefined) {
        topic.points = 200;
      }
      if (topic.type === 'project' && topic.points === undefined) {
        topic.points = 100;
      }
    }
  }

  if (courseDefinition.schedule && typeof courseDefinition.schedule === 'object') {
    if (!courseDefinition.schedule.id) {
      courseDefinition.schedule.id = generateId();
    }
    const scheduleFiles = Array.isArray(courseDefinition.schedule.files) ? courseDefinition.schedule.files : [];

    courseDefinition.schedule.files = scheduleFiles
      .filter((file) => file && file.path)
      .map((file) => ({
        ...file,
        id: file.id || generateId(),
        path: file.path && !file.path.startsWith('http') ? `${gitHubLinks.rawUrl}/${file.path}` : file.path,
        state: file.state || 'published',
      }));

    if (courseDefinition.schedule.files.length > 0 && !courseDefinition.schedule.files.some((file) => file.default)) {
      courseDefinition.schedule.files[0].default = true;
    }
  }

  return courseDefinition;
}
