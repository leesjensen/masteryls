export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Max-Age': '86400',
};

function isSupportedProtocol(url) {
  return url.protocol === 'http:' || url.protocol === 'https:';
}

function isBlockedHost(hostname) {
  const normalized = String(hostname || '')
    .trim()
    .toLowerCase();
  if (!normalized) return true;

  if (normalized === 'localhost' || normalized === '0.0.0.0' || normalized === '::1' || normalized.endsWith('.local')) {
    return true;
  }

  if (/^127\./.test(normalized)) return true;
  if (/^10\./.test(normalized)) return true;
  if (/^192\.168\./.test(normalized)) return true;
  if (/^169\.254\./.test(normalized)) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(normalized)) return true;

  return false;
}

// Default/maximum characters of cleaned page text returned for AI review. A submitted page longer
// than the limit is cut at a line/word boundary and reported back as `truncated` (with the full
// cleaned length) so the grader can tell the model only part of the page was reviewed.
export const DEFAULT_MAX_CHARS = 50000;
export const MAX_MAX_CHARS = 100000;

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (match, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) return safeCodePoint(parseInt(lower.slice(2), 16), match);
    if (lower.startsWith('#')) return ENTITIES[lower] ?? safeCodePoint(parseInt(lower.slice(1), 10), match);
    return ENTITIES[lower] ?? match;
  });
}

function safeCodePoint(value, fallback) {
  try {
    return Number.isFinite(value) && value > 0 ? String.fromCodePoint(value) : fallback;
  } catch {
    return fallback;
  }
}

function tidyPlainText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+$/, ''))
    .join('\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .replace(/^\n+|\s+$/g, '');
}

function tidyLines(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Converts a fetched body into readable text for the grader. Plain text / code / Markdown (e.g. a raw
 * GitHub README or source file) keeps its indentation; only line endings and trailing spaces change. HTML keeps its block structure as
 * line breaks, renders list items and task-list checkboxes ("[x]" / "[ ]") so checklist rubrics
 * still work, prefers the page's <main> content, and drops non-content chrome (head, scripts,
 * styles, svg, nav, footer, comments) so the character budget is spent on the learner's work.
 */
export function extractReadableText(rawBody, contentType = '') {
  const body = String(rawBody || '');
  const type = String(contentType || '').toLowerCase();
  const looksHtml = type.includes('html') || type.includes('xml') || (!type && /<(html|body|div|p|h[1-6])[\s>]/i.test(body));
  // Plain text / code / Markdown: keep indentation and spacing (it's meaningful in code and Markdown);
  // only normalize line endings and strip trailing whitespace.
  if (!looksHtml) return tidyPlainText(body);

  let html = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(head|script|style|noscript|template|svg|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (main && main[1].replace(/<[^>]+>/g, '').trim()) html = main[1];

  html = html
    .replace(/<input\b[^>]*type=["']?checkbox["']?[^>]*>/gi, (tag) => (/\bchecked\b/i.test(tag) ? '[x] ' : '[ ] '))
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|section|article|header|main|aside|h[1-6]|ul|ol|tr|table|thead|tbody|pre|blockquote|dl|dt|dd|figure|figcaption|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');
  return tidyLines(decodeEntities(html));
}

/** Cuts text to at most `max` characters, preferring a line break or word boundary near the end. */
export function truncateAtBoundary(text, max) {
  if (text.length <= max) return text;
  const clipped = text.slice(0, max);
  // Only back up to a boundary within the last ~200 characters (or half, for tiny limits).
  const floor = Math.max(max * 0.5, max - 200);
  const lineBreak = clipped.lastIndexOf('\n');
  if (lineBreak > floor) return clipped.slice(0, lineBreak).trimEnd();
  const space = clipped.lastIndexOf(' ');
  return (space > floor ? clipped.slice(0, space) : clipped).trimEnd();
}

function extractTitle(rawHtml) {
  const match = String(rawHtml || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return '';
  return String(match[1] || '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createUrlValidatorHandler({ createSupabaseClientFromAuthHeader, getEnv, fetchFn = fetch }) {
  return async function handleUrlValidator(req) {
    if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization header' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const supabaseUrl = getEnv('SUPABASE_URL');
    const supabaseServiceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseServiceRoleKey) {
      return new Response(JSON.stringify({ error: 'Missing Supabase configuration' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const supabase = createSupabaseClientFromAuthHeader(authHeader);
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData?.user) {
      return new Response(JSON.stringify({ error: 'Invalid user token' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const payload = await req.json();
    const rawUrl = String(payload?.url || '').trim();
    const timeoutMs = Math.min(Math.max(Number(payload?.timeoutMs) || 8000, 1000), 15000);
    const includeContent = Boolean(payload?.includeContent);
    const maxChars = Math.min(Math.max(Number(payload?.maxChars) || DEFAULT_MAX_CHARS, 1000), MAX_MAX_CHARS);

    if (!rawUrl) {
      return new Response(JSON.stringify({ ok: false, error: 'Please provide a URL before submitting.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'The provided value is not a valid URL format.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!isSupportedProtocol(parsed)) {
      return new Response(JSON.stringify({ ok: false, error: 'Only http and https URLs are supported.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (isBlockedHost(parsed.hostname)) {
      return new Response(JSON.stringify({ ok: false, error: 'This URL host is not allowed for validation.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let timerId;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    try {
      if (controller) {
        timerId = setTimeout(() => controller.abort(), timeoutMs);
      }

      const response = await fetchFn(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller?.signal,
        headers: {
          'User-Agent': 'masteryls-url-validator',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      if (timerId) clearTimeout(timerId);

      let content = {};
      if (includeContent) {
        const rawBody = await response.text();
        const cleaned = extractReadableText(rawBody, response.headers?.get?.('content-type') || '');
        const contentExcerpt = truncateAtBoundary(cleaned, maxChars);
        content = {
          title: extractTitle(rawBody) || undefined,
          contentExcerpt,
          // Lets the grader tell the model only part of the page was reviewed (see aiUrlFeedbackGenerator).
          truncated: contentExcerpt.length < cleaned.length,
          contentChars: cleaned.length,
        };
      }

      return new Response(
        JSON.stringify({
          ok: response.ok,
          status: response.status,
          statusText: response.statusText,
          finalUrl: response.url,
          ...content,
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    } catch (error) {
      if (timerId) clearTimeout(timerId);
      const timedOut = error?.name === 'AbortError';

      return new Response(
        JSON.stringify({
          ok: false,
          error: timedOut ? 'Validation request timed out.' : 'Unable to validate URL from server. The site may be unavailable or blocking requests.',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }
  };
}
