export type CaptureProvider = 'instagram' | 'threads' | 'youtube';

export interface ParsedCaptureUrl {
  provider: CaptureProvider;
  canonicalId: string;
  canonicalUrl: string;
  platformLabel: string;
}

const MAX_CAPTURE_URL_LENGTH = 2048;
const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com']);
const THREADS_HOSTS = new Set(['threads.net', 'www.threads.net', 'threads.com', 'www.threads.com']);
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const POST_ID = /^[A-Za-z0-9_-]{5,32}$/;
const THREAD_ID = /^[A-Za-z0-9_-]{5,80}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function validPublicHttpsUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname.length > 253) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Parse only well-known public post/video URL shapes. This function is pure:
 * it never resolves DNS, follows redirects, or makes a provider request.
 */
export function parseCaptureUrl(value: unknown): ParsedCaptureUrl | null {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!input || input.length > MAX_CAPTURE_URL_LENGTH) return null;

  const url = validPublicHttpsUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase();

  if (INSTAGRAM_HOSTS.has(host)) {
    const match = url.pathname.match(/^\/(?:p|reel|tv)\/([A-Za-z0-9_-]{5,32})\/?$/);
    if (!match || !POST_ID.test(match[1])) return null;
    const pathKind = url.pathname.split('/')[1];
    return {
      provider: 'instagram',
      canonicalId: match[1],
      canonicalUrl: `https://www.instagram.com/${pathKind}/${match[1]}/`,
      platformLabel: 'Instagram',
    };
  }

  if (THREADS_HOSTS.has(host)) {
    const match = url.pathname.match(/^\/@([A-Za-z0-9._]{1,30})\/post\/([A-Za-z0-9_-]{5,80})\/?$/);
    if (!match || !THREAD_ID.test(match[2])) return null;
    return {
      provider: 'threads',
      canonicalId: match[2],
      canonicalUrl: `https://www.threads.net/@${match[1].toLowerCase()}/post/${match[2]}/`,
      platformLabel: 'Threads',
    };
  }

  if (YOUTUBE_HOSTS.has(host)) {
    let videoId = '';
    if (host === 'youtu.be') {
      const match = url.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/);
      videoId = match?.[1] || '';
    } else if (url.pathname === '/watch') {
      videoId = url.searchParams.get('v') || '';
    } else {
      const match = url.pathname.match(/^\/(?:shorts|live)\/([A-Za-z0-9_-]{11})\/?$/);
      videoId = match?.[1] || '';
    }
    if (!VIDEO_ID.test(videoId)) return null;
    return {
      provider: 'youtube',
      canonicalId: videoId,
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      platformLabel: 'YouTube',
    };
  }

  return null;
}
