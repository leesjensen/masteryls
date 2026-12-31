import React, { useState, useRef, useEffect } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import ConfirmDialog from './hooks/confirmDialog.jsx';
import UserSelectionDialog from './components/UserSelectionDialog.jsx';
import Button from './components/ui/Button.jsx';
import Input from './components/ui/Input.jsx';
import Textarea from './components/ui/Textarea.jsx';
import { useAlert } from './contexts/AlertContext.jsx';
import { useNavigate } from 'react-router-dom';
import { AUDIENCE_LEVEL_SUGGESTIONS, DEFAULT_AUDIENCE_LEVEL, resolveAudienceLevel } from './utils/aiContext.js';
import { courseContentMirror, normalizeMirrorBaseUrl } from './utils/contentMirror.js';

export default function Settings({ courseOps, user, course }) {
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const deleteDialogRef = useRef(null);
  const navigate = useNavigate();
  const { showAlert, showConfirm } = useAlert();
  const [enrollmentCount, setEnrollmentCount] = useState(0);
  const [selectedEditors, setSelectedEditors] = useState([]);
  const [editorUsers, setEditorUsers] = useState([]);
  const [editorsDialogOpen, setEditorsDialogOpen] = useState(false);
  const [selectedMentors, setSelectedMentors] = useState([]);
  const [mentorUsers, setMentorUsers] = useState([]);
  const [mentorsDialogOpen, setMentorsDialogOpen] = useState(false);
  const [selectedLearners, setSelectedLearners] = useState([]);
  const [learnersDialogOpen, setLearnersDialogOpen] = useState(false);
  const [progressRepairing, setProgressRepairing] = useState(false);
  // null when idle; { done, total, current } while topic descriptions are being summarized.
  const [descriptionProgress, setDescriptionProgress] = useState(null);
  const ogSelectedEditorsRef = useRef([]);
  const ogSelectedMentorsRef = useRef([]);
  const ogSelectedLearnersRef = useRef([]);
  const userCache = useRef(new Map());
  const [formData, setFormData] = useState({
    name: course.name || '',
    title: course.title || '',
    description: course.description || '',
    githubAccount: course.gitHub.account,
    githubRepository: course.gitHub.repository,
    gitHubToken: user?.getSetting('gitHubToken', course.id) || '',
    state: course.settings.state,
    deleteProtected: course.settings.deleteProtected || false,
    public: course.settings.public || false,
    audienceLevel: resolveAudienceLevel(course),
    contentMirror: course.settings?.contentMirror || '',
  });

  const moduleCount = course.modules.length || 0;
  const topicCount = course.allTopics.length || 0;

  const fetchEditors = async () => {
    try {
      const fetchedEditors = await courseOps.service.getEditorsForCourse(course.id);
      setEditorUsers(fetchedEditors);
      fetchedEditors.forEach((editor) => userCache.current.set(editor.id, editor));
      const editorIds = fetchedEditors.map((editor) => editor.id);
      ogSelectedEditorsRef.current = editorIds;
      setSelectedEditors(editorIds);
      return fetchedEditors;
    } catch (error) {
      showAlert({
        type: 'error',
        message: (
          <div className="text-xs">
            <div>{error.message || 'Failed to load editors'}</div>
          </div>
        ),
      });
      return [];
    }
  };

  const fetchLearners = async () => {
    try {
      const fetchedLearners = await courseOps.service.getEnrolledUsersForCourse(course.id);
      fetchedLearners.forEach((learner) => userCache.current.set(learner.id, learner));
      const learnerIds = fetchedLearners.map((learner) => learner.id);
      ogSelectedLearnersRef.current = learnerIds;
      setSelectedLearners(learnerIds);
      setEnrollmentCount(learnerIds.length);
      return fetchedLearners;
    } catch (error) {
      showAlert({
        type: 'error',
        message: (
          <div className="text-xs">
            <div>{error.message || 'Failed to load enrolled learners'}</div>
          </div>
        ),
      });
      return [];
    }
  };

  const fetchMentors = async () => {
    try {
      const fetchedMentors = await courseOps.service.getMentorsForCourse(course.id);
      setMentorUsers(fetchedMentors);
      fetchedMentors.forEach((mentor) => userCache.current.set(mentor.id, mentor));
      const mentorIds = fetchedMentors.map((mentor) => mentor.id);
      ogSelectedMentorsRef.current = mentorIds;
      setSelectedMentors(mentorIds);
      return fetchedMentors;
    } catch (error) {
      showAlert({
        type: 'error',
        message: (
          <div className="text-xs">
            <div>{error.message || 'Failed to load mentors'}</div>
          </div>
        ),
      });
      return [];
    }
  };

  useEffect(() => {
    fetchLearners();
  }, [course.id, courseOps.service, showAlert]);

  useEffect(() => {
    if (user?.isEditor(course.id)) {
      fetchEditors();
      return;
    }
    ogSelectedEditorsRef.current = [];
    setSelectedEditors([]);
    setEditorUsers([]);
  }, [course.id, courseOps.service, showAlert, user]);

  useEffect(() => {
    if (user?.canManageCourse(course.id)) {
      fetchMentors();
      return;
    }
    ogSelectedMentorsRef.current = [];
    setSelectedMentors([]);
    setMentorUsers([]);
  }, [course.id, courseOps.service, showAlert, user]);

  useEffect(() => {
    const [editorsChanged, ,] = compareEditors(selectedEditors);
    const [mentorsChanged, ,] = compareMentors(selectedMentors);
    const [learnersChanged, ,] = compareLearners(selectedLearners);
    const courseChanged = compareCourse(formData);
    const tokenChanged = compareGitHubToken(formData.gitHubToken);
    setSettingsDirty(tokenChanged || courseChanged || editorsChanged || mentorsChanged || learnersChanged);
  }, [selectedEditors, selectedMentors, selectedLearners, formData]);

  const handleInputChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
  };

  const compareEditors = (newSelected) => {
    const currentEditors = new Set(ogSelectedEditorsRef.current);
    const newEditors = new Set(newSelected);

    const toAdd = newSelected.filter((id) => !currentEditors.has(id));
    const toRemove = ogSelectedEditorsRef.current.filter((id) => !newEditors.has(id));

    return [toAdd.length !== 0 || toRemove.length !== 0, toAdd, toRemove];
  };

  const compareCourse = (data) => {
    return data.name !== course.name || data.title !== course.title || data.description !== course.description || data.githubAccount !== course.gitHub.account || data.githubRepository !== course.gitHub.repository || data.state !== course.settings.state || data.deleteProtected !== (course.settings?.deleteProtected || false) || data.public !== (course.settings?.public || false) || (data.audienceLevel.trim() || DEFAULT_AUDIENCE_LEVEL) !== resolveAudienceLevel(course) || normalizeMirrorBaseUrl(data.contentMirror) !== courseContentMirror(course);
  };

  const compareMentors = (newSelected) => {
    const currentMentors = new Set(ogSelectedMentorsRef.current);
    const newMentors = new Set(newSelected);

    const toAdd = newSelected.filter((id) => !currentMentors.has(id));
    const toRemove = ogSelectedMentorsRef.current.filter((id) => !newMentors.has(id));

    return [toAdd.length !== 0 || toRemove.length !== 0, toAdd, toRemove];
  };

  const compareLearners = (newSelected) => {
    const currentLearners = new Set(ogSelectedLearnersRef.current);
    const newLearners = new Set(newSelected);

    const toAdd = newSelected.filter((id) => !currentLearners.has(id));
    const toRemove = ogSelectedLearnersRef.current.filter((id) => !newLearners.has(id));

    return [toAdd.length !== 0 || toRemove.length !== 0, toAdd, toRemove];
  };

  const compareGitHubToken = (token) => {
    return token !== (user?.getSetting('gitHubToken', course.id) || '');
  };

  const handleSave = async () => {
    const [editorsChanged, toAdd, toRemove] = compareEditors(selectedEditors);
    const [mentorsChanged, mentorsToAdd, mentorsToRemove] = compareMentors(selectedMentors);
    const [learnersChanged, learnersToAdd, learnersToRemove] = compareLearners(selectedLearners);
    if (editorsChanged && selectedEditors.length === 0) {
      showAlert({
        type: 'error',
        message: (
          <div className="text-xs">
            <div>At least one editor must be selected</div>
          </div>
        ),
      });
      return;
    }

    if (compareGitHubToken(formData.gitHubToken)) {
      await courseOps.service.updateUserRoleSettings(user, 'editor', course.id, { gitHubToken: formData.gitHubToken });
    }

    if (compareCourse(formData)) {
      const catalogEntry = {
        id: course.id,
        name: formData.name,
        title: formData.title,
        description: formData.description,
        gitHub: {
          account: formData.githubAccount,
          repository: formData.githubRepository,
        },
        links: course.links,
        settings: {
          ...course.settings,
          state: formData.state,
          deleteProtected: formData.deleteProtected,
          public: formData.public,
          audienceLevel: formData.audienceLevel.trim() || DEFAULT_AUDIENCE_LEVEL,
          contentMirror: normalizeMirrorBaseUrl(formData.contentMirror),
        },
      };
      courseOps.service.saveCatalogEntry(catalogEntry);
      const newCourse = course.copyWithNewSettings(catalogEntry);
      courseOps.setCurrentCourse(newCourse);
    }

    if (editorsChanged) {
      const editorUser = editorUsers.find((u) => u.roles?.find((r) => r.right === 'editor' && r.object === course.id));
      if (!editorUser) {
        showAlert({
          type: 'error',
          message: (
            <div className="text-xs">
              <div>Unable to determine editor settings. Please refresh and try again.</div>
            </div>
          ),
        });
        return;
      }
      const gitHubToken = editorUser.getRole('editor', course.id).settings.gitHubToken;
      for (const userId of toAdd) {
        const user = userCache.current.get(userId);
        if (!user) {
          showAlert({
            type: 'error',
            message: (
              <div className="text-xs">
                <div>Unable to add an editor because user data is missing.</div>
              </div>
            ),
          });
          continue;
        }
        await courseOps.service.addUserRole(user, 'editor', course.id, { gitHubToken });
      }
      for (const userId of toRemove) {
        const user = userCache.current.get(userId);
        if (!user) {
          showAlert({
            type: 'error',
            message: (
              <div className="text-xs">
                <div>Unable to remove an editor because user data is missing.</div>
              </div>
            ),
          });
          continue;
        }
        await courseOps.service.removeUserRole(user, 'editor', course.id);
      }
      await fetchEditors();
    }

    if (mentorsChanged) {
      for (const userId of mentorsToAdd) {
        const mentor = userCache.current.get(userId);
        if (!mentor) {
          showAlert({
            type: 'error',
            message: (
              <div className="text-xs">
                <div>Unable to add a mentor because user data is missing.</div>
              </div>
            ),
          });
          continue;
        }
        await courseOps.service.addUserRole(mentor, 'mentor', course.id, {});
      }
      for (const userId of mentorsToRemove) {
        const mentor = userCache.current.get(userId);
        if (!mentor) {
          showAlert({
            type: 'error',
            message: (
              <div className="text-xs">
                <div>Unable to remove a mentor because user data is missing.</div>
              </div>
            ),
          });
          continue;
        }
        await courseOps.service.removeUserRole(mentor, 'mentor', course.id);
      }
      await fetchMentors();
    }

    if (learnersChanged) {
      const enrollments = await courseOps.service.allEnrollments(course.id);
      const enrollmentByLearner = new Map((enrollments || []).map((enrollment) => [enrollment.learnerId, enrollment]));

      for (const userId of learnersToAdd) {
        if (enrollmentByLearner.has(userId)) {
          continue;
        }
        const learner = userCache.current.get(userId);
        if (!learner) {
          showAlert({
            type: 'error',
            message: (
              <div className="text-xs">
                <div>Unable to enroll a learner because user data is missing.</div>
              </div>
            ),
          });
          continue;
        }
        const enrollment = await courseOps.service.createEnrollment(learner.id, course, {});
        enrollmentByLearner.set(userId, enrollment);
      }

      for (const userId of learnersToRemove) {
        const enrollment = enrollmentByLearner.get(userId);
        if (!enrollment) {
          continue;
        }
        await courseOps.service.deleteEnrollment(enrollment);
        enrollmentByLearner.delete(userId);
      }

      await fetchLearners();
    }

    setSettingsDirty(false);
    showAlert({
      message: (
        <div className="text-xs">
          <div>Settings saved</div>
        </div>
      ),
    });
  };

  const deleteCourse = async () => {
    await courseOps.service.deleteCourse(user, course);
    courseOps.setCurrentCourse(null);
    navigate('/dashboard');
    showAlert({
      message: (
        <div className="text-xs">
          <div>Course deleted</div>
        </div>
      ),
    });
  };

  const reindexCourse = () => {
    showAlert({
      message: (
        <div className="text-xs">
          <div>Reindexing {course.title}…</div>
        </div>
      ),
    });
    courseOps
      .reindexCourse(course.id)
      .then((result) => {
        showAlert({
          message: (
            <div className="text-xs">
              <div>
                Reindexed {course.title}: {result?.topicsIndexed ?? 0} topics indexed, {result?.manifestsFixed ?? 0} interaction manifest{result?.manifestsFixed === 1 ? '' : 's'} repaired.
              </div>
            </div>
          ),
        });
      })
      .catch((error) => {
        showAlert({
          message: (
            <div className="text-xs">
              <div>Reindex failed: {error?.message || 'Unknown error'}</div>
            </div>
          ),
        });
      });
  };

  const repairProgressCache = () => {
    setProgressRepairing(true);
    showAlert({
      message: (
        <div className="text-xs">
          <div>Repairing progress cache for {course.title}…</div>
        </div>
      ),
    });
    courseOps
      .repairCourseProgressCache(course.id)
      .then((result) => {
        showAlert({
          message: (
            <div className="text-xs">
              <div>
                Repaired progress cache for {course.title}: {result?.enrollmentsUpdated ?? 0} of {result?.enrollmentsScanned ?? 0} enrollment{result?.enrollmentsScanned === 1 ? '' : 's'} updated from {result?.progressRowsProcessed ?? 0} progress row{result?.progressRowsProcessed === 1 ? '' : 's'}.
              </div>
            </div>
          ),
        });
      })
      .catch((error) => {
        showAlert({
          type: 'error',
          message: (
            <div className="text-xs">
              <div>Progress cache repair failed: {error?.message || 'Unknown error'}</div>
            </div>
          ),
        });
      })
      .finally(() => {
        setProgressRepairing(false);
      });
  };

  const summarizeTopicDescriptions = async () => {
    const confirmed = await showConfirm({
      title: 'Summarize topic descriptions',
      message: 'AI will read each topic and replace its description with a detailed one-paragraph summary (about 150–250 words) that gives AI tools context about the surrounding topics. This can take a minute for a large course.',
      confirmButtonText: 'Summarize',
    });
    if (!confirmed) return;

    setDescriptionProgress({ done: 0, total: 0, current: '' });
    try {
      const result = await courseOps.regenerateTopicDescriptions(course.id, {
        onProgress: ({ done, total, current }) => setDescriptionProgress({ done, total, current }),
      });
      const parts = [`${result.updated} updated`];
      if (result.unchanged) parts.push(`${result.unchanged} unchanged`);
      if (result.skipped) parts.push(`${result.skipped} skipped`);
      if (result.failed) parts.push(`${result.failed} failed`);
      showAlert({
        type: result.failed ? 'error' : undefined,
        message: (
          <div className="text-xs">
            <div>
              Topic descriptions for {course.title}: {parts.join(', ')}.
            </div>
          </div>
        ),
      });
    } catch (error) {
      showAlert({
        type: 'error',
        message: (
          <div className="text-xs">
            <div>Summarizing topic descriptions failed: {error?.message || 'Unknown error'}</div>
          </div>
        ),
      });
    } finally {
      setDescriptionProgress(null);
    }
  };

  if (!user) {
    return null;
  }

  const editorVisible = user.isEditor(course.id);
  const canManageMentors = user.canManageCourse(course.id);
  const canManageEnrollments = user.canManageCourse(course.id);
  const editorsCount = selectedEditors.length;
  const mentorsCount = selectedMentors.length;
  const learnersCount = selectedLearners.length;
  const isOriginalEditor = (userId) => ogSelectedEditorsRef.current.includes(userId);
  const isOriginalMentor = (userId) => ogSelectedMentorsRef.current.includes(userId);
  const isOriginalLearner = (userId) => ogSelectedLearnersRef.current.includes(userId);

  return (
    <div className="@container h-full overflow-auto p-4">
      <div className="max-w-3xl mx-auto">
        <div className="bg-gray-50 rounded-lg p-4 mb-1">
          <h2 className="text-lg font-semibold text-gray-800 mb-3">Information</h2>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Name</label>
              {editorVisible ? <Input type="text" value={formData.name} onChange={(e) => handleInputChange('name', e.target.value)} placeholder="Enter course name" /> : <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">{formData.name}</div>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Title</label>
              {editorVisible ? <Input type="text" value={formData.title} onChange={(e) => handleInputChange('title', e.target.value)} placeholder="Enter course title" /> : <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">{formData.title}</div>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Description</label>
              {editorVisible ? <Textarea value={formData.description} onChange={(e) => handleInputChange('description', e.target.value)} className="min-h-[120px]" placeholder="Enter course description" /> : <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md min-h-[120px] text-sm">{formData.description || <span className="text-gray-400">No description set</span>}</div>}
            </div>
            <div>
              <label htmlFor="course-audience-level" className="block text-sm font-semibold text-gray-700 mb-1">
                Audience level
              </label>
              {editorVisible ? (
                <>
                  <Input id="course-audience-level" type="text" list="course-audience-level-options" value={formData.audienceLevel} onChange={(e) => handleInputChange('audienceLevel', e.target.value)} placeholder={DEFAULT_AUDIENCE_LEVEL} />
                  <datalist id="course-audience-level-options">
                    {AUDIENCE_LEVEL_SUGGESTIONS.map((level) => (
                      <option key={level} value={level} />
                    ))}
                  </datalist>
                  <p className="mt-1 text-xs text-gray-500">Who the course is written for. AI-generated content, feedback, and grading are pitched to this level.</p>
                </>
              ) : (
                <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">{formData.audienceLevel}</div>
              )}
            </div>

            {/* Hidden when the sidebar is too narrow to render the three cards without clipping. */}
            <div className="grid grid-cols-3 gap-2 text-center @max-[260px]:hidden">
              <div className="bg-white rounded-md px-1 py-1.5 shadow-sm border">
                <div className="text-base font-bold text-gray-800 leading-tight">{moduleCount}</div>
                <div className="text-[11px] text-gray-600 leading-tight">Modules</div>
              </div>
              <div className="bg-white rounded-md px-1 py-1.5 shadow-sm border">
                <div className="text-base font-bold text-gray-800 leading-tight">{topicCount}</div>
                <div className="text-[11px] text-gray-600 leading-tight">Topics</div>
              </div>
              <div className="bg-white rounded-md px-1 py-1.5 shadow-sm border">
                <div className="text-base font-bold text-gray-800 leading-tight">{enrollmentCount}</div>
                <div className="text-[11px] text-gray-600 leading-tight">Enrolled</div>
              </div>
            </div>

            <h2 className="text-lg font-semibold text-gray-800 mb-3">Settings</h2>
            {editorVisible && (
              <>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">State</label>
                  <div className="flex gap-4">
                    <label className="flex items-center cursor-pointer">
                      <input type="radio" value="published" checked={formData.state === 'published'} onChange={(e) => handleInputChange('state', e.target.value)} className="mr-2 cursor-pointer" />
                      <span className="text-sm text-gray-700">Published</span>
                    </label>
                    <label className="flex items-center cursor-pointer">
                      <input type="radio" value="unpublished" checked={formData.state === 'unpublished'} onChange={(e) => handleInputChange('state', e.target.value)} className="mr-2 cursor-pointer" />
                      <span className="text-sm text-gray-700">Unpublished</span>
                    </label>
                  </div>
                </div>
                <div>
                  <label className="flex items-center cursor-pointer">
                    <input type="checkbox" checked={formData.deleteProtected} onChange={(e) => handleInputChange('deleteProtected', e.target.checked)} className="mr-2 cursor-pointer" />
                    <span className="text-sm font-medium text-gray-700">Delete Protected</span>
                  </label>
                </div>
                <div>
                  <label className="flex items-center cursor-pointer">
                    <input type="checkbox" checked={formData.public} onChange={(e) => handleInputChange('public', e.target.checked)} className="mr-2 cursor-pointer" />
                    <span className="text-sm font-medium text-gray-700">Public</span>
                  </label>
                  <p className="mt-1 text-xs text-gray-500">Displays this course in the public browse list.</p>
                </div>
              </>
            )}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">GitHub account</label>
              {editorVisible ? <Input type="text" value={formData.githubAccount} onChange={(e) => handleInputChange('githubAccount', e.target.value)} placeholder="Enter GitHub username" /> : <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">{formData.githubAccount}</div>}
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Repository name</label>
              {editorVisible ? <Input type="text" value={formData.githubRepository} onChange={(e) => handleInputChange('githubRepository', e.target.value)} placeholder="Enter repository name" /> : <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">{formData.githubRepository}</div>}
            </div>

            <div>
              <label htmlFor="course-content-mirror" className="block text-sm font-semibold text-gray-700 mb-1">
                Content mirror
              </label>
              {editorVisible ? (
                <>
                  <Input id="course-content-mirror" type="url" value={formData.contentMirror} onChange={(e) => handleInputChange('contentMirror', e.target.value)} placeholder="https://mirror.example.com" />
                  {formData.contentMirror.trim() && !normalizeMirrorBaseUrl(formData.contentMirror) && <p className="mt-1 text-xs text-red-600">Enter a full http(s) address, such as https://mirror.example.com.</p>}
                </>
              ) : (
                <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">{formData.contentMirror || <span className="text-gray-400">None (reads from GitHub)</span>}</div>
              )}
            </div>

            {user.isEditor(course.id) && (
              <>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">GitHub token</label>
                  <div className="relative">
                    <Input type={showToken ? 'text' : 'password'} value={formData.gitHubToken} onChange={(e) => handleInputChange('gitHubToken', e.target.value)} placeholder="Enter GitHub token" className="pr-10" autoComplete="off" />
                    <button type="button" onClick={() => setShowToken((v) => !v)} className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400 hover:text-gray-600" title={showToken ? 'Hide token' : 'Show token'} aria-label={showToken ? 'Hide token' : 'Show token'}>
                      {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {course.links?.gitHub?.url && (
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Repository URL</label>
                <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">
                  <a href={course.links.gitHub.url} target="_blank" rel="noopener noreferrer" className="text-gray-600 hover:underline block truncate" style={{ maxWidth: '100%' }} title={course.links.gitHub.url}>
                    {course.links.gitHub.url}
                  </a>
                </div>
              </div>
            )}

            {course.externalRefs && (
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">External references</label>
                {Object.entries(course.externalRefs).map(([key, ref]) => {
                  if (key !== 'canvasCourseId') return null;
                  const url = `https://byu.instructure.com/courses/${ref}`;
                  return (
                    <div key={key}>
                      <div className="px-3 py-2 bg-gray-100 border border-gray-200 rounded-md text-sm">
                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-gray-600 hover:underline block truncate" style={{ maxWidth: '100%' }} title={ref.url}>
                          {url}
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        {editorVisible && (
          <>
            <div className="bg-gray-50 rounded-lg p-4 mb-1">
              <div>
                <h2 className="text-lg font-semibold mb-2 text-gray-800">Repair</h2>
                <div className="grid grid-cols-1 gap-1.5 @sm:grid-cols-3">
                  <Button type="button" variant="outline" size="xs" onClick={reindexCourse} title="Rebuild the topic search index and repair the interaction manifests in course.json">
                    Reindex search
                  </Button>
                  <Button type="button" variant="outline" size="xs" onClick={repairProgressCache} disabled={progressRepairing} title="Rebuild enrollment progress summaries from durable progress records">
                    {progressRepairing ? 'Repairing…' : 'Repair progress'}
                  </Button>
                  <Button type="button" variant="outline" size="xs" onClick={summarizeTopicDescriptions} disabled={Boolean(descriptionProgress)} title="Use AI to replace each topic's description with a one-paragraph summary of its content">
                    {descriptionProgress ? 'Summarizing…' : 'Summarize topics'}
                  </Button>
                </div>
                {descriptionProgress && <SummarizeProgress {...descriptionProgress} />}
              </div>
            </div>
            <div className="bg-gray-50 rounded-lg p-4 mb-1">
              <div>
                <h2 className="text-lg font-semibold mb-3 text-gray-800">Editors</h2>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-gray-700">
                      {editorsCount} editor{editorsCount === 1 ? '' : 's'} assigned
                    </div>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setEditorsDialogOpen(true)}>
                    Manage editors
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}

        {canManageMentors && (
          <>
            <div className="bg-gray-50 rounded-lg p-4 mb-1">
              <div>
                <h2 className="text-lg font-semibold mb-3 text-gray-800">Mentors</h2>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-gray-700">
                      {mentorsCount} mentor{mentorsCount === 1 ? '' : 's'} assigned
                    </div>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setMentorsDialogOpen(true)}>
                    Manage mentors
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}

        {canManageEnrollments && (
          <>
            <div className="bg-gray-50 rounded-lg p-4 mb-1">
              <div>
                <h2 className="text-lg font-semibold mb-3 text-gray-800">Learners</h2>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm text-gray-700">
                      {learnersCount} learner{learnersCount === 1 ? '' : 's'} enrolled
                    </div>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setLearnersDialogOpen(true)}>
                    Manage learners
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}

        {(editorVisible || canManageMentors || canManageEnrollments) && (
          <>
            <div>
              <div className="flex flex-col justify-end w-[200px]">
                <Button disabled={!settingsDirty} onClick={handleSave} className="m-2">
                  Save changes
                </Button>
                {user?.isEditor(course.id) && user?.isRoot() && (
                  <Button variant="danger" disabled={course.settings?.deleteProtected} onClick={() => deleteDialogRef.current.showModal()} className="m-2">
                    Delete course
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        dialogRef={deleteDialogRef}
        title="⚠️ Delete course"
        confirmed={deleteCourse}
        message={
          <div>
            <p>This will completely delete:</p>
            <ol className="mt-2 pl-2 list-decimal list-inside">
              <li>
                The course - <b>{course.name}</b>
              </li>
              <li>
                The repository -
                <b>
                  {' ' + course.gitHub.account}/{course.gitHub.repository}
                </b>
              </li>
              <li>All progress records</li>
              <li>All enrollments</li>
            </ol>
            <p className="pt-2">
              Are you sure you want to <b>irretrievably</b> destroy all of this?
            </p>
          </div>
        }
      />
      <UserSelectionDialog title="Manage editors" description="Add or remove editors. Changes are saved when you click Save changes." currentUsersLabel="Current editors" searchUsersLabel="Find users" selectedUserIds={selectedEditors} onSelectionChange={setSelectedEditors} searchUsers={(query) => courseOps.service.searchUsers(query, 25)} isOpen={editorsDialogOpen} onOpen={() => setEditorsDialogOpen(true)} onClose={() => setEditorsDialogOpen(false)} allowEmpty={false} isOriginalUser={isOriginalEditor} userCache={userCache.current} />
      <UserSelectionDialog title="Manage mentors" description="Add or remove mentors. Changes are saved when you click Save changes." currentUsersLabel="Current mentors" searchUsersLabel="Find users" selectedUserIds={selectedMentors} onSelectionChange={setSelectedMentors} searchUsers={(query) => courseOps.service.searchUsers(query, 25)} isOpen={mentorsDialogOpen} onOpen={() => setMentorsDialogOpen(true)} onClose={() => setMentorsDialogOpen(false)} allowEmpty={true} isOriginalUser={isOriginalMentor} userCache={userCache.current} />
      <UserSelectionDialog title="Manage learners" description="Enroll or remove learners for this course. Changes are saved when you click Save changes." currentUsersLabel="Enrolled learners" searchUsersLabel="Find users" selectedUserIds={selectedLearners} onSelectionChange={setSelectedLearners} searchUsers={(query) => courseOps.service.searchUsers(query, 25)} isOpen={learnersDialogOpen} onOpen={() => setLearnersDialogOpen(true)} onClose={() => setLearnersDialogOpen(false)} allowEmpty={true} isOriginalUser={isOriginalLearner} userCache={userCache.current} />
    </div>
  );
}

// Progress for Settings → Repair → Summarize topics: a spinner + count, a bar, and the topic being
// summarized. Before the topic list is known the bar pulses (indeterminate).
function SummarizeProgress({ done, total, current }) {
  const known = total > 0;
  const percent = known ? Math.round((done / total) * 100) : 0;
  return (
    <div role="status" aria-live="polite" className="mt-2">
      <div className="flex items-center gap-1.5 text-xs text-gray-700">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" aria-hidden="true" />
        <span>{known ? `Summarizing ${done} of ${total} topics…` : 'Preparing topics…'}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-label="Topic summaries" aria-valuemin={0} aria-valuemax={known ? total : undefined} aria-valuenow={known ? done : undefined}>
        <div className={`h-full rounded-full bg-blue-600 transition-[width] duration-300 ${known ? '' : 'w-full animate-pulse opacity-40'}`} style={known ? { width: `${Math.max(percent, 3)}%` } : undefined} />
      </div>
      {current && <div className="mt-1 truncate text-[11px] text-gray-500" title={current}>{current}</div>}
    </div>
  );
}
