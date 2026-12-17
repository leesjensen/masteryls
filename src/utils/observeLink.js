// The Observe affordance on staff review surfaces is a real link, so a right-click / modifier-click
// can open it in a new tab. A plain click starts observing in place (no reload); a new tab loads
// the topic URL with `?observe=<learnerId>`, and the classroom starts the observe session from it
// (staff only) and then drops the parameter.
export const OBSERVE_PARAM = 'observe';

export function observeHref({ courseId, topicId, learnerId }) {
  if (!courseId || !learnerId) return null;
  const path = topicId ? `/course/${courseId}/topic/${topicId}` : `/course/${courseId}`;
  return `${path}?${OBSERVE_PARAM}=${encodeURIComponent(learnerId)}`;
}

// The learner id requested by `?observe=`, or null.
export function readObserveParam(search) {
  const value = new URLSearchParams(search || '').get(OBSERVE_PARAM);
  return value ? value.trim() || null : null;
}
