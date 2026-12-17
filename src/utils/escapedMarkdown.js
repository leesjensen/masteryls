// AI graders return Markdown inside JSON. When a model escapes the string twice, the parsed
// feedback holds literal "\n" sequences instead of line breaks, so headings, lists and code fences
// render as one run-on paragraph. Text with no real line breaks but literal "\n" escapes is
// unescaped; anything that already has line breaks is left alone (so "\n" inside a code snippet
// of well-formed feedback survives). Mirrored in install/supabase/functions/githubgrade/handler.js.
export function unescapeDoubleEscapedText(text) {
  const value = String(text ?? '');
  if (value.includes('\n') || !/\\n/.test(value)) return value;
  return value
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"');
}
