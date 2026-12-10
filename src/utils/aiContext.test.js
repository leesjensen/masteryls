import test from 'node:test';
import assert from 'node:assert/strict';
import {
  partialSubmissionNotice,
  partialReviewNote,
  urlExcerptWasTruncated,
  DEFAULT_AUDIENCE_LEVEL,
  resolveAudienceLevel,
  clampTail,
  clampHead,
  buildCourseAiContext,
  buildInteractionAiContext,
  formatInteractionContext,
  formatPreviousAttempt,
  interactionContextRequirements,
  cursorContext,
  topicHeadingOutline,
  summarizeTopicInteractions,
  buildEditorAiContext,
  formatEditorContext,
  buildPromptInteractionRequest,
  buildAiWebPageGenerationRequest,
  githubGradeContextFields,
} from './aiContext.js';

const course = {
  title: 'CS 260',
  description: 'Web programming',
  settings: { audienceLevel: '  High school student ' },
  moduleFromTopic: (topic) => (topic?.id === 't1' ? { title: 'Module A' } : null),
};
const topic = { id: 't1', title: 'Closures', description: 'Functions that capture scope' };

test('resolveAudienceLevel defaults to University student and trims stored values', () => {
  assert.equal(DEFAULT_AUDIENCE_LEVEL, 'University student');
  assert.equal(resolveAudienceLevel(null), 'University student');
  assert.equal(resolveAudienceLevel({ settings: {} }), 'University student');
  assert.equal(resolveAudienceLevel({ settings: { audienceLevel: '   ' } }), 'University student');
  assert.equal(resolveAudienceLevel(course), 'High school student');
  assert.equal(resolveAudienceLevel({ audienceLevel: 'Professional' }), 'Professional');
});

test('clampTail keeps the end and clampHead keeps the start', () => {
  assert.equal(clampTail('abcdef', 10), 'abcdef');
  assert.match(clampTail('abcdef', 3), /omitted\)\ndef$/);
  assert.match(clampHead('abcdef', 3), /^abc\n…\(later/);
});

test('buildCourseAiContext pulls course, audience, module and topic', () => {
  assert.deepEqual(buildCourseAiContext(course, topic), {
    courseTitle: 'CS 260',
    courseDescription: 'Web programming',
    audienceLevel: 'High school student',
    moduleTitle: 'Module A',
    topicTitle: 'Closures',
    topicDescription: 'Functions that capture scope',
  });
});

test('buildInteractionAiContext captures the previous attempt and ignores the -1 ungraded sentinel', () => {
  const ctx = buildInteractionAiContext({ course, topic, precedingContent: ' prose ', previousProgress: { percentCorrect: 60, feedback: 'Add an example.' } });
  assert.equal(ctx.topicInstruction, 'prose');
  assert.equal(ctx.previousScore, 60);
  assert.equal(ctx.previousFeedback, 'Add an example.');

  const ungraded = buildInteractionAiContext({ course, topic, previousProgress: { percentCorrect: -1, feedback: '' } });
  assert.equal(ungraded.previousScore, null);
  assert.equal(formatPreviousAttempt(ungraded), '');

  const none = buildInteractionAiContext({ course, topic });
  assert.equal(none.previousScore, null);
  assert.equal(none.previousFeedback, '');
});

test('formatInteractionContext includes course, topic instruction and previous attempt blocks', () => {
  const ctx = buildInteractionAiContext({ course, topic, precedingContent: 'Closures capture variables.', previousProgress: { percentCorrect: 50, feedback: 'Too vague.' } });
  const text = formatInteractionContext(ctx);
  assert.match(text, /Course: CS 260/);
  assert.match(text, /Audience level: High school student/);
  assert.match(text, /Module: Module A/);
  assert.match(text, /Topic title: Closures/);
  assert.match(text, /\[START OF TOPIC INSTRUCTION\]\nClosures capture variables\.\n\[END OF TOPIC INSTRUCTION\]/);
  assert.match(text, /Previous score: 50%/);
  assert.match(text, /\[START OF PREVIOUS FEEDBACK\]\nToo vague\./);

  const withoutExtras = formatInteractionContext(ctx, { includeTopicInstruction: false, includePreviousAttempt: false });
  assert.doesNotMatch(withoutExtras, /TOPIC INSTRUCTION|PREVIOUS FEEDBACK/);

  const requirements = interactionContextRequirements(ctx);
  assert.match(requirements, /audience level \(High school student\)/);
  assert.match(requirements, /resubmission/);
  assert.doesNotMatch(interactionContextRequirements({ audienceLevel: 'X' }), /resubmission|topic instruction/);
});

