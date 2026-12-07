import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImagePromptText,
  IMAGE_STYLE_PHOTO,
  IMAGE_STYLE_VISUAL,
  IMAGE_STYLE_WATERCOLOR,
  IMAGE_STYLE_LINE_ART,
  IMAGE_STYLE_RENDER_3D,
  IMAGE_STYLE_COMIC,
  IMAGE_STYLE_OPTIONS,
} from './imagePrompt.js';

test('visual style produces the editorial-diagram prompt', () => {
  const text = buildImagePromptText('the event loop', IMAGE_STYLE_VISUAL);
  assert.match(text, /the event loop/);
  assert.match(text, /editorial style/);
  assert.doesNotMatch(text, /photorealistic/i);
});

test('photo style produces the photorealistic prompt', () => {
  const text = buildImagePromptText('a professor at a whiteboard', IMAGE_STYLE_PHOTO);
  assert.match(text, /a professor at a whiteboard/);
  assert.match(text, /photorealistic/i);
  assert.match(text, /real photograph/i);
  assert.doesNotMatch(text, /editorial style/);
});

test('each style injects the subject and its own aesthetic direction', () => {
  const cases = [
    [IMAGE_STYLE_WATERCOLOR, /watercolor/i],
    [IMAGE_STYLE_LINE_ART, /line drawing/i],
    [IMAGE_STYLE_RENDER_3D, /3D render/i],
  ];
  for (const [style, pattern] of cases) {
    const text = buildImagePromptText('a model of the atom', style);
    assert.match(text, /a model of the atom/);
    assert.match(text, pattern);
    // Artistic styles should suppress overlaid text.
    assert.match(text, /not overlay any title/i);
  }
});

test('comic style asks for 2–7 row-based panels with one hero panel and no even grid', () => {
  const text = buildImagePromptText('how TCP establishes a connection', IMAGE_STYLE_COMIC);
  assert.match(text, /how TCP establishes a connection/);
  assert.match(text, /comic/i);
  assert.match(text, /Between 2 and 7 panels/);
  assert.match(text, /Row-based layout/);
  assert.match(text, /one dominant hero panel/);
  assert.match(text, /Never use an even grid/);
  // Comics may use short speech bubbles, so the artistic no-text rule is not applied.
  assert.doesNotMatch(text, /not overlay any title/i);
  assert.match(text, /speech bubbles/);
});

test('every style shares the common base requirements', () => {
  for (const { value } of IMAGE_STYLE_OPTIONS) {
    assert.match(buildImagePromptText('x', value), /16:9 aspect ratio/);
  }
});

test('defaults to visual when style is omitted or unknown', () => {
  const omitted = buildImagePromptText('x');
  const unknown = buildImagePromptText('x', 'bogus');
  assert.match(omitted, /editorial style/);
  assert.equal(unknown, omitted);
});

test('style options list every choice with the visual one first, each carrying a label and description', () => {
  assert.deepEqual(
    IMAGE_STYLE_OPTIONS.map((o) => o.value),
    [IMAGE_STYLE_VISUAL, IMAGE_STYLE_PHOTO, IMAGE_STYLE_WATERCOLOR, IMAGE_STYLE_LINE_ART, IMAGE_STYLE_RENDER_3D, IMAGE_STYLE_COMIC],
  );
  for (const option of IMAGE_STYLE_OPTIONS) {
    assert.ok(option.label && option.description);
  }
});
