import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyVideoLink, isVideoLink } from './videoLinks.js';

test('classifyVideoLink recognizes YouTube in its various hosts', () => {
  assert.equal(classifyVideoLink('https://www.youtube.com/watch?v=abc123'), 'youtube');
  assert.equal(classifyVideoLink('https://youtube.com/watch?v=abc'), 'youtube');
  assert.equal(classifyVideoLink('https://m.youtube.com/watch?v=abc'), 'youtube');
  assert.equal(classifyVideoLink('https://youtu.be/abc123'), 'youtube');
  assert.equal(classifyVideoLink('https://www.youtube-nocookie.com/embed/abc'), 'youtube');
});

test('classifyVideoLink recognizes institution-hosted Panopto and Vimeo/Stream', () => {
  assert.equal(classifyVideoLink('https://byu.hosted.panopto.com/Panopto/Pages/Viewer.aspx?id=363561fc-a6f6-49ad-8d10-b19a0149fe26'), 'panopto');
  assert.equal(classifyVideoLink('https://vimeo.com/123456789'), 'vimeo');
  assert.equal(classifyVideoLink('https://player.vimeo.com/video/123'), 'vimeo');
  assert.equal(classifyVideoLink('https://web.microsoftstream.com/video/abc'), 'stream');
});

test('classifyVideoLink returns null for non-video, relative, and non-http links', () => {
  assert.equal(classifyVideoLink('https://example.com/notes.pdf'), null);
  assert.equal(classifyVideoLink('https://github.com/org/repo'), null);
  assert.equal(classifyVideoLink('/course/123/topic/456'), null); // relative app link
  assert.equal(classifyVideoLink('#section'), null);
  assert.equal(classifyVideoLink('mailto:someone@example.com'), null);
  assert.equal(classifyVideoLink('javascript:alert(1)'), null);
  assert.equal(classifyVideoLink(''), null);
  assert.equal(classifyVideoLink(undefined), null);
});

test('classifyVideoLink is not fooled by lookalike hostnames', () => {
  assert.equal(classifyVideoLink('https://notyoutube.com/watch'), null);
  assert.equal(classifyVideoLink('https://panopto.com.evil.example/x'), null);
  assert.equal(classifyVideoLink('https://youtube.com.evil.example/x'), null);
});

test('isVideoLink mirrors classifyVideoLink', () => {
  assert.equal(isVideoLink('https://youtu.be/abc'), true);
  assert.equal(isVideoLink('https://example.com'), false);
});
