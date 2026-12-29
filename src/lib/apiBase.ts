/**
 * Resolves backend API, upload, and WebSocket URLs across both web deployment
 * (relative same-origin paths) and native Capacitor Android builds (using
 * VITE_API_BASE_URL pointing to the hosted E_ LIVE TV server).
 */

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }
}

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function isCapacitorNative(): boolean {
  try {
    return Boolean(window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (RAW_BASE) return `${RAW_BASE}${normalized}`;
  return normalized;
}

export function mediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('/uploads/') && RAW_BASE) {
    return `${RAW_BASE}${url}`;
  }
  return url;
}

export function wsUrl(): string {
  if (RAW_BASE) {
    try {
      const parsed = new URL(RAW_BASE);
      const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${parsed.host}/ws`;
    } catch {
      // fall through to window location
    }
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
