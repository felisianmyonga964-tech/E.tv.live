/**
 * Strictly validates and parses YouTube & TikTok live stream links.
 * Extracts safe YouTube video IDs for in-app iframe embedding while rejecting
 * non-HTTPS or unrecognized hosts.
 */

export interface ParsedLiveLink {
  platform: 'youtube' | 'tiktok';
  url: string;
  embedId?: string;
}

export function parseExternalLiveUrl(raw: string): ParsedLiveLink | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const safeHttpsUrl = `https://${parsed.hostname}${parsed.pathname}${parsed.search}`.slice(0, 500);

  // YouTube parsing
  if (host === 'youtube.com' || host === 'youtu.be') {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname.startsWith('/watch')) {
      videoId = parsed.searchParams.get('v') || '';
    } else if (parsed.pathname.startsWith('/live/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    }

    const cleanId = /^[a-zA-Z0-9_-]{6,20}$/.test(videoId) ? videoId : '';
    return {
      platform: 'youtube',
      url: safeHttpsUrl,
      ...(cleanId ? { embedId: cleanId } : {}),
    };
  }

  // TikTok parsing
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    return {
      platform: 'tiktok',
      url: safeHttpsUrl,
    };
  }

  return null;
}

export function youtubeEmbedUrl(embedId: string): string {
  const safe = /^[a-zA-Z0-9_-]{6,20}$/.test(embedId) ? embedId : '';
  return safe ? `https://www.youtube.com/embed/${safe}?autoplay=1&rel=0` : '';
}

export function youtubeThumbnailUrl(embedId?: string): string {
  if (!embedId || !/^[a-zA-Z0-9_-]{6,20}$/.test(embedId)) return '';
  return `https://i.ytimg.com/vi/${embedId}/hqdefault.jpg`;
}
