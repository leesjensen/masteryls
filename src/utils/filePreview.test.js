import test from 'node:test';
import assert from 'node:assert/strict';
import { previewKindForFile, previewMimeType, clampPreviewText, fileExtension } from './filePreview.js';

test('preview kind follows the file extension', () => {
  const cases = {
    'diagram.png': 'image',
    'Photo.JPG': 'image',
    'logo.svg': 'image',
    'page.html': 'html',
    'slides.pdf': 'pdf',
    'clip.mp3': 'audio',
    'demo.mp4': 'video',
    'notes.md': 'text',
    'app.jsx': 'text',
    'data.json': 'text',
    'styles.css': 'text',
    Dockerfile: 'text',
    'archive.zip': 'none',
    'model.bin': 'none',
    '': 'none',
  };
  for (const [name, kind] of Object.entries(cases)) assert.equal(previewKindForFile(name), kind, name);
});

test('a local file with an unknown extension falls back to its MIME type', () => {
  assert.equal(previewKindForFile('pasted', 'image/png'), 'image');
  assert.equal(previewKindForFile('readme', 'text/plain'), 'text');
  assert.equal(previewKindForFile('archive.zip', 'application/zip'), 'none');
  // The extension wins when it is known.
  assert.equal(previewKindForFile('notes.md', 'application/octet-stream'), 'text');
});

test('blobs get a MIME type the browser will display', () => {
  assert.equal(previewMimeType('logo.svg'), 'image/svg+xml');
  assert.equal(previewMimeType('photo.jpg'), 'image/jpeg');
  assert.equal(previewMimeType('slides.pdf'), 'application/pdf');
  assert.equal(previewMimeType('clip.mp3'), 'audio/mpeg');
  assert.equal(previewMimeType('demo.mov'), 'video/quicktime');
});

test('long text is cut for the preview and flagged', () => {
  assert.deepEqual(clampPreviewText('short', 10), { text: 'short', truncated: false });
  assert.deepEqual(clampPreviewText('0123456789abc', 10), { text: '0123456789', truncated: true });
  assert.equal(fileExtension('dir/a.tar.GZ'), 'gz');
});
