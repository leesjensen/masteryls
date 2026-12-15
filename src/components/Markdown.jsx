import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useSearchResults } from '../hooks/useSearchResults';
import useLatest from '../hooks/useLatest';
import { createHighlightedComponent, HighlightedText, renderHighlightedCodeBlock } from './HighlightedText';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkEmoji from 'remark-emoji';
import remarkGithubBlockquoteAlert from 'remark-github-blockquote-alert';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { rehypeMermaid, MermaidBlock } from 'react-markdown-mermaid';
import './markdown.css';
import { scrollToAnchor } from '../utils/utils';
import { headingSlug } from '../utils/headingSlug';
import { resolveMarkdownHref } from '../utils/resolveMarkdownHref';
import { classifyVideoLink } from '../utils/videoLinks';
import { getNextScheduleDate, scheduleRowStatus } from '../utils/scheduleMarkdown';
import { StickyNote } from 'lucide-react';
import { markdownSanitizeSchema, sanitizeInlineStyle } from './markdownSanitize';
import { rehypeSourceLines } from '../utils/scrollSyncAnchors';
import useScheduleSessionSelection from '../hooks/useScheduleSessionSelection';
import { toggleScheduleSessionSelection, topicIdsFromHrefs } from '../utils/scheduleSessionSelection';

const BlockCodeContext = React.createContext(false);

// Stable empty reference so the "no search" case doesn't hand `searchTerms` a fresh array
// identity on every searchResults change (e.g. setSearchResults(null) on course load). A new
// identity would recompute the memoized `components` map below and remount rendered
// interactions, wiping in-progress state.
const EMPTY_SEARCH_TERMS = [];

function markdownUrlTransform(value, key, node) {
  if (key === 'src' && node?.tagName === 'img' && String(value || '').startsWith('blob:')) {
    return value;
  }

  return defaultUrlTransform(value);
}

function extractPlainText(children) {
  return React.Children.toArray(children)
    .map((child) => {
      if (typeof child === 'string') return child;
      if (typeof child === 'number') return String(child);
      if (React.isValidElement(child)) return extractPlainText(child.props.children);
      return '';
    })
    .join('')
    .trim();
}

function extractNodeText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.value || '';
  if (node.type === 'element' && Array.isArray(node.children)) {
    return node.children.map(extractNodeText).join('');
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractNodeText).join('');
  }
  return '';
}

function scheduleDateTextFromTableRow(node) {
  const cells = (node?.children || []).filter((child) => child?.tagName === 'td' || child?.tagName === 'th');
  if (cells.length < 2) {
    return '';
  }

  const firstCellText = extractNodeText(cells[0]).trim().toLowerCase();
  const secondCellText = extractNodeText(cells[1]).trim();
  if (firstCellText === 'week' || secondCellText.toLowerCase() === 'date') {
    return '';
  }

  return secondCellText;
}

