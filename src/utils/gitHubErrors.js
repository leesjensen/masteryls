// Turns raw GitHub REST failures during course creation into plain-language messages that say what
// probably went wrong and what to do about it. GitHub deliberately answers 404 (not 403) when a token
// can't see or act on a repository, so a bare "404 Not Found" is ambiguous; callers pass what they
// learned from a follow-up probe (`templateVisible`) so the 404 can be narrowed to one cause.

/** Parse a GitHub error body (JSON text or already-parsed) into { message, errors[] }. */
export function parseGitHubErrorBody(body) {
  let parsed = body;
  if (typeof body === 'string') {
    try {
      parsed = JSON.parse(body);
    } catch {
      return { message: body.trim(), errors: [] };
    }
  }
  if (!parsed || typeof parsed !== 'object') return { message: '', errors: [] };
  const errors = Array.isArray(parsed.errors) ? parsed.errors.map((e) => (typeof e === 'string' ? e : e?.message || e?.code || '')).filter(Boolean) : [];
  return { message: String(parsed.message || ''), errors };
}

function allText({ message, errors }) {
  return [message, ...errors].join(' ').toLowerCase();
}

const TOKEN_HELP =
  'A classic token needs the "repo" scope. A fine-grained token must have the target account as its resource owner, with repository "Administration" and "Contents" set to read and write, and access to the template repository.';

/**
 * Explain a failed POST /repos/{template}/generate.
 * @param {object} p
 * @param {number} p.status            HTTP status from GitHub (0 for a network failure).
 * @param {string|object} [p.body]     Response body.
 * @param {string} p.template          "owner/repo" of the template.
 * @param {string} p.target            "owner/repo" of the course repository to create.
 * @param {boolean|null} [p.templateVisible] Result of probing the template with the same token
 *                                     (true = visible, false = 404, null/undefined = unknown).
 * @param {boolean} [p.rateLimited]    True when GitHub's rate-limit headers show the limit is exhausted.
 */
export function describeTemplateGenerateError({ status, body, template, target, templateVisible = null, rateLimited = false }) {
  const parsed = parseGitHubErrorBody(body);
  const text = allText(parsed);
  const targetOwner = String(target || '').split('/')[0];

  if (!status) {
    return `Couldn't reach GitHub to create the course repository. Check your internet connection and try again.`;
  }
  if (status === 401) {
    return `GitHub rejected the token (it may be mistyped, expired, or revoked). Create a new token and try again.`;
  }
  if (status === 403 && (rateLimited || text.includes('rate limit'))) {
    return `GitHub's API rate limit was reached. Wait a few minutes and try again.`;
  }
  if (status === 403 && text.includes('saml')) {
    return `The "${targetOwner}" organization requires single sign-on. On GitHub, open the token's settings, choose "Configure SSO", and authorize it for "${targetOwner}", then try again.`;
  }
  if (status === 403) {
    return `The GitHub token isn't allowed to create repositories in "${targetOwner}". ${TOKEN_HELP}`;
  }
  if (status === 404) {
    if (templateVisible === false) {
      return `The template repository "${template}" wasn't found. Check the source account and template name. If the template is private, the token also needs access to it.`;
    }
    if (templateVisible === true) {
      return `The GitHub token can't create a repository in "${targetOwner}". Check that the account name is correct and that you can create repositories there. ${TOKEN_HELP}`;
    }
    return `GitHub couldn't create "${target}" from "${template}". Either the template doesn't exist (or the token can't see it), or the token can't create repositories in "${targetOwner}". ${TOKEN_HELP}`;
  }
  if (status === 422) {
    if (text.includes('already exists')) {
      return `A repository named "${target}" already exists. Choose a different repository name, or delete the existing one on GitHub.`;
    }
    if (text.includes('template')) {
      return `"${template}" isn't marked as a template repository. On GitHub, open the repository's Settings and check "Template repository", or pick a different template.`;
    }
    const detail = [parsed.message, ...parsed.errors].filter(Boolean).join(': ');
    return `GitHub couldn't create "${target}"${detail ? ` (${detail})` : ''}. Check the repository name and try again.`;
  }
  if (status >= 500) {
    return `GitHub had a temporary problem (error ${status}). Try again in a moment.`;
  }
  return `GitHub couldn't create the course repository (error ${status}${parsed.message ? `: ${parsed.message}` : ''}).`;
}

/**
 * Explain a failed commit (PUT /contents/...) while configuring a newly created course.
 * The catalog entry may already exist at this point, so the message says how to finish up.
 */
export function describeCourseCommitError({ status, target }) {
  const targetOwner = String(target || '').split('/')[0];
  const lead = `The course repository "${target}" was created, but the course definition couldn't be saved to it`;
  if (status === 403 || status === 404) {
    return `${lead}: the GitHub token can't write to it. Give the token "Contents: read and write" access to repositories in "${targetOwner}" (or the "repo" scope for a classic token).`;
  }
  if (status === 401) return `${lead}: GitHub rejected the token. Create a new token and try again.`;
  if (status >= 500) return `${lead}: GitHub had a temporary problem (error ${status}). Try again in a moment.`;
  return `${lead} (error ${status}).`;
}
