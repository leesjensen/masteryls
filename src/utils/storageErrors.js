// Supabase Storage reports a missing object as an error (StorageApiError, HTTP 400 with
// statusCode "404" and message "Object not found"). Callers that treat "missing" as "empty"
// must not treat every other failure the same way, or a transient error looks like no data.
export function isStorageNotFound(error) {
  if (!error) return false;
  if (String(error.statusCode) === '404' || error.status === 404) return true;
  return /not[\s_-]?found/i.test(String(error.message || error.error || ''));
}

// Whether a Storage failure is worth retrying: the request never reached the server (supabase-js
// reports a failed fetch as StorageUnknownError, e.g. "NetworkError when attempting to fetch
// resource." / "Failed to fetch" / "Load failed"), or the server was briefly unavailable
// (408/429/5xx). Permission, auth, and validation errors (other 4xx) are not retried. Accepts the
// Supabase error itself or an Error that carries it as `cause`.
export function isTransientStorageError(error) {
  if (!error) return false;
  const source = error.cause && typeof error.cause === 'object' ? error.cause : error;
  const status = Number(source.status) || Number(source.statusCode) || 0;
  if (status === 408 || status === 429 || status >= 500) return true;
  if (status >= 400) return false;
  if (source.name === 'StorageUnknownError' || source.name === 'TypeError') return true;
  return /network|failed to fetch|load failed|timed? ?out|connection/i.test(String(source.message || error.message || ''));
}
