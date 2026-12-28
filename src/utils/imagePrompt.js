// Builds the text prompt sent to the Gemini image model. The editor's "Generate image" dialog offers
// a Style radio; each style maps to a label/description (for the radio) and a prompt builder. Styles
// share a common base (aspect ratio, size, university-appropriate) and differ in aesthetic direction.
// Kept pure and separate from aiContentGenerator.js (which is network-coupled) so it is unit-testable.

export const IMAGE_STYLE_VISUAL = 'visual';
export const IMAGE_STYLE_PHOTO = 'photo';
export const IMAGE_STYLE_ACRYLIC = 'acrylic';
export const IMAGE_STYLE_LINE_ART = 'line-art';
export const IMAGE_STYLE_RENDER_3D = '3d-render';
export const IMAGE_STYLE_COMIC = 'comic';

// Shared across every style. Artistic styles additionally ask for no text, since image models render
// typography poorly outside the infographic style; the "visual" style keeps its text labels.
const BASE_REQUIREMENTS = `- Image width should be greater than height, ideally around a 16:9 aspect ratio, and at most 800 pixels wide.
- Professional looking and appropriate for a university audience.`;

const NO_TEXT = '- Do not overlay any title, caption, labels, or other text on the image.';

// Each style: the radio label/description and the aesthetic body appended after the shared base.
const STYLES = {
  [IMAGE_STYLE_VISUAL]: {
    label: 'Visual',
    description: 'Clean editorial diagram',
    lead: 'Create a high-quality instructional visual for course content based on this prompt:',
    body: `- White background with reasonable whitespace.
- No main title. Only illustrate the subject of the prompt. The image will be accompanied by a caption in the course content.
- Clean, modern editorial style — the kind used in academic instructional content.
- Use color as appropriate to enhance the visual message without being distracting.
- Text is minimal: short labels or clarifying text only.
- Use clean sans-serif type.
- Text should be large enough to read easily from an audience member's perspective.
- The structured, modular layout uses simple illustrative icons and flowcharts to explain complex concepts.`,
  },
  [IMAGE_STYLE_PHOTO]: {
    label: 'Photo',
    description: 'Photorealistic image',
    lead: 'Create a high-quality, photorealistic image for course content based on this prompt:',
    body: `- Photorealistic, as if captured with a professional camera: natural lighting, realistic textures, accurate proportions, and a believable depth of field.
${NO_TEXT}
- Realistic composition, color, and subject matter.
- Avoid illustration, cartoon, vector, infographic, flowchart, or diagram styling; this should look like a real photograph.`,
  },
  // Replaced Watercolor, whose soft washes read as too loose and abstract. Acrylic depicts the subject
  // clearly and accurately but must never pass for a photograph (the Photo style covers that). Worded as a rendering style applied to the
  // subject: "a painting on canvas by an artist" made the model depict paint tubes, easels, and
  // framed canvases instead of the subject.
  [IMAGE_STYLE_ACRYLIC]: {
    label: 'Acrylic',
    description: 'Clear, painterly artwork',
    lead: 'Create a high-quality image of the subject below, rendered in a clear, painterly acrylic-paint style, for course content. The subject is:',
    body: `- Show only the subject of the prompt. The image itself is the artwork and fills the entire frame edge to edge.
- Never depict art materials or the act of painting: no paint tubes, brushes, palettes, easels, canvases on stands, picture frames, galleries, studios, or artists.
- Depict the subject clearly and accurately: recognizable forms, correct proportions, and simple, readable lighting, so the idea is easy to understand at a glance.
- Unmistakably painted, never photorealistic: confident visible brushstrokes, simplified detail, softened textures, and slightly stylized edges. No one should wonder whether it is a photograph.
- Rich, opaque color with a natural but slightly heightened palette and good contrast.
${NO_TEXT}
- Avoid photographic realism, loose or abstract washes, cartoon, vector, and infographic styling.`,
  },
  [IMAGE_STYLE_LINE_ART]: {
    label: 'Line art',
    description: 'Clean line drawing',
    lead: 'Create a high-quality line-art illustration for course content based on this prompt:',
    body: `- Clean, confident black line drawing on a white background, in the style of a careful ink sketch.
- Minimal or no color; if color is used, keep it to a single restrained accent.
- Clear, uncluttered linework with simple shading; emphasize form and outline.
${NO_TEXT}
- Avoid photographic rendering, heavy gradients, and dense infographic layouts.`,
  },
  [IMAGE_STYLE_RENDER_3D]: {
    label: '3D render',
    description: 'Polished 3D illustration',
    lead: 'Create a high-quality 3D-rendered illustration for course content based on this prompt:',
    body: `- Polished 3D render with soft studio lighting, smooth surfaces, gentle shadows, and subtle depth of field.
- A clean, friendly style (soft clay or isometric feel) with a cohesive, modern color palette.
- Plain or softly gradient background that keeps focus on the subject.
${NO_TEXT}
- Avoid flat vector, hand-drawn, and photographic styling; this should read as a rendered 3D scene.`,
  },
  // Comics tell the concept as a short story, so unlike the other artistic styles they allow brief
  // speech bubbles/captions, kept sparse because image models render long text poorly.
  [IMAGE_STYLE_COMIC]: {
    label: 'Comic',
    description: 'Multi-panel comic strip',
    lead: 'Create a high-quality comic page for course content that tells the idea in this prompt as a short visual story:',
    body: `- Between 2 and 7 panels. Choose the count from how much the prompt covers: a single idea needs only 2–3 panels, a multi-step process may use up to 7.
- Row-based layout: panels sit in horizontal rows (at most 3 rows), read left to right, then top to bottom.
- Vary panel sizes like a real comic. Exactly one dominant hero panel, clearly the largest, shows the key moment or core concept. The remaining panels are smaller beat panels for setup, steps, and payoff.
- Never use an even grid: rows hold different numbers of panels, and panels within a row have different widths.
- Clean black panel borders with consistent white gutters between panels.
- Bold inked linework with flat, vibrant colors, in a modern educational graphic-novel style; consistent characters and setting across panels.
- Text is sparse: only short speech bubbles or caption boxes (a few words each) where they carry the idea, in clear, legible comic lettering. No page title.
- Avoid photographic, 3D-rendered, and infographic styling.`,
  },
};

// Drives the radio options in the generate-image dialog (order preserved; visual first = default).
export const IMAGE_STYLE_OPTIONS = Object.entries(STYLES).map(([value, { label, description }]) => ({ value, label, description }));

/**
 * Returns the Gemini image-model prompt text for the given subject and style.
 * Falls back to the illustrated "visual" style for any unrecognized style.
 */
export function buildImagePromptText(prompt, style = IMAGE_STYLE_VISUAL) {
  const { lead, body } = STYLES[style] || STYLES[IMAGE_STYLE_VISUAL];
  return `
${lead}

${prompt}

Requirements:
${BASE_REQUIREMENTS}
${body}`;
}
