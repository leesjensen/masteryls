import React from 'react';
import { buildScrollPairs, mapScrollOffset } from '../utils/scrollSyncAnchors';

// Keeps the topic editor and its rendered preview scrolled to the same place. The preview stamps
// each rendered block with its Markdown line (`data-source-line`, see utils/scrollSyncAnchors.js);
// both panes are mapped through those line anchors, so tall images/diagrams/code don't drift the
// panes apart the way the old percentage-based sync did.
export default function useEditorPreviewSync({ topicId, content, editorPanePercent }) {
  const previewPaneRef = React.useRef(null);
  const editorInstanceRef = React.useRef(null);
  const editorScrollListenerRef = React.useRef(null);
  const previewScrollElementRef = React.useRef(null);
  const previewScrollListenerRef = React.useRef(null);
  const syncingFromEditorRef = React.useRef(false);
  const syncingFromPreviewRef = React.useRef(false);
  const previewUserIntentAtRef = React.useRef(0);
  const [editorSyncVersion, setEditorSyncVersion] = React.useState(0);

  function markPreviewUserIntent() {
    previewUserIntentAtRef.current = Date.now();
  }

  function hasRecentPreviewUserIntent() {
    return Date.now() - previewUserIntentAtRef.current < 300;
  }

  function getScrollRange(node) {
    if (!node) return 0;
    return Math.max(0, (node.scrollHeight || 0) - (node.clientHeight || 0));
  }

  function getPreviewScrollElement() {
    const previewContainer = previewPaneRef.current;
    if (!previewContainer) return null;
    const explicitTarget = previewContainer.querySelector('[data-editor-preview-scroll-container="true"]');
    if (explicitTarget && getScrollRange(explicitTarget) > 0) return explicitTarget;
    if (getScrollRange(previewContainer) > 0) return previewContainer;
    // Fall back to whichever descendant actually scrolls the most.
    let best = null;
    let bestRange = 0;
    for (const node of previewContainer.querySelectorAll('*')) {
      const range = getScrollRange(node);
      if (range > bestRange) {
        best = node;
        bestRange = range;
      }
    }
    return best || explicitTarget || previewContainer;
  }

  function resolvePreviewScrollable() {
    let scrollable = previewScrollElementRef.current;
    if (!scrollable || !scrollable.isConnected || getScrollRange(scrollable) <= 0) {
      scrollable = getPreviewScrollElement();
      previewScrollElementRef.current = scrollable;
    }
    return scrollable;
  }

  // Scroll-offset pairs (editor px ↔ preview px) for every rendered block that knows its source line.
  function scrollPairs(editor, scrollable) {
    const model = editor.getModel?.();
    const lineCount = model?.getLineCount?.() || 0;
    const editorMax = Math.max(0, editor.getScrollHeight() - editor.getLayoutInfo().height);
    const previewMax = getScrollRange(scrollable);
    const containerTop = scrollable.getBoundingClientRect().top - scrollable.scrollTop;
    const anchors = [];
    for (const element of scrollable.querySelectorAll('[data-source-line]')) {
      const line = Number(element.getAttribute('data-source-line'));
      if (!Number.isInteger(line) || line < 1 || line > lineCount) continue;
      const rects = element.getClientRects();
      if (rects.length === 0) continue; // hidden
      anchors.push({ editor: editor.getTopForLineNumber(line), preview: rects[0].top - containerTop });
    }
    return { pairs: buildScrollPairs(anchors, editorMax, previewMax), previewMax };
  }

  function syncPreviewFromEditor(editor) {
    const scrollable = resolvePreviewScrollable();
    if (!scrollable) return;
    const { pairs, previewMax } = scrollPairs(editor, scrollable);
    if (previewMax <= 0) return;
    syncingFromEditorRef.current = true;
    scrollable.scrollTop = mapScrollOffset(pairs, editor.getScrollTop(), 'editor');
    requestAnimationFrame(() => {
      syncingFromEditorRef.current = false;
    });
  }

  React.useEffect(() => {
    const editor = editorInstanceRef.current;
    if (!editor) return;

    editorScrollListenerRef.current?.dispose?.();
    editorScrollListenerRef.current = editor.onDidScrollChange(() => {
      if (syncingFromPreviewRef.current) return;
      syncPreviewFromEditor(editor);
    });

    return () => {
      editorScrollListenerRef.current?.dispose?.();
      editorScrollListenerRef.current = null;
    };
  }, [topicId, editorPanePercent, editorSyncVersion]);

  React.useEffect(() => {
    const previewRoot = previewPaneRef.current;
    if (!previewRoot) return;

    previewScrollElementRef.current = getPreviewScrollElement();
    previewScrollListenerRef.current?.();

    const onPreviewScroll = (event) => {
      if (syncingFromEditorRef.current) return;
      if (!hasRecentPreviewUserIntent()) return;

      const editor = editorInstanceRef.current;
      if (!editor) return;

      const target = event?.target;
      if (!target || typeof target.scrollTop !== 'number' || getScrollRange(target) <= 0) return;
      previewScrollElementRef.current = target;

      const { pairs } = scrollPairs(editor, target);
      syncingFromPreviewRef.current = true;
      editor.setScrollTop(mapScrollOffset(pairs, target.scrollTop, 'preview'));
      requestAnimationFrame(() => {
        syncingFromPreviewRef.current = false;
      });
    };

    const onPreviewUserIntent = () => {
      markPreviewUserIntent();
    };

    previewRoot.addEventListener('scroll', onPreviewScroll, { passive: true, capture: true });
    previewRoot.addEventListener('wheel', onPreviewUserIntent, { passive: true, capture: true });
    previewRoot.addEventListener('touchstart', onPreviewUserIntent, { passive: true, capture: true });
    previewRoot.addEventListener('touchmove', onPreviewUserIntent, { passive: true, capture: true });
    previewRoot.addEventListener('pointerdown', onPreviewUserIntent, { passive: true, capture: true });
    previewRoot.addEventListener('keydown', onPreviewUserIntent, { passive: true, capture: true });
    previewScrollListenerRef.current = () => {
      previewRoot.removeEventListener('scroll', onPreviewScroll, true);
      previewRoot.removeEventListener('wheel', onPreviewUserIntent, true);
      previewRoot.removeEventListener('touchstart', onPreviewUserIntent, true);
      previewRoot.removeEventListener('touchmove', onPreviewUserIntent, true);
      previewRoot.removeEventListener('pointerdown', onPreviewUserIntent, true);
      previewRoot.removeEventListener('keydown', onPreviewUserIntent, true);
      previewScrollListenerRef.current = null;
    };

    return () => {
      previewScrollListenerRef.current?.();
    };
  }, [topicId, content, editorPanePercent, editorSyncVersion]);

  // Re-align after the preview re-renders, and again as images finish loading (they change the
  // preview's block offsets without any scroll event).
  React.useEffect(() => {
    const editor = editorInstanceRef.current;
    const previewRoot = previewPaneRef.current;
    if (!editor) return undefined;
    const rafId = requestAnimationFrame(() => syncPreviewFromEditor(editor));
    let loadRaf = 0;
    const onMediaLoad = (event) => {
      if (event.target?.tagName !== 'IMG') return;
      cancelAnimationFrame(loadRaf);
      loadRaf = requestAnimationFrame(() => {
        if (!hasRecentPreviewUserIntent()) syncPreviewFromEditor(editor);
      });
    };
    previewRoot?.addEventListener('load', onMediaLoad, true);
    return () => {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(loadRaf);
      previewRoot?.removeEventListener('load', onMediaLoad, true);
    };
  }, [content, topicId, editorPanePercent, editorSyncVersion]);

  const handleEditorReady = React.useCallback((editor) => {
    editorInstanceRef.current = editor;
    if (editor) {
      setEditorSyncVersion((v) => v + 1);
      syncPreviewFromEditor(editor);
    }
  }, []);

  return {
    previewPaneRef,
    handleEditorReady,
  };
}
