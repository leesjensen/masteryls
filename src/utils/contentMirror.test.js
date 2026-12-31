import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMirrorBaseUrl,
  courseContentMirror,
  toMirrorUrl,
  markRepositoryCommitted,
  isRepositoryCommitted,
  resetCommittedRepositories,
  resolveContentReadUrl,
} from './contentMirror.js';

const RAW = 'https://raw.githubusercontent.com/byucsstudent/simple/main/instruction/intro/intro.md';

test('normalizeMirrorBaseUrl trims, drops trailing slashes, and rejects non-http URLs', () => {
  assert.equal(normalizeMirrorBaseUrl(' https://mirror.cs260.click/ '), 'https://mirror.cs260.click');
  assert.equal(normalizeMirrorBaseUrl('https://example.com/content//'), 'https://example.com/content');
  assert.equal(normalizeMirrorBaseUrl(''), '');
  assert.equal(normalizeMirrorBaseUrl(null), '');
  assert.equal(normalizeMirrorBaseUrl('mirror.cs260.click'), '');
  assert.equal(normalizeMirrorBaseUrl('ftp://mirror.cs260.click'), '');
  assert.equal(normalizeMirrorBaseUrl('https://mirror.cs260.click/?x=1'), '');
});

test('courseContentMirror reads settings.contentMirror', () => {
  assert.equal(courseContentMirror({ settings: { contentMirror: 'https://mirror.cs260.click/' } }), 'https://mirror.cs260.click');
  assert.equal(courseContentMirror({ settings: {} }), '');
  assert.equal(courseContentMirror(null), '');
});

test('toMirrorUrl maps owner/repo/path and drops the ref', () => {
  assert.equal(toMirrorUrl(RAW, 'https://mirror.cs260.click'), 'https://mirror.cs260.click/byucsstudent/simple/instruction/intro/intro.md');
  const shaUrl = 'https://raw.githubusercontent.com/byucsstudent/simple/0123456789abcdef0123456789abcdef01234567/course.json';
  assert.equal(toMirrorUrl(shaUrl, 'https://mirror.cs260.click/base/'), 'https://mirror.cs260.click/base/byucsstudent/simple/course.json');
});

test('toMirrorUrl leaves non-GitHub URLs and unset mirrors alone', () => {
  assert.equal(toMirrorUrl('https://example.com/a.md', 'https://mirror.cs260.click'), 'https://example.com/a.md');
  assert.equal(toMirrorUrl(RAW, ''), RAW);
  assert.equal(toMirrorUrl('not a url', 'https://mirror.cs260.click'), 'not a url');
});

test('resolveContentReadUrl prefers the mirror, else the GitHub resolver', async () => {
  resetCommittedRepositories();
  const resolveGitHub = async (url) => `${url}#github`;
  assert.equal(await resolveContentReadUrl(RAW, 'https://mirror.cs260.click', resolveGitHub), 'https://mirror.cs260.click/byucsstudent/simple/instruction/intro/intro.md');
  assert.equal(await resolveContentReadUrl(RAW, '', resolveGitHub), `${RAW}#github`);
  assert.equal(await resolveContentReadUrl('https://example.com/a.md', 'https://mirror.cs260.click', resolveGitHub), 'https://example.com/a.md#github');
});

test('after a commit this session, reads for that repository go back to GitHub', async () => {
  resetCommittedRepositories();
  const resolveGitHub = async (url) => `${url}#github`;
  markRepositoryCommitted('https://raw.githubusercontent.com/ByuCSStudent/Simple/main');
  assert.equal(isRepositoryCommitted(RAW), true);
  assert.equal(await resolveContentReadUrl(RAW, 'https://mirror.cs260.click', resolveGitHub), `${RAW}#github`);
  const other = 'https://raw.githubusercontent.com/devops329/devops/main/course.json';
  assert.equal(await resolveContentReadUrl(other, 'https://mirror.cs260.click', resolveGitHub), 'https://mirror.cs260.click/devops329/devops/course.json');
  resetCommittedRepositories();
});