test('cursorContext finds the nearest heading outside code fences and the surrounding text', () => {
  const md = '# Title\n\n## Intro\n\nHello there.\n\n```js\n# not a heading\n```\n\nMore text.\n\n## Next\n\nAfter.';
  const offset = md.indexOf('More text.') + 'More text.'.length;
  const ctx = cursorContext(md, offset);
  assert.equal(ctx.heading, 'Intro');
  assert.match(ctx.before, /More text\.$/);
  assert.match(ctx.after, /## Next/);

  assert.equal(cursorContext(md, undefined).heading, 'Next');
});

test('topicHeadingOutline and summarizeTopicInteractions describe the topic', () => {
  const md = '# Title\n\n## One\n\n### Sub\n\n```masteryls\n{"id":"1", "title":"Q1", "type":"multiple-choice"}\nWhat is 2+2?\n\n- [ ] 3\n- [x] 4\n```\n';
  assert.equal(topicHeadingOutline(md), '- Title\n  - One\n    - Sub');
  assert.equal(summarizeTopicInteractions(md), '- Q1 (multiple-choice): What is 2+2?');
});

test('buildEditorAiContext + formatEditorContext describe the course, topic and insertion point', () => {
  const md = '# Closures\n\n## Basics\n\nA closure captures scope.\n\n```masteryls\n{"id":"1", "title":"Q1", "type":"essay"}\nExplain closures.\n```\n';
  const ctx = buildEditorAiContext({ course, topic, markdown: md, cursorOffset: md.indexOf('A closure') + 'A closure captures scope.'.length });
  const text = formatEditorContext(ctx);
  assert.match(text, /Audience level: High school student/);
  assert.match(text, /\[START OF TOPIC OUTLINE\]\n- Closures\n  - Basics/);
  assert.match(text, /\[START OF TOPIC CONTENT\][\s\S]*A closure captures scope\./);
  assert.doesNotMatch(text.split('[START OF EXISTING INTERACTIONS]')[0], /Explain closures/);
  assert.match(text, /- Q1 \(essay\): Explain closures\./);
  assert.match(text, /Section at the insertion point: Basics/);
});

test('buildPromptInteractionRequest keeps the bare prompt when there is no context', () => {
  assert.equal(buildPromptInteractionRequest({ prompt: 'hi' }), 'Limit the response to 100 words or less\n\nhi');
  const ctx = buildInteractionAiContext({ course, topic, precedingContent: 'Topic prose.' });
  const request = buildPromptInteractionRequest({ prompt: 'my prompt', question: 'Write a prompt that explains closures', context: ctx });
  assert.match(request, /Limit the response to 100 words or less/);
  assert.match(request, /\[START OF ACTIVITY INSTRUCTIONS\]\nWrite a prompt that explains closures/);
  assert.match(request, /\[START OF TOPIC INSTRUCTION\]\nTopic prose\./);
  assert.match(request, /\[START OF LEARNER PROMPT\]\nmy prompt/);
});

test('buildAiWebPageGenerationRequest includes directions, criteria and asks to revise the current HTML', () => {
  const fresh = buildAiWebPageGenerationRequest({ prompt: 'Make a grid demo' });
  assert.match(fresh, /Learner prompt:\nMake a grid demo/);
  assert.doesNotMatch(fresh, /CURRENT HTML|Revise the current HTML/);

  const revise = buildAiWebPageGenerationRequest({ prompt: 'Make the header blue', directions: 'Build a CSS grid page', gradingCriteria: 'Uses grid', currentHtml: '<html>old</html>', context: buildInteractionAiContext({ course, topic }) });
  assert.match(revise, /\[START OF ACTIVITY DIRECTIONS\]\nBuild a CSS grid page/);
  assert.match(revise, /\[START OF GRADING CRITERIA\]\nUses grid/);
  assert.match(revise, /\[START OF CURRENT HTML\]\n<html>old<\/html>/);
  assert.match(revise, /Revise the current HTML/);
  assert.match(revise, /Course: CS 260/);
});

test('githubGradeContextFields sends only the fields that are present', () => {
  assert.deepEqual(githubGradeContextFields(null), {});
  const ctx = buildInteractionAiContext({ course, topic, precedingContent: 'prose', previousProgress: { percentCorrect: 70, feedback: 'ok' } });
  assert.deepEqual(githubGradeContextFields(ctx), {
    courseTitle: 'CS 260',
    audienceLevel: 'High school student',
    topicTitle: 'Closures',
    topicInstruction: 'prose',
    previousScore: 70,
    previousFeedback: 'ok',
  });
  const bare = githubGradeContextFields(buildInteractionAiContext({ course: { settings: {} }, topic: null }));
  assert.deepEqual(bare, { audienceLevel: 'University student' });
});

test('partialSubmissionNotice tells the model not to call omitted content missing', () => {
  const notice = partialSubmissionNotice({ what: 'target page', reviewed: 'the first 50,000 of 80,000 characters', omitted: 'the remaining 30,000 characters' });
  assert.match(notice, /partial submission/);
  assert.match(notice, /the first 50,000 of 80,000 characters; the remaining 30,000 characters were not provided/);
  assert.match(notice, /Do NOT report an expected section/);
  assert.match(notice, /Tell the learner briefly/);
  const quiet = partialSubmissionNotice({ what: 'target page', reviewed: 'the first 10 characters', tellLearner: false });
  assert.doesNotMatch(quiet, /Tell the learner briefly/);
  assert.match(quiet, /Do not mention that the submission was only partly reviewed/);
  assert.equal(partialSubmissionNotice({}), '');
});

test('urlExcerptWasTruncated uses the server flag, else infers from a legacy 50,000-char cap', () => {
  assert.equal(urlExcerptWasTruncated({ truncated: true, contentExcerpt: 'x' }), true);
  assert.equal(urlExcerptWasTruncated({ truncated: false, contentExcerpt: 'x'.repeat(60000) }), false);
  assert.equal(urlExcerptWasTruncated({ contentExcerpt: 'x'.repeat(50000) }), true);
  assert.equal(urlExcerptWasTruncated({ contentExcerpt: 'x'.repeat(49999) }), false);
  assert.equal(urlExcerptWasTruncated(null), false);
});

test('partialReviewNote states how much was reviewed', () => {
  assert.match(partialReviewNote({ reviewedChars: 100000, totalChars: 183412 }), /only the first 100,000 of its 183,412 characters were reviewed/);
  assert.match(partialReviewNote({ reviewedChars: 50000, totalChars: null }), /only the first 50,000 characters were reviewed/);
  assert.match(partialReviewNote({}), /only part of it was reviewed/);
  assert.match(partialReviewNote({ reviewedChars: 1, totalChars: 2 }), /^> \*\*Note:\*\*/);
});
