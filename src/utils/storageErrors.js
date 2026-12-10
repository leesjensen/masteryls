// Supabase Storage reports a missing object as an error (StorageApiError, HTTP 400 with
// statusCode "404" and message "Object not found"). Callers that treat "missing" as "empty"
// must not treat every other failure the same way, or a transient error looks like no data.
export function isStorageNotFound(error) {
  if (!error) return false;
  if (String(error.statusCode) === '404' || error.status === 404) return true;
  return /not[\s_-]?found/i.test(String(error.message || error.error || ''));
}
