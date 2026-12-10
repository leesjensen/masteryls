// Pure helpers for reading a Gemini generateContent response. Gemini can return a candidate with no
// text (stopped for recitation/safety/token limit) or block the prompt outright; these turn that
// into a readable error instead of a generic "invalid response format".

const SAFETY_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY']);

/** Concatenates a candidate's text parts, skipping model "thought" parts. */
export function geminiCandidateText(candidate) {
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  return parts
    .filter((part) => typeof part?.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('');
}

/** Readable names of the safety categories Gemini flagged as blocked (or rated HIGH) on a candidate. */
export function blockedSafetyCategories(candidate) {
  const ratings = Array.isArray(candidate?.safetyRatings) ? candidate.safetyRatings : [];
  return ratings
    .filter((rating) => rating?.blocked || rating?.probability === 'HIGH')
    .map((rating) => String(rating.category || '').replace(/^HARM_CATEGORY_/, '').toLowerCase().replace(/_/g, ' '))
    .filter(Boolean);
}

/** A readable explanation for why Gemini returned no text, from the response's block/finish reason. */
export function describeEmptyGeminiResponse(data) {
  const blockReason = data?.promptFeedback?.blockReason;
  if (blockReason) return `The AI declined to process this request (${blockReason}). Try changing the submission or criteria.`;
  const finishReason = data?.candidates?.[0]?.finishReason;
  if (finishReason === 'RECITATION') return 'The AI stopped because its reply would have repeated published text too closely (recitation). Please try again.';
  if (SAFETY_REASONS.has(finishReason)) {
    const categories = blockedSafetyCategories(data?.candidates?.[0]);
    return `The AI response was blocked by its safety filters (${categories.length ? categories.join(', ') : finishReason}).`;
  }
  if (finishReason === 'MAX_TOKENS') return 'The AI ran out of room before it could finish its reply. Please try again.';
  if (!data?.candidates?.length) return 'The AI returned no response. Please try again.';
  return `The AI returned an empty response${finishReason ? ` (${finishReason})` : ''}. Please try again.`;
}

/** The response text, or throws an Error explaining why there is none. */
export function extractGeminiText(data) {
  const text = geminiCandidateText(data?.candidates?.[0]);
  if (text) return text;
  const error = new Error(describeEmptyGeminiResponse(data));
  error.finishReason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || null;
  throw error;
}
