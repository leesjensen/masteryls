// Shared, pure builders for the course/topic context block that AI prompts include, so every
// generator (editor tools, interaction feedback/grading, teaching, topic/exam generation) gives the
// model the same consistently-delimited picture of the course, the audience, and the surrounding
// topic content. Keep prompt-context formatting here rather than re-deriving it per prompt.

import { topicContentForAi, extractInteractionMetas } from './interactionMeta.js';

export const DEFAULT_AUDIENCE_LEVEL = 'University student';

// Suggestions offered in the course Settings audience-level field (free text is also allowed).
export const AUDIENCE_LEVEL_SUGGESTIONS = ['Middle school student', 'High school student', 'University student', 'Graduate student', 'Professional', 'General audience'];

// Caps keep a long topic from crowding out the rest of a prompt. The topic text that sits closest to
// an interaction (its tail) is the most relevant, so clamping keeps the END of the text.
export const MAX_TOPIC_CONTEXT_CHARS = 30000;
export const MAX_PREVIOUS_FEEDBACK_CHARS = 2000;
export const MAX_CURSOR_BEFORE_CHARS = 2000;
export const MAX_CURSOR_AFTER_CHARS = 800;

/** The course's audience level (catalog `settings.audienceLevel`), defaulting to "University student". */
export function resolveAudienceLevel(courseOrSettings) {
  const settings = courseOrSettings?.settings ?? courseOrSettings;
  const value = typeof settings?.audienceLevel === 'string' ? settings.audienceLevel.trim() : '';
  return value || DEFAULT_AUDIENCE_LEVEL;
}

// Characters of a fetched target page (URL interactions) sent to the model — matches the urlvalidator
// edge function's MAX_MAX_CHARS. It cuts longer pages and reports `truncated`; deployments that
// predate that field cap at LEGACY_URL_CONTENT_MAX_CHARS and don't report it.
export const URL_CONTENT_MAX_CHARS = 100000;
export const LEGACY_URL_CONTENT_MAX_CHARS = 50000;

/**
 * Prompt guidance for when the model is shown only part of a learner's submission (a page cut to the
 * character budget, repository files left out for size, …). Without it the model reports anything
 * past the cut as "missing" and lowers the score for it. Returns '' when nothing was omitted.
 *
 * @param {{ what: string, reviewed: string, omitted: string }} parts — e.g. what: 'target page',
 *   reviewed: 'the first 50,000 of 83,412 characters', omitted: 'the remaining 33,412 characters'.
 */
export function partialSubmissionNotice({ what, reviewed, omitted, tellLearner = true } = {}) {
  if (!what || !reviewed) return '';
  const learnerRule = tellLearner
    ? `- Tell the learner briefly (one sentence) that only part of their submission could be reviewed because of its size, and name what wasn't reviewed if you can.`
    : `- Do not mention that the submission was only partly reviewed — a note saying so is added to your feedback automatically.`;
  return `IMPORTANT — partial submission: the ${what} was too large to review in full. You were given only ${reviewed}${omitted ? `; ${omitted} were not provided` : ''}.
- Evaluate only the content you were given.
- Do NOT report an expected section, item, or feature as missing, and do not lower the score for it, if it could plausibly be in the part you were not given. Score the criteria you can assess and treat the rest as not reviewed.
${learnerRule}`;
}

/**
 * The fixed learner-facing note appended to AI feedback when only part of a submission was reviewed
 * (so the learner, overseers, and gradebook comment all see it regardless of what the model wrote).
 */
export function partialReviewNote({ reviewedChars, totalChars } = {}) {
  const reviewed = Number(reviewedChars) || 0;
  const total = Number(totalChars) || 0;
  const fmt = (n) => n.toLocaleString('en-US');
  const extent = total > reviewed && reviewed > 0 ? `only the first ${fmt(reviewed)} of its ${fmt(total)} characters were reviewed` : reviewed > 0 ? `only the first ${fmt(reviewed)} characters were reviewed` : 'only part of it was reviewed';
  return `> **Note:** Your submission is longer than MasteryLS can review at once, so ${extent}. Anything after that point wasn't evaluated.`;
}

