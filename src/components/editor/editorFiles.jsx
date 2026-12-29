import React from 'react';
import { createUploadDescriptors } from './fileUploadUtils';
import { useFilePreview, FilePreviewBody } from './filePreviewPane.jsx';

const PASTE_HANDLED_FLAG = '__masterylsPasteHandled';

export default function EditorFiles({ courseOps, course, currentTopic, onInsertFiles, externalAddedFiles = [], freshTopicFiles = null }) {
  const [files, setFiles] = React.useState([]);
  const [selectedFiles, setSelectedFiles] = React.useState([]);
  const [isDragOver, setIsDragOver] = React.useState(false);
  const [isDownloading, setIsDownloading] = React.useState(false);
  // The most recently clicked or added file; the side pane previews it while it is selected.
  const [lastSelectedName, setLastSelectedName] = React.useState(null);
  const lastSelectedIndexRef = React.useRef(-1);

  function addFilesToPanelAndUpload(incomingFiles) {
    if (!Array.isArray(incomingFiles) || incomingFiles.length === 0) return;

    const newFiles = createUploadDescriptors(incomingFiles);
    courseOps.addTopicFiles(newFiles);

    setFiles((prevFiles) => {
      const existingNames = new Set(prevFiles.map((f) => f.name));
      const uniqueNewFiles = newFiles.filter((f) => !existingNames.has(f.name));
      return [...prevFiles, ...uniqueNewFiles];
    });

    setSelectedFiles((prevSelected) => {
      const merged = [...prevSelected, ...newFiles.map((file) => file.name)];
      return Array.from(new Set(merged));
    });
    setLastSelectedName(newFiles[newFiles.length - 1]?.name || null);
  }

  React.useEffect(() => {
    const contentAvailable = !!(currentTopic && currentTopic.path && (!currentTopic.state || currentTopic.state === 'published'));

    if (contentAvailable) {
      async function fetchFiles() {
        setFiles([]);
        if (course && contentAvailable) {
          const data = await courseOps.getTopicFiles();
          if (Array.isArray(data)) {
            const filteredData = data.filter((file) => !currentTopic.path.endsWith(file.name));
            setFiles(filteredData);
          }
        }
      }
      fetchFiles();
    }
  }, [course, currentTopic]);

  function detectTypeFromName(name) {
    if (!name) return 'file';
    const ext = name.split('.').pop().toLowerCase();
    if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext)) return 'image';
    if (['md', 'markdown'].includes(ext)) return 'markdown';
    if (['js', 'jsx', 'ts', 'tsx'].includes(ext)) return 'code';
    if (['html', 'htm'].includes(ext)) return 'html';
    if (['css'].includes(ext)) return 'css';
    return 'file';
  }

  const deleteSelected = () => {
    courseOps.deleteTopicFiles(currentTopic, selectedFiles);
    setFiles((prev) => prev.filter((file) => !selectedFiles.includes(file.name)));
    setSelectedFiles([]);
  };

  const downloadSelected = () => downloadFiles(selectedFiles);

  const downloadFiles = async (fileNames) => {
    if (fileNames.length === 0 || isDownloading) {
      return;
    }

    setIsDownloading(true);
    try {
      const downloadedFiles = (await courseOps.downloadTopicFiles?.(fileNames)) || [];

      downloadedFiles.forEach((file) => {
        const url = URL.createObjectURL(file.blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = file.name;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
      });
    } catch (error) {
      console.error('Failed to download selected files', error);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleItemClick = (e, index, file) => {
    const name = file.name;
    const isSelected = selectedFiles.includes(name);
    setLastSelectedName(name);

    if (e.shiftKey && lastSelectedIndexRef.current !== -1) {
      // Range select
      const start = Math.min(lastSelectedIndexRef.current, index);
      const end = Math.max(lastSelectedIndexRef.current, index);
      const rangeNames = files.slice(start, end + 1).map((f) => f.name);
      const newSet = Array.from(new Set([...selectedFiles, ...rangeNames]));
      setSelectedFiles(newSet);
    } else if (e.ctrlKey || e.metaKey) {
      // Toggle selection
      if (isSelected) {
        setSelectedFiles((prev) => prev.filter((n) => n !== name));
      } else {
        setSelectedFiles((prev) => [...prev, name]);
      }
      lastSelectedIndexRef.current = index;
    } else {
      // Single select
      if (isSelected) {
        setSelectedFiles([]);
      } else {
        setSelectedFiles([name]);
        lastSelectedIndexRef.current = index;
      }
    }
  };

  const fileSize = (file) => (file && file.size != null ? humanFileSize(file.size) : '');
  function humanFileSize(bytes) {
    if (!bytes && bytes !== 0) return '';
    const thresh = 1024;
    if (Math.abs(bytes) < thresh) return bytes + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let u = -1;
    do {
      bytes /= thresh;
      ++u;
    } while (Math.abs(bytes) >= thresh && u < units.length - 1);
    return bytes.toFixed(1) + ' ' + units[u];
  }

  // Drag and drop handlers
  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    // Only set isDragOver to false if we're leaving the drop zone entirely
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const droppedFiles = Array.from(e.dataTransfer.files);

    if (droppedFiles.length > 0) {
      addFilesToPanelAndUpload(droppedFiles);
    }
  };

  React.useEffect(() => {
    if (!Array.isArray(freshTopicFiles)) return;
    const filtered = freshTopicFiles.filter((file) => !currentTopic?.path.endsWith(file.name));
    setFiles(filtered);
  }, [freshTopicFiles, currentTopic]);

  React.useEffect(() => {
    if (!Array.isArray(externalAddedFiles) || externalAddedFiles.length === 0) return;
    setSelectedFiles((prevSelected) => {
      const merged = [...(prevSelected || []), ...externalAddedFiles.map((file) => file.name)];
      return Array.from(new Set(merged));
    });
  }, [externalAddedFiles]);

  React.useEffect(() => {
    const onPaste = (event) => {
      if (event?.[PASTE_HANDLED_FLAG]) {
        return;
      }

      const items = Array.from(event?.clipboardData?.items || []);
      const imageFiles = items
        .filter((item) => item?.kind === 'file' && String(item?.type || '').startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter(Boolean);

      if (imageFiles.length === 0) {
        return;
      }

      event.preventDefault();
      addFilesToPanelAndUpload(imageFiles);
    };

    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('paste', onPaste);
    };
  }, [courseOps, currentTopic]);

  // Preview the last clicked/added file while it stays selected, else the last selected one.
  const previewName = selectedFiles.includes(lastSelectedName) ? lastSelectedName : selectedFiles[selectedFiles.length - 1] || null;

  return (
    <div className="flex flex-col p-2 w-full">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">Files</h1>
        <div className="flex items-center">
          <button className="mx-1 px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400 disabled:hover:bg-gray-400 text-xs" disabled={selectedFiles.length === 0} onClick={() => onInsertFiles(selectedFiles)}>
            Insert
          </button>
          <button className="mx-1 px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400 disabled:hover:bg-gray-400 text-xs" disabled={selectedFiles.length === 0 || isDownloading} onClick={downloadSelected}>
            {isDownloading ? 'Downloading...' : 'Download'}
          </button>
          <button className="mx-1 px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 disabled:bg-gray-400 disabled:hover:bg-gray-400 text-xs" disabled={selectedFiles.length === 0} onClick={deleteSelected}>
            Delete
          </button>
        </div>
      </div>

      <div className="mt-2 flex min-h-0 flex-1 gap-2">
        <div className={`flex-1 min-w-0 p-1 border rounded overflow-auto transition-colors ${isDragOver ? 'border-blue-500 border-2 border-dashed bg-blue-50' : 'border-gray-300'}`} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
          {isDragOver && (
            <div className="flex items-center justify-center h-32 text-blue-600 font-medium">
              <div className="text-center">
                <div className="text-2xl mb-2">📁</div>
                <div>Drop files here to add them</div>
              </div>
            </div>
          )}

          {files && files.length > 0 && !isDragOver && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
              {files.map((file, idx) => {
                const selected = selectedFiles.includes(file.name);
                return (
                  <button key={file.name + idx} onClick={(e) => handleItemClick(e, idx, file)} className={`text-left px-1 border rounded shadow-sm flex items-center gap-2 hover:border-blue-400 focus:outline-none ${selected ? 'bg-blue-100 border-blue-400' : 'bg-white'}`}>
                    <input type="checkbox" readOnly checked={selected} className="w-4 h-4" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm truncate">{file.name}</div>
                      <div className="text-xs text-gray-500">{`${detectTypeFromName(file.name)} • ${fileSize(file)}`}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {(!files || files.length === 0) && !isDragOver && (
            <div className="flex items-center justify-center h-32 text-gray-500">
              <div className="text-center">
                <div className="text-2xl mb-2">📁</div>
                <div>No files yet</div>
                <div className="text-sm">Drag/drop files or paste an image to add it</div>
              </div>
            </div>
          )}
        </div>
        <FilePreviewPane file={files.find((f) => f.name === previewName) || null} courseOps={courseOps} />
      </div>
    </div>
  );
}

// Side pane beside the file list: previews the most recently selected file, with no extra click.
function FilePreviewPane({ file, courseOps }) {
  const state = useFilePreview(file, courseOps);
  return (
    // A labelled section, not an <aside>: an aside is a "complementary" landmark like the course sidebar.
    <section data-testid="file-preview-pane" aria-label="File preview" className="hidden w-2/5 min-w-48 max-w-md flex-col overflow-hidden rounded border border-gray-300 bg-gray-50 sm:flex">
      {file ? (
        <>
          <div className="truncate border-b border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700" title={file.name}>
            {file.name}
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
            <FilePreviewBody name={file.name} state={state} />
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-gray-500">Select a file to preview it</div>
      )}
    </section>
  );
}
