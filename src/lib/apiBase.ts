/**
 * Resolves backend API, upload, and WebSocket URLs across both web deployment
 * (relative same-origin paths) and native Capacitor Android builds (using
 * VITE_API_BASE_URL or a user-configured server URL stored in localStorage).
 */

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }
}

const STORAGE_KEY = 'e_live_tv_api_base';
const ENV_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_NATIVE_API_BASE = 'https://e-live-tv.ai.studio';

function readStoredBase(): string {
  try {
    return (localStorage.getItem(STORAGE_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getApiBaseUrl(): string {
  return ENV_BASE || readStoredBase() || (isCapacitorNative() ? DEFAULT_NATIVE_API_BASE : '');
}

export function setApiBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  try {
    if (!cleaned) {
      localStorage.removeItem(STORAGE_KEY);
    } else if (/^https?:\/\//i.test(cleaned)) {
      localStorage.setItem(STORAGE_KEY, cleaned);
    }
  } catch {
    // ignore storage errors
  }
}

export function hasConfiguredBackend(): boolean {
  if (!isCapacitorNative()) return true;
  return Boolean(getApiBaseUrl());
}

export function isCapacitorNative(): boolean {
  try {
    if (window.Capacitor?.isNativePlatform?.()) return true;
    return window.location.protocol === 'capacitor:';
  } catch {
    return false;
  }
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  if (base) return `${base}${normalized}`;
  return normalized;
}

export function mediaUrl(url?: string | null): string {
  if (!url) return '';
  const base = getApiBaseUrl();
  if (url.startsWith('/uploads/') && base) {
    return `${base}${url}`;
  }
  return url;
}

export function wsUrl(): string {
  const base = getApiBaseUrl();
  if (base) {
    try {
      const parsed = new URL(base);
      const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${parsed.host}/ws`;
    } catch {
      // fall through to window location
    }
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