/** Whether a urlvalidator response was cut, inferring it for deployments that predate `truncated`. */
export function urlExcerptWasTruncated(fetched, requestedMaxChars = URL_CONTENT_MAX_CHARS) {
  if (typeof fetched?.truncated === 'boolean') return fetched.truncated;
  const legacyCap = Math.min(requestedMaxChars, LEGACY_URL_CONTENT_MAX_CHARS);
  return String(fetched?.contentExcerpt || '').length >= legacyCap;
}

/** Keeps the last `max` characters of text, marking that earlier text was omitted. */
export function clampTail(text, max) {
  const source = String(text ?? '');
  if (!max || source.length <= max) return source;
  return `…(earlier content omitted)\n${source.slice(source.length - max)}`;
}

/** Keeps the first `max` characters of text, marking that later text was omitted. */
export function clampHead(text, max) {
  const source = String(text ?? '');
  if (!max || source.length <= max) return source;
  return `${source.slice(0, max)}\n…(later content omitted)`;
}

function clean(value) {
  return String(value ?? '').trim();
}

function block(label, description, text) {
  return `${label}${description ? ` — ${description}` : ''}:\n[START OF ${label.toUpperCase()}]\n${text}\n[END OF ${label.toUpperCase()}]`;
}

/**
 * Course-level context shared by every request. Pass a course object (title/description/settings and
 * optionally moduleFromTopic) or explicit fields.
 */
export function buildCourseAiContext(course, topic = null) {
  const module = topic && typeof course?.moduleFromTopic === 'function' ? course.moduleFromTopic(topic) : null;
  return {
    courseTitle: clean(course?.title),
    courseDescription: clean(course?.description),
    audienceLevel: resolveAudienceLevel(course),
    moduleTitle: clean(module?.title),
    topicTitle: clean(topic?.title),
    topicDescription: clean(topic?.description),
  };
}

/**
 * Context for an AI call made on behalf of a learner's interaction: the course, the topic, the topic
 * instruction that precedes the interaction, and the learner's previous attempt (if any).
 */
export function buildInteractionAiContext({ course, topic, precedingContent = '', previousProgress = null } = {}) {
  const rawScore = previousProgress?.percentCorrect;
  // -1 is the "ungraded" sentinel some interactions record; treat it (and non-numbers) as no score.
  const previousScore = typeof rawScore === 'number' && Number.isFinite(rawScore) && rawScore >= 0 ? rawScore : null;
  return {
    ...buildCourseAiContext(course, topic),
    topicInstruction: clean(precedingContent),
    previousScore,
    previousFeedback: clean(previousProgress?.feedback),
  };
}

function hasPreviousScore(ctx) {
  return typeof ctx?.previousScore === 'number' && Number.isFinite(ctx.previousScore);
}

function hasPreviousAttempt(ctx) {
  return Boolean(ctx?.previousFeedback) || hasPreviousScore(ctx);
}

/** Formats the course/audience header lines. */
export function formatCourseContext(ctx = {}) {
  const lines = [];
  if (ctx.courseTitle) lines.push(`Course: ${ctx.courseTitle}`);
  if (ctx.courseDescription) lines.push(`Course description: ${ctx.courseDescription}`);
  lines.push(`Audience level: ${ctx.audienceLevel || DEFAULT_AUDIENCE_LEVEL}`);
  if (ctx.moduleTitle) lines.push(`Module: ${ctx.moduleTitle}`);
  if (ctx.topicTitle) lines.push(`Topic title: ${ctx.topicTitle}`);
  if (ctx.topicDescription) lines.push(`Topic description: ${ctx.topicDescription}`);
  return lines.join('\n');
}

/** Formats the learner's previous attempt (score + feedback), or '' when there is none. */
export function formatPreviousAttempt(ctx = {}) {
  if (!hasPreviousAttempt(ctx)) return '';
  const score = hasPreviousScore(ctx) ? `Previous score: ${ctx.previousScore}%\n` : '';
  return `${score}${block('Previous feedback', 'the feedback the learner received on their previous attempt at this activity', clampHead(ctx.previousFeedback || '(none)', MAX_PREVIOUS_FEEDBACK_CHARS))}`;
}

/**
 * Formats an interaction context (see buildInteractionAiContext) into a prompt section.
 * `includeTopicInstruction: false` omits the topic prose (for prompts that already carry it).
 */
