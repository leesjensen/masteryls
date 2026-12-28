// Decides how the editor's Files panel previews a topic file, from its name (and MIME type when the
// file was just added locally). Pure so the rules are unit-tested.

const EXTENSION_KINDS = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'],
  html: ['html', 'htm'],
  pdf: ['pdf'],
  audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac'],
  video: ['mp4', 'webm', 'ogv', 'mov', 'm4v'],
  text: ['md', 'markdown', 'txt', 'text', 'csv', 'tsv', 'json', 'yaml', 'yml', 'xml', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'css', 'scss', 'less', 'py', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'sh', 'bash', 'zsh', 'sql', 'toml', 'ini', 'cfg', 'conf', 'env', 'gitignore', 'log', 'kt', 'swift', 'r', 'lua', 'pl', 'dockerfile', 'makefile'],
};

// Text files larger than this are cut in the preview (the full file is still downloadable).
export const TEXT_PREVIEW_MAX_CHARS = 200_000;

export function fileExtension(name) {
  const base = String(name || '')
    .split('/')
    .pop()
    .toLowerCase();
  if (!base) return '';
  if (!base.includes('.')) return base; // Dockerfile, Makefile
  return base.split('.').pop();
}

/**
 * 'image' | 'html' | 'pdf' | 'audio' | 'video' | 'text' | 'none'
 * The extension decides; a local file's MIME type fills in when the extension is unknown.
 */
export function previewKindForFile(name, mimeType = '') {
  const ext = fileExtension(name);
  for (const [kind, extensions] of Object.entries(EXTENSION_KINDS)) {
    if (extensions.includes(ext)) return kind;
  }
  const mime = String(mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'text/html') return 'html';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('text/') || mime === 'application/json') return 'text';
  return 'none';
}

// The MIME type to give a downloaded blob so the browser displays it (GitHub's raw download is
// served as a generic type, which an <img>/<iframe> won't render, especially SVG and PDF).
export function previewMimeType(name, kind = previewKindForFile(name)) {
  const ext = fileExtension(name);
  if (kind === 'image') return ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  if (kind === 'pdf') return 'application/pdf';
  if (kind === 'audio') return ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`;
  if (kind === 'video') return ext === 'mov' ? 'video/quicktime' : `video/${ext === 'ogv' ? 'ogg' : ext}`;
  if (kind === 'html') return 'text/html';
  return 'text/plain';
}

// Cuts long text for display and reports whether it was cut.
export function clampPreviewText(text, maxChars = TEXT_PREVIEW_MAX_CHARS) {
  const value = String(text ?? '');
  if (value.length <= maxChars) return { text: value, truncated: false };
  return { text: value.slice(0, maxChars), truncated: true };
}
