import React from 'react';
import { previewKindForFile, previewMimeType, clampPreviewText } from '../../utils/filePreview.js';

// Loads one topic file from the editor's Files panel for previewing. A file added this session is read
// from its local File; any other is downloaded from GitHub with the editor's token
// (courseOps.downloadTopicFiles, the same path as Download, so private repositories work). Types with
// no preview are never fetched.
export function useFilePreview(file, courseOps) {
  const [state, setState] = React.useState({ status: 'idle' });
  // courseOps gets a new identity on re-renders; read it through a ref so that doesn't re-download.
  const courseOpsRef = React.useRef(courseOps);
  courseOpsRef.current = courseOps;

  React.useEffect(() => {
    if (!file) {
      setState({ status: 'idle' });
      return undefined;
    }
    let cancelled = false;
    let objectUrl = null;
    const kind = previewKindForFile(file.name, file.type);
    if (kind === 'none') {
      setState({ status: 'ready', kind });
      return undefined;
    }
    setState({ status: 'loading', kind });

    (async () => {
      try {
        let blob = typeof Blob !== 'undefined' && file.props instanceof Blob ? file.props : null;
        if (!blob) {
          const [downloaded] = (await courseOpsRef.current?.downloadTopicFiles?.([file.name])) || [];
          blob = downloaded?.blob;
        }
        if (!blob) throw new Error('The file could not be read.');
        if (cancelled) return;

        if (kind === 'text' || kind === 'html') {
          const { text, truncated } = clampPreviewText(await blob.text());
          if (!cancelled) setState({ status: 'ready', kind, text, truncated });
          return;
        }
        objectUrl = URL.createObjectURL(new Blob([blob], { type: previewMimeType(file.name, kind) }));
        if (!cancelled) setState({ status: 'ready', kind, url: objectUrl });
      } catch (error) {
        if (!cancelled) setState({ status: 'error', kind, message: error?.message || 'The file could not be loaded.' });
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file?.name, file?.props]);

  return state;
}

// Renders a loaded preview in the Files panel's side pane. HTML is rendered in a sandbox with scripts disabled; SVG is shown through <img>, where its
// scripts never run.
export function FilePreviewBody({ name, state }) {
  const tall = 'max-h-full';
  const frameHeight = 'h-full min-h-40';
  if (state.status === 'loading' || state.status === 'idle') return <p className="p-4 text-sm text-gray-500">Loading preview…</p>;
  if (state.status === 'error')
    return (
      <p role="alert" className="p-4 text-sm text-red-700">
        {state.message}
      </p>
    );

  switch (state.kind) {
    case 'image':
      return <img src={state.url} alt={name} className={`${tall} max-w-full object-contain`} />;
    case 'pdf':
      return <iframe title={`Preview of ${name}`} src={state.url} className={`${frameHeight} w-full bg-white`} />;
    case 'audio':
      return <audio controls src={state.url} className="m-4 w-full max-w-lg" />;
    case 'video':
      return <video controls src={state.url} className={`${tall} max-w-full`} />;
    case 'html':
      // sandbox="" disables scripts, forms, and navigation; the page is shown as a static render.
      return <iframe title={`Preview of ${name}`} sandbox="" srcDoc={state.text} className={`${frameHeight} w-full bg-white`} />;
    case 'text':
      return (
        <div className="h-full w-full self-stretch">
          {state.truncated && <p className="border-b border-amber-200 bg-amber-50 px-3 py-1 text-xs text-amber-800">This file is long; only the beginning is shown. Download it to see all of it.</p>}
          <pre data-testid="file-preview-text" className="whitespace-pre-wrap break-words p-3 text-left font-mono text-xs text-gray-800">
            {state.text}
          </pre>
        </div>
      );
    default:
      return <p className="p-4 text-sm text-gray-600">No preview is available for this type of file. Download it to open it.</p>;
  }
}