export function formatInteractionContext(ctx = {}, { includeTopicInstruction = true, includePreviousAttempt = true } = {}) {
  const parts = [formatCourseContext(ctx)];
  if (includeTopicInstruction && ctx.topicInstruction) {
    parts.push(block('Topic instruction', 'the course content the learner studied before this activity. Treat it as the authoritative source for what is correct', clampTail(ctx.topicInstruction, MAX_TOPIC_CONTEXT_CHARS)));
  }
  if (includePreviousAttempt) {
    const previous = formatPreviousAttempt(ctx);
    if (previous) parts.push(previous);
  }
  return parts.join('\n\n');
}

/** Requirement bullets that go with an interaction context. */
export function interactionContextRequirements(ctx = {}) {
  const lines = [`- Pitch the vocabulary and depth of the response to the audience level (${ctx.audienceLevel || DEFAULT_AUDIENCE_LEVEL})`];
  if (ctx.topicInstruction) {
    lines.push('- Where it helps, point the learner back to the relevant part of the topic instruction');
  }
  if (hasPreviousAttempt(ctx)) {
    lines.push('- This is a resubmission: briefly note what improved since the previous attempt and what still needs work');
  }
  return lines.join('\n');
}

/** Returns the line/char offset context around a cursor position in markdown. */
export function cursorContext(markdown, offset) {
  const source = String(markdown ?? '');
  const position = Math.max(0, Math.min(Number.isFinite(offset) ? offset : source.length, source.length));
  const before = source.slice(0, position);
  const after = source.slice(position);

  // Nearest heading above the cursor, ignoring lines inside fenced code blocks.
  let heading = '';
  let inFence = false;
  for (const line of before.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (match) heading = match[2].trim();
    }
  }

  return {
    heading,
    before: clampTail(topicContentForAi(before), MAX_CURSOR_BEFORE_CHARS),
    after: clampHead(topicContentForAi(after), MAX_CURSOR_AFTER_CHARS),
  };
}

/** Lists the topic's level 1-3 headings (outside code fences). */
export function topicHeadingOutline(markdown) {
  const headings = [];
  let inFence = false;
  for (const line of String(markdown ?? '').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
    if (match) headings.push(`${'  '.repeat(match[1].length - 1)}- ${match[2].trim()}`);
  }
  return headings.join('\n');
}

/** Summarizes the interactions already in a topic (title + first line of the question). */
export function summarizeTopicInteractions(markdown) {
  const regex = /```masteryls\s*\n?([\s\S]*?)```/g;
  const summaries = [];
  let match;
  const source = String(markdown ?? '');
  const metas = extractInteractionMetas(source);
  let index = 0;
  while ((match = regex.exec(source)) !== null) {
    const meta = metas[index++] || {};
    const body = match[1].replace(/^\{[\s\S]*?\}(?:\n|$)/, '').trim();
    const firstLine = body.split('\n').find((line) => line.trim()) || '';
    const label = [meta.title, meta.type ? `(${meta.type})` : ''].filter(Boolean).join(' ');
    summaries.push(`- ${label || 'Interaction'}${firstLine ? `: ${firstLine.trim()}` : ''}`);
  }
  return summaries.join('\n');
}

/**
 * Context for the topic editor's AI insert tools (prompt response, section, quiz): the course, the
 * current topic markdown, its outline, its existing interactions, and what surrounds the cursor.
 */
export function buildEditorAiContext({ course, topic, markdown = '', cursorOffset } = {}) {
  return {
    ...buildCourseAiContext(course, topic),
    topicMarkdown: topicContentForAi(markdown),
    outline: topicHeadingOutline(markdown),
    interactions: summarizeTopicInteractions(markdown),
    cursor: cursorContext(markdown, cursorOffset),
  };
}

/** Formats an editor context (see buildEditorAiContext) into a prompt section. */
export function formatEditorContext(ctx = {}) {
  const parts = [formatCourseContext(ctx)];
  if (ctx.outline) parts.push(block('Topic outline', 'the headings already in the topic', ctx.outline));
  if (ctx.topicMarkdown) parts.push(block('Topic content', 'the current topic markdown, for context, voice, and to avoid repeating what it already covers', clampTail(ctx.topicMarkdown, MAX_TOPIC_CONTEXT_CHARS)));
  if (ctx.interactions) parts.push(block('Existing interactions', 'questions already in the topic; do not duplicate them', ctx.interactions));
  const cursor = ctx.cursor || {};
  if (cursor.heading || cursor.before || cursor.after) {
    const insertion = [cursor.heading ? `Section at the insertion point: ${cursor.heading}` : '', cursor.before ? block('Text before the insertion point', '', cursor.before) : '', cursor.after ? block('Text after the insertion point', '', cursor.after) : ''].filter(Boolean).join('\n');
    parts.push(`The generated content will be inserted at the editor's cursor.\n${insertion}`);
  }
  return parts.join('\n\n');
}

