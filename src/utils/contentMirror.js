// Per-course content mirror. A course may name a mirror server in its catalog
// `settings.contentMirror` (e.g. "https://mirror.cs260.click"). The mirror serves the latest copy
// of the course repository at `<mirror>/<owner>/<repository>/<path>` (see install/repo-mirror),
// so when one is set, content READS go to the mirror instead of raw.githubusercontent.com.
// Edits still go to the GitHub API; canonical topic paths stay GitHub raw URLs.

const RAW_GITHUB_HOST = 'raw.githubusercontent.com';

// Returns the mirror base URL without a trailing slash, or '' when unset or not an http(s) URL.
export function normalizeMirrorBaseUrl(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (url.search || url.hash) return '';
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

// The mirror base URL configured for a course (or catalog entry), or ''.
export function courseContentMirror(courseOrCatalogEntry) {
  return normalizeMirrorBaseUrl(courseOrCatalogEntry?.settings?.contentMirror);
}

// Maps https://raw.githubusercontent.com/<owner>/<repo>/<ref>/<path> to <mirror>/<owner>/<repo>/<path>.
// The ref (branch or commit sha) is dropped: the mirror always holds the latest version.
// Any other URL is returned unchanged.
export function toMirrorUrl(rawUrl, mirrorBaseUrl) {
  const base = normalizeMirrorBaseUrl(mirrorBaseUrl);
  if (!base) return rawUrl;
  try {
    const url = new URL(String(rawUrl || ''));
    if (url.hostname !== RAW_GITHUB_HOST) return rawUrl;
    const [owner, repository, ref, ...pathParts] = url.pathname.split('/').filter(Boolean);
    if (!owner || !repository || !ref) return rawUrl;
    const path = pathParts.join('/');
    return `${base}/${owner}/${repository}${path ? `/${path}` : ''}${url.search}${url.hash}`;
  } catch {
    return rawUrl;
  }
}

// Repositories this browser session has committed to. The mirror only refreshes on its own
// schedule, so after an author saves, reads for that repository go back to GitHub (pinned to the
// new commit) for the rest of the session; otherwise the author would see their old content.
const committedRepositories = new Set();

function repositoryKey(rawUrl) {
  try {
    const url = new URL(String(rawUrl || ''));
    if (url.hostname !== RAW_GITHUB_HOST) return null;
    const [owner, repository] = url.pathname.split('/').filter(Boolean);
    return owner && repository ? `${owner}/${repository}`.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function markRepositoryCommitted(rawUrl) {
  const key = repositoryKey(rawUrl);
  if (key) committedRepositories.add(key);
}

export function isRepositoryCommitted(rawUrl) {
  const key = repositoryKey(rawUrl);
  return Boolean(key && committedRepositories.has(key));
}

// For tests.
export function resetCommittedRepositories() {
  committedRepositories.clear();
}

// The URL to read a raw GitHub file from: the mirror when the course has one (and this session
// hasn't committed to the repository), else the result of `resolveGitHub` (the snapshot-pinned
// GitHub URL).
export async function resolveContentReadUrl(rawUrl, mirrorBaseUrl, resolveGitHub) {
  const base = normalizeMirrorBaseUrl(mirrorBaseUrl);
  if (base && !isRepositoryCommitted(rawUrl)) {
    const mirrored = toMirrorUrl(rawUrl, base);
    if (mirrored !== rawUrl) return mirrored;
  }
  return resolveGitHub ? resolveGitHub(rawUrl) : rawUrl;
}
