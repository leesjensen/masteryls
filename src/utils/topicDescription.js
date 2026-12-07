// Pure helpers for the course Settings → Repair "Summarize topic descriptions" action, which replaces
// each topic's course.json `description` with an AI-generated one-paragraph summary of its content.

import { topicContentForAi } from './interactionMeta.js';

// Topic types whose markdown is not instructional prose (embeds/video have no markdown; schedule,
// dra, and interview topics hold structured definitions rather than content to summarize). Exam
// topics are skipped because their description is shown to learners as the exam's introduction.
const NON_SUMMARIZABLE_TYPES = new Set(['embedded', 'video', 'schedule', 'dra', 'interview', 'exam']);

export const MIN_SUMMARIZABLE_CHARS = 40;
export const MAX_DESCRIPTION_CHARS = 2000;

/**
 * Whether a topic is a candidate for summarization. Stub topics are skipped deliberately: a stub's
 * description is the prompt used to generate its content, so overwriting it would lose that prompt.
 */
export function isTopicSummarizable(topic) {
  if (!topic?.id || !topic?.path) return false;
  if (topic.state === 'stub') return false;
  return !NON_SUMMARIZABLE_TYPES.has(String(topic.type || 'instruction').toLowerCase());
}

/** The topic prose to summarize, or '' when there is too little to summarize meaningfully. */
export function summarizableTopicText(markdown) {
  const text = topicContentForAi(markdown);
  return text.replace(/\s+/g, ' ').trim().length >= MIN_SUMMARIZABLE_CHARS ? text : '';
}

/**
 * Normalizes an AI summary into a single plain-text paragraph: drops a code-fence wrapper, a leading
 * heading or "Summary:" label, surrounding quotes, and markdown emphasis, and collapses whitespace.
 */
export function normalizeTopicDescription(text) {
  let value = String(text ?? '').trim();
  value = value.replace(/^```[a-z]*\s*\n?([\s\S]*?)\n?```$/i, '$1').trim();
  value = value.replace(/^#{1,6}\s+[^\n]*\n+/, '');
  // Strip emphasis before the label so a bolded "**Summary:**" label is recognized too.
  value = value.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, '$1$2');
  value = value.replace(/^(summary|description)\s*:\s*/i, '');
  value = value.replace(/`([^`]+)`/g, '$1');
  value = value.replace(/\s+/g, ' ').trim();
  value = value.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (value.length > MAX_DESCRIPTION_CHARS) {
    const clipped = value.slice(0, MAX_DESCRIPTION_CHARS);
    const lastSentence = clipped.lastIndexOf('. ');
    value = lastSentence > MAX_DESCRIPTION_CHARS / 2 ? clipped.slice(0, lastSentence + 1) : `${clipped.trimEnd()}…`;
  }
  return value;
}