// A schedule table body row the viewer can click (or focus + Enter/Space) to highlight that session
// in green, along with the TOC topics it links to. Clicking it again, or another row, changes the
// selection. Clicks on links/controls inside the row keep their normal behavior.
function ScheduleSessionRow({ courseId, rowKey, className, dateStatus, rowProps, children }) {
  const selection = useScheduleSessionSelection(courseId);
  const selected = selection?.rowKey === rowKey;

  function toggle(row) {
    const hrefs = Array.from(row.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'));
    toggleScheduleSessionSelection({ courseId, rowKey, topicIds: topicIdsFromHrefs(hrefs) });
  }

  function onClick(event) {
    if (event.target.closest('a, button, input, select, textarea, label, summary')) return;
    if (typeof window !== 'undefined' && String(window.getSelection?.() || '').trim()) return; // selecting text
    toggle(event.currentTarget);
  }

  function onKeyDown(event) {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    toggle(event.currentTarget);
  }

  const rowClassName = [className, 'schedule-row-selectable', selected ? 'schedule-row-selected' : ''].filter(Boolean).join(' ');
  return (
    <tr className={rowClassName} data-schedule-date-status={dateStatus || undefined} data-schedule-selected={selected ? 'true' : undefined} tabIndex={0} title={selected ? 'Click to clear the highlight' : 'Click to highlight this session and its topics'} onClick={onClick} onKeyDown={onKeyDown} {...rowProps}>
      {children}
    </tr>
  );
}

export default function Markdown({ learningSession, content, languagePlugins = [], noteMessages = [], onMakeHeadingActive = null, onVideoLinkActivate = null, sourceLines = false }) {
  const { searchResults } = useSearchResults();
  const navigate = useNavigate();
  const containerRef = React.useRef(null);
  // These are recreated on every render of our callers (interactionInstruction.jsx builds a
  // fresh languagePlugins array, markdownInstruction.jsx builds a fresh onMakeHeadingActive
  // closure, every time they re-render - which happens on every progress heartbeat). Reading
  // them through refs lets the react-markdown `components` map below stay reference-stable
  // across those re-renders, so react-markdown doesn't remount rendered interactions (e.g. an
  // essay textarea) and wipe unsaved input every ~60s.
  const languagePluginsRef = useLatest(languagePlugins);
  const onMakeHeadingActiveRef = useLatest(onMakeHeadingActive);
  // noteMessages loads asynchronously (after the topic mounts, once the enrollment's notes
  // are fetched). Reading it through a ref - instead of listing it as a `components` memo
  // dependency - keeps the components map reference-stable so react-markdown does NOT remount
  // the rendered subtree (which would wipe in-progress interaction state such as an unsaved
  // essay or checked survey answers). Heading note indicators still update, because the
  // parent's setNoteMessages re-render re-invokes the heading component and re-reads the ref.
  const noteMessagesRef = useLatest(noteMessages);

  // The next upcoming session's date, used by the `tr` renderer below to flag that one row as
  // "next" (distinct from "today"). Computed from the raw markdown rather than per-row, since
  // picking the single nearest future date requires seeing every row at once. Read through a
  // ref for the same reason as the other session-derived values above: it must not be a
  // `components` memo dependency, or every re-render would remount rendered interactions.
  const nextSessionTime = React.useMemo(() => {
    if (learningSession?.topic?.type !== 'schedule' || !content) {
      return null;
    }
    return getNextScheduleDate(content)?.getTime() ?? null;
  }, [content, learningSession?.topic?.type]);
  const nextSessionTimeRef = useLatest(nextSessionTime);

  // Get search terms for highlighting
  const searchTerms = React.useMemo(() => {
    if (!searchResults || searchResults.matches.length === 0) {
      return EMPTY_SEARCH_TERMS;
    }
    return searchResults.query.trim().split(/\s+/);
  }, [searchResults]);

  const renderInteraction = (children) => {
    const plugin = languagePluginsRef.current.find((p) => p.lang === 'masteryls');
    if (!plugin?.processor) {
      return null;
    }

    const quizBlock = String(children).replace(/\n$/, '');
    const pluginJsx = plugin.processor(quizBlock);

    return (
      <div
        onClick={(e) => {
          const masteryElement = e.target.closest('[data-plugin-masteryls]');
          if (masteryElement && plugin.handler) {
            plugin.handler(e, masteryElement);
          }
        }}
      >
        {pluginJsx}
      </div>
    );
  };

  const resolveTopicUrl = React.useCallback(
    (rawPath) => {
      const topicBase = learningSession?.topic?.snapshotPath || learningSession?.topic?.path;
      if (!rawPath || !topicBase) {
        return rawPath;
      }

      try {
        return new URL(rawPath, topicBase).toString();
      } catch {
        return rawPath;
      }
    },
    [learningSession?.topic?.path, learningSession?.topic?.snapshotPath],
  );

  function renderHighlightedChildren(children) {
    return React.Children.map(children, (child, index) => {
      if (typeof child === 'string') {
        return (
          <HighlightedText key={`heading-text-${index}`} searchTerms={searchTerms}>
            {child}
          </HighlightedText>
        );
      }
      return child;
    });
  }

  // Memoized so react-markdown sees stable component identities across renders that don't
  // actually change the topic/course (e.g. the progress heartbeat re-rendering this tree).
  // Unstable identities here would make react-markdown treat elements as a different type
  // and remount the rendered subtree - including interaction state like an in-progress essay.
  // The link/image/navigation handlers need the current topic + resolver, but reading those
  // values as `components` memo dependencies would rebuild the map (and remount every rendered
  // interaction) whenever the topic object is replaced or its snapshotPath resolves async.
  // Reading them through refs keeps the map stable; a genuine topic switch still remounts
  // interactions because the `content` prop passed to ReactMarkdown changes.
  const learningSessionRef = useLatest(learningSession);
  const resolveTopicUrlRef = useLatest(resolveTopicUrl);
  // Read through a ref so the memoized `components` map (which intentionally does NOT depend on
  // this prop) always calls the LATEST handler — bound to the current topic. Capturing the prop
  // directly made clicks record the topic that was active when the map was first built, not the
  // one being viewed.
  const onVideoLinkActivateRef = useLatest(onVideoLinkActivate);

  // Resolve a raw markdown href to a real, navigable app URL, so the href attribute is valid
  // whether the click is intercepted (SPA nav) or the browser follows it directly
  // (open-in-new-tab / middle-click / cmd-click). The base topic needed to resolve a relative
  // link is only known here, so the resolved href must be baked in at render time - by the time
  // a bare relative path reaches the router the originating topic (and thus the base) is lost.
  // The resolution rules live in the pure, unit-tested `resolveMarkdownHref` util.
  const resolveHref = React.useCallback((href) => {
    const session = learningSessionRef.current;
    return resolveMarkdownHref(href, {
      topicPath: session?.topic?.path,
      courseId: session?.course?.id,
      topicFromPath: session?.course ? (path, fallback) => session.course.topicFromPath(path, fallback) : undefined,
      resolveTopicUrl: resolveTopicUrlRef.current,
    });
    // Reads only refs (stable), so it never needs to be rebuilt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const components = React.useMemo(() => {
    const customComponents = {
      pre({ node, children, ...props }) {
        return (
          <pre style={{ padding: '3px', borderRadius: 0, background: 'transparent' }} {...props}>
            <BlockCodeContext.Provider value={true}>{children}</BlockCodeContext.Provider>
          </pre>
        );
      },
      code({ node, className, children, ...props }) {
        const isBlock = React.useContext(BlockCodeContext);
        const match = /language-(\w+)/.exec(className || '');
        const language = match?.[1];

        // masteryls interaction
        if (isBlock && language === 'masteryls') {
          return renderInteraction(children);
        }
        // Use SyntaxHighlighter for fenced code blocks with or without a language
        else if (isBlock) {
          const codeText = String(children).replace(/\n$/, '');
          return renderHighlightedCodeBlock(codeText, language, searchTerms, props);
        }

        return createHighlightedComponent('code', searchTerms)({ children, node, ...props });
      },

      // Wrap text nodes to enable highlighting
      strong: createHighlightedComponent('strong', searchTerms),
      p: createHighlightedComponent('p', searchTerms),
      h1: createHighlightedComponent('h1', searchTerms),
      h2: createHighlightedComponent('h2', searchTerms),
      h3: createHighlightedComponent('h3', searchTerms),
      h4: createHighlightedComponent('h4', searchTerms),
      h5: createHighlightedComponent('h5', searchTerms),
      h6: createHighlightedComponent('h6', searchTerms),
      li: createHighlightedComponent('li', searchTerms),
      table({ node, children, ...props }) {
        // Schedule tables get a sticky header row: the wrapper drops its own
        // overflow clipping (see markdown.css) so the <thead> can pin against
        // the reading-pane scroll container as the learner scrolls the schedule.
        const isSchedule = learningSessionRef.current?.topic?.type === 'schedule';
        const wrapperClass = `markdown-table-scroll${isSchedule ? ' markdown-table-scroll--sticky-head' : ''}`;
        return (
          <div className={wrapperClass} role="region" aria-label="Scrollable table">
            <table {...props}>{children}</table>
          </div>
        );
      },
      tr({ node, className, children, ...props }) {
        const session = learningSessionRef.current;
        const isSchedule = session?.topic?.type === 'schedule';
        const dateText = isSchedule ? scheduleDateTextFromTableRow(node) : '';
        const dateStatus = isSchedule ? scheduleRowStatus(dateText, nextSessionTimeRef.current) : null;

        const rowClassName = [className, dateStatus ? `schedule-row-${dateStatus}` : ''].filter(Boolean).join(' ');
        const isBodyRow = (node?.children || []).some((child) => child?.tagName === 'td');

        if (isSchedule && isBodyRow && node?.position?.start?.line) {
          return (
            <ScheduleSessionRow courseId={session?.course?.id} rowKey={String(node.position.start.line)} className={rowClassName} dateStatus={dateStatus} rowProps={props}>
              {children}
            </ScheduleSessionRow>
          );
        }

        return (
          <tr className={rowClassName || undefined} data-schedule-date-status={dateStatus || undefined} {...props}>
            {children}
          </tr>
        );
      },
      td: createHighlightedComponent('td', searchTerms),
      th: createHighlightedComponent('th', searchTerms),
      blockquote: createHighlightedComponent('blockquote', searchTerms),
      span({ node, style, children, ...props }) {
        const safeStyle = sanitizeInlineStyle(style);
        return (
          <span style={safeStyle} {...props}>
            {children}
          </span>
        );
      },
      iframe({ node, src, loading, referrerPolicy, referrerpolicy, sandbox, ...props }) {
        if (!src || !src.startsWith('https://')) {
          return null;
        }

        return <iframe src={src} loading={loading || 'lazy'} referrerPolicy={referrerPolicy || referrerpolicy || 'strict-origin-when-cross-origin'} sandbox={sandbox || 'allow-scripts allow-same-origin allow-presentation'} {...props} />;
      },

      source({ node, src, ...props }) {
        const resolvedSrc = src && !src.startsWith('http://') && !src.startsWith('https://') && !src.startsWith('/') ? resolveTopicUrlRef.current(src) : src;
        return <source src={resolvedSrc} {...props} />;
      },

      img({ node, src, ...props }) {
        const resolvedSrc = src && !src.startsWith('http://') && !src.startsWith('https://') && !src.startsWith('/') ? resolveTopicUrlRef.current(src) : src;
        return (
          <img
            src={resolvedSrc}
            {...props}
            onClick={(e) => {
              // A linked image (`[![alt](img)](href)`) should follow its link, so only open the
              // image itself when it isn't wrapped in an anchor.
              if (e.target.closest('a') || !resolvedSrc) return;
              window.open(resolvedSrc, '_blank', 'noopener,noreferrer');
            }}
          />
        );
      },

      // Custom link handler for internal navigation
      // Absolute URL: open in new tab.
      //     https://cow.com
      // Root-relative URL: Specific course and topic.
      //     /course/abc/topic/def
      //     /course/51a72d23-50ab-4147-a1db-27a062aed771/topic/140d86ce9e9b4ce59fd095bb959c9df4
      // Relative URL: relative path to either a topic or a resource of current topic in the current course.
      //     main.java - resource in current topic
      //     ./main.java - resource in current topic
      //     ../simon/simon.md
      //     ../../readme.md
      a({ node, href, children, ...props }) {
        const resolvedHref = resolveHref(href);
        return (
          <a
            href={resolvedHref}
            onClick={(e) => {
              // Record a learner opening an external video link (YouTube/Panopto/etc.). The
              // renderer only supplies onVideoLinkActivate for the live topic body, so chat/
              // preview/export links don't record. Fire this BEFORE the modifier check so a
              // cmd/ctrl-click (open in new tab) is still counted; it's fire-and-forget and
              // never changes the link's behavior, so the learner sees no signifier.
              const activate = onVideoLinkActivateRef.current;
              if (activate && resolvedHref) {
                const videoProvider = classifyVideoLink(resolvedHref);
                if (videoProvider) activate(resolvedHref, videoProvider);
              }
              // Let modified clicks (new tab / new window / download) fall through to the
              // browser, which uses the now-valid resolvedHref attribute.
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              if (resolvedHref?.startsWith('http')) {
                window.open(resolvedHref, '_blank', 'noopener,noreferrer');
              } else if (resolvedHref?.startsWith('/')) {
                navigate(resolvedHref);
              } else if (resolvedHref?.startsWith('#')) {
                scrollToAnchor(resolvedHref, containerRef);
              }
            }}
            {...props}
          >
            {children}
          </a>
        );
      },

      // Handle other plugin elements
      div({ node, className, children, ...props }) {
        // Check if this div has plugin attributes
        const pluginMatch = className?.match(/data-plugin-(\w+)/);
        if (pluginMatch) {
          const pluginLang = pluginMatch[1];
          const plugin = languagePluginsRef.current.find((p) => p.lang === pluginLang);
          if (plugin?.handler) {
            return (
              <div
                className={className}
                {...props}
                onClick={(e) => {
                  const pluginElement = e.target.closest(`[data-plugin-${pluginLang}]`);
                  if (pluginElement) {
                    plugin.handler(e, pluginElement);
                  }
                }}
              >
                {children}
              </div>
            );
          }
        }
        return (
          <div className={className} {...props}>
            {children}
          </div>
        );
      },
    };

    if (onMakeHeadingActiveRef.current !== null) {
      // Modify heading components to include StickyNote icon and heading ID
      const headingComponents = ['h2', 'h3', 'h4'].reduce((acc, tag) => {
        acc[tag] = ({ node, children, className, ...props }) => {
          const HeadingTag = tag;
          const headingText = extractPlainText(children);
          const headingId = headingSlug(headingText);

          const existingNote = noteMessagesRef.current.find((note) => note.section === headingText);

          return (
            <HeadingTag
              id={headingId}
              className={`flex items-center gap-2 cursor-pointer ${className || ''}`.trim()}
              {...props}
              onClick={() => {
                const session = learningSessionRef.current;
                navigate(`/course/${session.course.id}/topic/${session.topic.id}#${headingId}`);
              }}
            >
              {renderHighlightedChildren(children)}
              <span title={`${existingNote ? 'View' : 'Add'} notes for this section`}>
                <StickyNote
                  size={12}
                  className={`cursor-pointer transition-colors ${existingNote ? 'text-yellow-500 fill-yellow-100' : 'text-gray-400 hover:text-yellow-300'}`}
                  onClick={() => {
                    onMakeHeadingActiveRef.current(headingText);
                  }}
                />
              </span>
            </HeadingTag>
          );
        };
        return acc;
      }, {});
      Object.assign(customComponents, headingComponents);
    }

    return { ...customComponents, MermaidBlock };
    // Depends ONLY on things that change how nodes render (search highlighting, whether
    // headings get the note affordance). Everything topic/course/session-derived is read via
    // refs above (languagePlugins, onMakeHeadingActive, noteMessages, learningSession,
    // resolveTopicUrl) so replacing the topic object or resolving its snapshotPath does NOT
    // rebuild this map and remount rendered interactions. Genuine topic switches remount
    // naturally because the `content` string passed to ReactMarkdown changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerms, navigate, Boolean(onMakeHeadingActive)]);

  return (
    <div ref={containerRef}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkEmoji, remarkGithubBlockquoteAlert]} rehypePlugins={[[rehypeRaw], [rehypeSanitize, markdownSanitizeSchema], ...(sourceLines ? [[rehypeSourceLines]] : []), [rehypeMermaid, { mermaidConfig: { theme: 'default', securityLevel: 'strict' } }]]} components={components} urlTransform={markdownUrlTransform}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
