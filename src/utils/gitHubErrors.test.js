import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGitHubErrorBody, describeTemplateGenerateError, describeCourseCommitError } from './gitHubErrors.js';

const base = { template: 'tmpl-owner/tmpl', target: 'my-org/cs999' };
const notFound = '{ "message": "Not Found", "documentation_url": "https://docs.github.com/rest", "status": "404" }';

test('parseGitHubErrorBody reads JSON, nested errors, and plain text', () => {
  assert.deepEqual(parseGitHubErrorBody(notFound), { message: 'Not Found', errors: [] });
  assert.deepEqual(parseGitHubErrorBody({ message: 'Validation Failed', errors: [{ message: 'Name already exists on this account' }] }), {
    message: 'Validation Failed',
    errors: ['Name already exists on this account'],
  });
  assert.deepEqual(parseGitHubErrorBody('Bad Gateway'), { message: 'Bad Gateway', errors: [] });
  assert.deepEqual(parseGitHubErrorBody(null), { message: '', errors: [] });
});

test('404 with a missing template names the template', () => {
  const msg = describeTemplateGenerateError({ ...base, status: 404, body: notFound, templateVisible: false });
  assert.match(msg, /template repository "tmpl-owner\/tmpl" wasn't found/);
  assert.doesNotMatch(msg, /404|Not Found|docs\.github/);
});

test('404 with a visible template blames the token on the target account', () => {
  const msg = describeTemplateGenerateError({ ...base, status: 404, body: notFound, templateVisible: true });
  assert.match(msg, /token can't create a repository in "my-org"/);
  assert.match(msg, /"repo" scope/);
});

test('404 with an unknown probe lists both causes', () => {
  const msg = describeTemplateGenerateError({ ...base, status: 404, body: notFound });
  assert.match(msg, /template doesn't exist/);
  assert.match(msg, /can't create repositories in "my-org"/);
});

test('422 distinguishes an existing repository from a non-template source', () => {
  const exists = describeTemplateGenerateError({
    ...base,
    status: 422,
    body: { message: 'Validation Failed', errors: [{ message: 'Name already exists on this account' }] },
  });
  assert.match(exists, /"my-org\/cs999" already exists/);

  const notTemplate = describeTemplateGenerateError({ ...base, status: 422, body: { message: 'tmpl-owner/tmpl is not a template repository' } });
  assert.match(notTemplate, /isn't marked as a template repository/);
});

test('401, 403 variants, 5xx, and network failures get specific guidance', () => {
  assert.match(describeTemplateGenerateError({ ...base, status: 401, body: '{"message":"Bad credentials"}' }), /rejected the token/);
  assert.match(describeTemplateGenerateError({ ...base, status: 403, body: '{"message":"API rate limit exceeded"}' }), /rate limit/);
  assert.match(describeTemplateGenerateError({ ...base, status: 403, body: '{}', rateLimited: true }), /rate limit/);
  assert.match(describeTemplateGenerateError({ ...base, status: 403, body: '{"message":"Resource protected by organization SAML enforcement"}' }), /single sign-on/);
  assert.match(describeTemplateGenerateError({ ...base, status: 403, body: '{"message":"Resource not accessible by personal access token"}' }), /isn't allowed to create repositories in "my-org"/);
  assert.match(describeTemplateGenerateError({ ...base, status: 502, body: 'Bad Gateway' }), /temporary problem \(error 502\)/);
  assert.match(describeTemplateGenerateError({ ...base, status: 0 }), /Couldn't reach GitHub/);
});

test('describeCourseCommitError explains a write-permission failure after the repo was created', () => {
  const msg = describeCourseCommitError({ status: 403, target: 'my-org/cs999' });
  assert.match(msg, /"my-org\/cs999" was created/);
  assert.match(msg, /Contents: read and write/);
});
