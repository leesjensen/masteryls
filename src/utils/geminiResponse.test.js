import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractGeminiText, describeEmptyGeminiResponse, geminiCandidateText } from './geminiResponse.js';

test('extractGeminiText joins text parts and skips thought parts', () => {
  const data = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'thinking…', thought: true }, { text: 'Hello ' }, { text: 'world' }] } }] };
  assert.equal(extractGeminiText(data), 'Hello world');
  assert.equal(geminiCandidateText(undefined), '');
});

test('extractGeminiText explains a recitation stop', () => {
  const data = { candidates: [{ finishReason: 'RECITATION' }] };
  assert.throws(() => extractGeminiText(data), (error) => /recitation/i.test(error.message) && error.finishReason === 'RECITATION');
});

test('describeEmptyGeminiResponse covers blocked prompts, safety, token limits, and unknowns', () => {
  assert.match(describeEmptyGeminiResponse({ promptFeedback: { blockReason: 'OTHER' } }), /declined.*OTHER/);
  assert.match(describeEmptyGeminiResponse({ candidates: [{ finishReason: 'SAFETY' }] }), /safety filters \(SAFETY\)/);
  assert.match(describeEmptyGeminiResponse({ candidates: [{ finishReason: 'MAX_TOKENS' }] }), /ran out of room/);
  assert.match(describeEmptyGeminiResponse({}), /no response/);
  assert.match(describeEmptyGeminiResponse({ candidates: [{ finishReason: 'OTHER', content: { parts: [] } }] }), /empty response \(OTHER\)/);
});

test('a safety block names the flagged categories when Gemini reports them', () => {
  const data = { candidates: [{ finishReason: 'SAFETY', safetyRatings: [{ category: 'HARM_CATEGORY_DANGEROUS_CONTENT', probability: 'HIGH', blocked: true }, { category: 'HARM_CATEGORY_HARASSMENT', probability: 'LOW' }] }] };
  assert.match(describeEmptyGeminiResponse(data), /safety filters \(dangerous content\)/);
});
