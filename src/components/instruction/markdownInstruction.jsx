import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import DiscussionPanel from '../discussion/DiscussionPanel.jsx';
import Markdown from '../../components/Markdown';
import { scrollToAnchor, scrollToTextFragment } from '../../utils/utils';
import Splitter from '../../components/Splitter.jsx';
import useMarkdownLocation from '../../hooks/useMarkdownLocation';
import useOnlineStatus from '../../hooks/useOnlineStatus.js';
import useHeadTags from '../../hooks/useHeadTags.jsx';
import { buildTopicHead } from '../../utils/seo.js';

import '../markdown.css';
import { isNotEnrolledReadOnly } from '../../utils/enrollmentAccess.js';
import ContentLoadError from '../contentLoadError.jsx';

// See instruction.jsx for why this needs to be a stable module-level default rather than
// an inline `= {}` - an inline object literal default is a new reference on every call
// when the caller doesn't pass previewFileUrls, which would defeat the content-load
// effect's dependency array below (it includes previewFileUrls) and re-run on every render.
const EMPTY_PREVIEW_FILE_URLS = {};

export default function MarkdownInstruction({ courseOps, learningSession, user, languagePlugins = [], content = null, instructionState = 'learning', previewFileUrls = EMPTY_PREVIEW_FILE_URLS }) {
  const isOnline = useOnlineStatus();
  // Observing a learner, or viewing a course without an enrollment: the discussion panel offers
  // notes read-only and no AI chat.
  const isReadOnly = Boolean(learningSession?.observeMode) || isNotEnrolledReadOnly({ user, learningSession, instructionState });
  const [markdown, setMarkdown] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [noteMessages, setNoteMessages] = useState([]);
  const [aiMessages, setAIMessages] = useState([]);
  const [discussWidth, setDiscussWidth] = useState(375);
  const [discussionOpen, setDiscussionOpen] = useState(false);
  const [discussionContext, setDiscussionContext] = useState({ topicTitle: learningSession.topic?.title || '', topicContent: content, section: null, mode: isReadOnly ? 'notes' : 'ai' });
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false));
  const containerRef = React.useRef(null);
  const location = useLocation();
  const restoreScrollPosition = useMarkdownLocation(learningSession.topic.id, containerRef);
  const canDiscuss = user && isOnline && !learningSession?.course?.offlineCached && instructionState === 'learning' && learningSession?.topic?.type !== 'schedule';
  // Schedule tables read best edge-to-edge: drop the centered reading-column cap
  // so a wide schedule fills the available width and large screens avoid
  // horizontal scrolling. Other topic prose keeps the comfortable 880px measure.
  const isSchedule = learningSession?.topic?.type === 'schedule';

  // Client-side SEO for the topic page: description/canonical/Open Graph/Twitter/JSON-LD + a robots tag
  // that only indexes public, published topics (gated by course.settings.public). Scoped to a real
  // content topic viewed as a learner — not schedule, nor editor-preview/export (where `content` is passed).
  const seoHead = React.useMemo(() => {
    if (instructionState !== 'learning' || isSchedule || content || !learningSession?.topic?.path) return null;
    return buildTopicHead({
      origin: typeof window !== 'undefined' ? window.location.origin : '',
      course: learningSession.course,
      topic: learningSession.topic,
      markdown,
      isPublic: Boolean(learningSession.course?.settings?.public),
    });
  }, [instructionState, isSchedule, content, learningSession.course, learningSession.topic, markdown]);
  useHeadTags(seoHead);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(max-width: 767px)');
    const handler = (event) => setIsMobile(event.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const discussionFullScreen = canDiscuss && discussionOpen && isMobile;

  useEffect(() => {
    if (content) {
      load(content, learningSession.topic.snapshotPath || learningSession.topic.path);
      return;
    }

    // Schedule topics (see scheduleInstruction.jsx) always own and pass their content
    // explicitly - `content` is legitimately empty here while THAT caller's own fetch for
    // the learner's SELECTED schedule file is still in flight, not a signal to self-fetch.
    // learningSession.topic.path for a schedule topic is the DEFAULT file's path, which can
    // differ from the selected one; self-fetching it here would race the caller's correct
    // fetch, and whichever resolves last silently wins - showing the default schedule
    // instead of the one actually selected.
    if (learningSession.topic?.type === 'schedule') {
      return;
    }

    if (learningSession.topic.path) {
      if (!isLoading) {
        setIsLoading(true);
        setLoadFailed(false);
        courseOps
          .getTopic(learningSession.topic)
          .then((md) => {
            load(md, learningSession.topic.snapshotPath || learningSession.topic.path);
          })
          .catch((error) => {
            // GitHub kept failing: say so and offer a retry instead of loading forever.
            setLoadFailed(error || true);
            setIsLoading(false);
          });
      }
    }
    // Depend on the topic id/path rather than the whole learningSession object: the
    // periodic progress heartbeat replaces learningSession with a new reference every
    // ~60s (to record lastActivityAt), which would otherwise re-trigger a content
    // reload and the loading-overlay fade on every heartbeat, looking like a refresh.
  }, [learningSession.topic?.id, learningSession.topic?.path, content, instructionState, previewFileUrls, loadAttempt]);

  useEffect(() => {
    if (!learningSession?.enrollment?.id) return;

    // Load saved notes from DB
    (async () => {
      const notes = (
        await courseOps.getProgress({
          topicId: learningSession.topic.id,
          enrollmentId: learningSession.enrollment.id,
          types: ['note'],
          limit: 100,
        })
      ).data;
      const loadedMessages = notes
        .filter((p) => p.details)
        .map((p) => {
          const details = { ...p.details };
          details.id = p.id;
          details.timestamp = new Date(p.createdAt).getTime();
          return details;
        })
        .sort((a, b) => a.timestamp - b.timestamp);
      setNoteMessages(loadedMessages);
      // topicContent is owned by load() (the loaded markdown); don't reset it to the `content` prop
      // here, which is null in normal viewing and would wipe the Discuss AI's topic context.
      setDiscussionContext((prev) => ({ ...prev, topicTitle: learningSession.topic.title, section: null }));
    })();
  }, [learningSession.topic.id, learningSession.enrollment?.id]);

  // Handle scrolling to a previous position, anchor, or top when switching topics
  useEffect(() => {
    if (markdown) {
      if (learningSession.topic) {
        const anchor = location.hash ? decodeURIComponent(location.hash.substring(1)) : null;
        if (anchor) {
          if (anchor === '@note') {
            setDiscussionContext((prev) => ({ ...prev, section: null, mode: 'notes' }));
            setDiscussionOpen(true);
          } else {
            scrollToAnchor(anchor, containerRef);
          }
        } else if (location.state?.searchHeadline) {
          const scrolled = scrollToTextFragment(location.state.searchHeadline, containerRef, {
            preferredIndex: location.state?.searchHeadlineIndex || 0,
          });
          if (!scrolled && containerRef.current) {
            containerRef.current.scrollTo({ top: 0, left: 0, behavior: 'auto' });
          }
        } else {
          const wasRestored = restoreScrollPosition(learningSession.topic.id);
          if (!wasRestored && containerRef.current) {
            containerRef.current.scrollTo({ top: 0, left: 0, behavior: 'auto' });
          }
        }
      }
    }
  }, [markdown, location.hash, location.key, location.state?.searchHeadline, location.state?.searchHeadlineIndex, location.state?.searchNavigationKey]);

  function load(content, path) {
    const md = processRelativeImagePaths(content, path);
    setMarkdown(md);
    // The Discuss AI reads topicContent from discussionContext. In normal viewing `content` (the prop)
    // is null and the topic markdown lives only in this loaded `md`, so populate topicContent here -
    // otherwise the assistant runs with no topic content at all.
    setDiscussionContext((prev) => ({ ...prev, topicContent: md }));
    setIsLoading(false);
  }

  function processRelativeImagePaths(md, baseUrl) {
    const basePath = baseUrl.substring(0, baseUrl.lastIndexOf('/'));
    const isAbsoluteUrl = (value) => /^[a-z][a-z\d+\-.]*:/i.test(value);
    const getPreviewFileUrl = (resourcePath) => {
      if (instructionState !== 'preview' || !resourcePath || resourcePath.startsWith('/') || isAbsoluteUrl(resourcePath)) {
        return null;
      }

      const cleanPath = resourcePath.split('#')[0].split('?')[0].replace(/^\.\/+/, '');
      const fileName = cleanPath.split('/').pop();
      return previewFileUrls[cleanPath] || previewFileUrls[fileName] || null;
    };
    const resolveResourcePath = (resourcePath) => {
      const previewFileUrl = getPreviewFileUrl(resourcePath);
      if (previewFileUrl) {
        return previewFileUrl;
      }
      return resourcePath.startsWith('/') || isAbsoluteUrl(resourcePath) ? resourcePath : `${basePath}/${resourcePath}`;
    };

    md = md.replace(/!\[(.*?)\]\(([^\)\s]+)\)/g, (match, p1, p2) => {
      const prefixedPath = resolveResourcePath(p2);
      return `![${p1}](${prefixedPath})`;
    });
    md = md.replace(/ src="([^"]+)"/g, (match, p1) => {
      const fullPath = resolveResourcePath(p1);
      return ` src="${fullPath}"`;
    });

    return md;
  }

  function discussResized(xPosition) {
    setDiscussWidth(window.innerWidth - xPosition - 8);
  }

  function discussMoved(xPosition) {
    setDiscussWidth(window.innerWidth - xPosition - 8);
  }

  function onMakeHeadingActive(headingText) {
    if (canDiscuss) {
      setDiscussionOpen(true);
      setDiscussionContext((prev) => ({ ...prev, section: headingText, mode: 'notes' }));
    }
    return null;
  }

  function onOpenDiscussion() {
    if (isReadOnly) {
      setDiscussionContext((prev) => ({ ...prev, mode: 'notes' }));
    }
    setDiscussionOpen(true);
  }

  useEffect(() => {
    if (canDiscuss) {
      courseOps.setDiscussionToggleHandler(() => setDiscussionOpen((prev) => !prev));
    } else {
      courseOps.setDiscussionToggleHandler(null);
      setDiscussionOpen(false);
    }
  }, [courseOps, canDiscuss]);

  // Record external video-link clicks in the live topic body only (not preview/export). addProgress
  // further no-ops under observe mode / offline, so only a learner reading a real topic records.
  const handleVideoLinkActivate = React.useCallback((url, provider) => {
    courseOps.recordVideoLinkView({ url, provider });
  }, [courseOps]);

  let markdownComponent = null;
  if (markdown) {
    const headingAction = canDiscuss ? onMakeHeadingActive : null;
    markdownComponent = <Markdown learningSession={learningSession} content={markdown} languagePlugins={languagePlugins} noteMessages={noteMessages} onMakeHeadingActive={headingAction} onVideoLinkActivate={instructionState === 'learning' ? handleVideoLinkActivate : null} sourceLines={instructionState === 'preview'} />;
  }

  return (
    <div className="flex h-full w-full min-h-0 overflow-hidden">
      {!discussionFullScreen && (
        <div ref={containerRef} data-editor-preview-scroll-container="true" className="relative flex-1 min-h-0 overflow-scroll">
          {!discussionOpen && canDiscuss && (
            <div className="sticky top-4 z-20 flex justify-end pr-6 pointer-events-none">
              <button onClick={onOpenDiscussion} className="pointer-events-auto px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium rounded-md shadow-lg transition-all duration-200 flex items-center gap-2" title="Discuss this topic">
                <MessageCircle size={18} /> Discuss
              </button>
            </div>
          )}
          {loadFailed ? <ContentLoadError error={loadFailed} onRetry={() => setLoadAttempt((n) => n + 1)} /> : <div className={`markdown-body p-4 transition-all duration-300 ease-in-out ${isSchedule ? 'w-full' : 'mx-auto max-w-[880px]'} ${isLoading ? 'opacity-0 bg-black' : 'opacity-100 bg-transparent'}`}>{markdownComponent}</div>}
        </div>
      )}

      {canDiscuss && discussionOpen && (
        <>
          {!discussionFullScreen && <Splitter onMove={discussMoved} onResized={discussResized} minPosition={150} maxPosition={window.innerWidth - 150} />}
          <div style={discussionFullScreen ? { width: '100%' } : { width: discussWidth }}>
            <DiscussionPanel
              style={{ width: discussWidth }}
              courseOps={courseOps}
              learningSession={learningSession}
              isOpen={discussionOpen}
              onClose={() => {
                setDiscussionOpen(false);
              }}
              user={user}
              noteMessages={noteMessages}
              setNoteMessages={setNoteMessages}
              aiMessages={aiMessages}
              setAIMessages={setAIMessages}
              discussionContext={discussionContext}
              setDiscussionContext={setDiscussionContext}
              allowAi={!isReadOnly}
              readOnlyNotes={isReadOnly}
            />
          </div>
        </>
      )}
    </div>
  );
}
