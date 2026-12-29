// Formatting rules for AI-generated topic Markdown (aiTopicGenerator). Kept here, pure, so the
// wording is unit-tested and shared rather than buried in the prompt string.

// Generated topics usually include a common-challenges section. Without a format the model wrote it
// as nested bullets or block quotes, which read poorly; a three-column table is scannable.
export const COMMON_CHALLENGES_PROMPT_GUIDELINE = `Include a "## Common challenges and solutions" section formatted as a Markdown table with exactly three columns, in this order: Challenge, Description, Solution. Use one row per challenge (3–6 rows). Keep the Challenge cell to a short name; put the explanation in Description and the concrete fix in Solution. Keep each cell to one or two sentences on a single line: no bullets, block quotes, headings, line breaks, or code blocks inside cells (inline code in backticks is fine). Escape any literal pipe character as \\|. Use this shape (the placeholder text shows what goes in each cell; write real content for the topic):

| Challenge | Description | Solution |
| --- | --- | --- |
| Short name of the challenge | What goes wrong and why learners run into it. | How to avoid or fix it. |`;