/** Requirement bullets that go with an editor context. */
export function editorContextRequirements(ctx = {}) {
  return [`- Write for the audience level (${ctx.audienceLevel || DEFAULT_AUDIENCE_LEVEL})`, "- Match the voice and formatting of the existing topic content", '- Fit naturally at the insertion point and do not repeat material the topic already covers'].join('\n');
}

export const MAX_CURRENT_HTML_CHARS = 40000;

/** Builds the learner-facing prompt-interaction request: the author's instructions + topic context + the learner's prompt. */
export function buildPromptInteractionRequest({ prompt = '', question = '', context = null } = {}) {
  const sections = ['Limit the response to 100 words or less'];
  if (context) {
    sections.push(`You are responding to a learner's prompt in a course activity. Use this context to keep the response relevant and accurate:\n${formatInteractionContext(context, { includePreviousAttempt: false })}`);
    sections.push(`Pitch the response to the audience level (${context.audienceLevel || DEFAULT_AUDIENCE_LEVEL}).`);
  }
  if (clean(question)) {
    sections.push(block('Activity instructions', 'what the course asked the learner to do', clean(question)));
  }
  sections.push(context || clean(question) ? block('Learner prompt', '', prompt) : String(prompt ?? ''));
  return sections.join('\n\n');
}

/** Builds the AI web page generation request, including the activity directions and the learner's current page to revise. */
export function buildAiWebPageGenerationRequest({ prompt = '', directions = '', gradingCriteria = '', currentHtml = '', context = null } = {}) {
  const hasCurrent = Boolean(clean(currentHtml));
  const parts = ['Create a complete, standalone HTML web page for a learner submission.'];
  if (context) parts.push(formatInteractionContext(context, { includePreviousAttempt: false }));
  if (clean(directions)) parts.push(block('Activity directions', 'what the course asked the learner to build', clean(directions)));
  if (clean(gradingCriteria)) parts.push(block('Grading criteria', 'how the page will be evaluated', clean(gradingCriteria)));
  if (hasCurrent) parts.push(block('Current HTML', "the learner's current page", clampHead(currentHtml, MAX_CURRENT_HTML_CHARS)));
  parts.push(`Learner prompt:\n${prompt}`);
  const requirements = [
    '- Return only HTML. Do not include markdown code fences or explanatory commentary.',
    '- Include all CSS and JavaScript inline in the document.',
    '- The page must be valid HTML and fit responsively inside an iframe viewport.',
    '- Use accessible semantic markup and readable text.',
    '- Do not use external network resources, remote scripts, remote stylesheets, or tracking.',
    '- If images are needed, use inline SVG, CSS, or simple placeholders.',
  ];
  if (hasCurrent) requirements.push('- Revise the current HTML according to the learner prompt rather than starting over, unless the prompt asks for a new page.');
  if (clean(directions) || clean(gradingCriteria)) requirements.push('- Follow the learner prompt, staying consistent with the activity directions.');
  return `${parts.join('\n\n')}\n\nRequirements:\n${requirements.join('\n')}\n`;
}

/** The optional context fields the githubgrade edge function accepts. */
export function githubGradeContextFields(context) {
  if (!context) return {};
  const fields = {
    courseTitle: context.courseTitle || undefined,
    audienceLevel: context.audienceLevel || undefined,
    topicTitle: context.topicTitle || undefined,
    topicInstruction: context.topicInstruction ? clampTail(context.topicInstruction, MAX_TOPIC_CONTEXT_CHARS) : undefined,
    previousScore: hasPreviousScore(context) ? context.previousScore : undefined,
    previousFeedback: context.previousFeedback ? clampHead(context.previousFeedback, MAX_PREVIOUS_FEEDBACK_CHARS) : undefined,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}
