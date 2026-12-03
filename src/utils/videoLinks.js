// Classifies an external link as a known video host, so a learner clicking it in topic
// content can be recorded (a `videoLinkView` progress row — see MarkdownInstruction /
// useCourseOperations.recordVideoLinkView). We only know the link was *opened*, never whether
// the learner actually watched (playback happens on the provider's origin). Kept pure so the
// host rules are unit-tested; add a provider by extending the checks below.

// Returns a short provider id ('youtube' | 'panopto' | 'vimeo' | 'stream') for a recognized
// video URL, or null for anything else (non-video links, relative paths, non-http schemes).
export function classifyVideoLink(url) {
  let host;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    host = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
  const h = host.replace(/^www\./, '');

  if (h === 'youtu.be' || h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtube-nocookie.com' || h.endsWith('.youtube-nocookie.com')) return 'youtube';
  // Panopto is self-hosted per institution, e.g. byu.hosted.panopto.com.
  if (h === 'panopto.com' || h.endsWith('.panopto.com')) return 'panopto';
  if (h === 'vimeo.com' || h.endsWith('.vimeo.com')) return 'vimeo';
  // Microsoft Stream.
  if (h === 'stream.microsoft.com' || h.endsWith('.microsoftstream.com')) return 'stream';

  return null;
}

// Convenience boolean wrapper.
export function isVideoLink(url) {
  return classifyVideoLink(url) !== null;
}
