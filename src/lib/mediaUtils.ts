/**
 * Client-side media compression and upload utilities optimized for Android 3GB RAM
 * devices, Capacitor WebViews, and low internet data consumption.
 */

import { getDownloadURL, ref as storageRef, uploadString } from 'firebase/storage';
import { apiUrl, hasConfiguredBackend, mediaUrl } from './apiBase';
import { auth, storage } from './firebase';

export function isSafeMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.startsWith('/') ||
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    url.startsWith('data:image/') ||
    url.startsWith('data:audio/') ||
    url.startsWith('data:video/')
  );
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid image file.'));
    img.src = src;
  });
}

function drawCompressed(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number
): string {
  const canvas = document.createElement('canvas');
  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.max(1, Math.round((height / width) * maxDimension));
      width = maxDimension;
    } else {
      width = Math.max(1, Math.round((width / height) * maxDimension));
      height = maxDimension;
    }
  }
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.fillStyle = '#020614';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressImageFile(
  file: File,
  maxDimension = 420,
  quality = 0.72,
  maxDataUrlChars = 165000
): Promise<string> {
  // Prefer object URLs to avoid loading multi-MB 12MP Android camera photos into base64 RAM
  let objectUrl: string | null = null;
  let img: HTMLImageElement;
  try {
    objectUrl = URL.createObjectURL(file);
    img = await loadImageElement(objectUrl);
  } catch {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    const fallbackDataUrl = await fileToDataUrl(file);
    img = await loadImageElement(fallbackDataUrl);
  }

  try {
    let dim = maxDimension;
    let q = quality;
    let result = drawCompressed(img, dim, q);
    // Guarantee the output safely fits Firestore 180,000-char image field limits when needed
    let attempts = 0;
    while (maxDataUrlChars > 0 && result.length > maxDataUrlChars && attempts < 6) {
      dim = Math.max(160, Math.round(dim * 0.78));
      q = Math.max(0.42, q - 0.1);
      result = drawCompressed(img, dim, q);
      attempts += 1;
    }
    return result;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read media file.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function guessExt(mimeType: string): string {
  const clean = mimeType.toLowerCase().split(';')[0].trim();
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'video/webm': 'webm',
    'video/mp4': 'mp4',
  };
  return map[clean] || 'bin';
}

async function uploadToFirebaseStorage(
  dataUrl: string,
  mimeType: string
): Promise<{ url: string; mimeType: string; size: number }> {
  if (!auth.currentUser) {
    throw new Error('Ingia kwanza kwenye akaunti yako ili kupakia picha/video.');
  }
  const cleanMime = mimeType.toLowerCase().split(';')[0].trim() || 'image/jpeg';
  const ext = guessExt(cleanMime);
  const path = `chatMedia/${auth.currentUser.uid}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const fileRef = storageRef(storage, path);
  await uploadString(fileRef, dataUrl, 'data_url', { contentType: cleanMime });
  const downloadUrl = await getDownloadURL(fileRef);
  const approxBytes = Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4);
  return { url: downloadUrl, mimeType: cleanMime, size: approxBytes };
}

export async function uploadMediaToServer(
  dataUrl: string,
  mimeType?: string
): Promise<{ url: string; mimeType: string; size: number }> {
  const resolvedMime = (mimeType || 'image/jpeg').toLowerCase().split(';')[0].trim();

  // If a backend URL is configured (or we are on the web app), try /api/upload first
  if (hasConfiguredBackend()) {
    try {
      const res = await fetch(apiUrl('/api/upload'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, mimeType: resolvedMime }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (res.ok && data?.url) {
          return {
            ...data,
            url: mediaUrl(data.url),
          };
        }
        throw new Error(data?.error || 'Upload failed');
      }
      throw new Error(`Upload server returned HTTP ${res.status}`);
    } catch (serverErr) {
      // Fall back to direct Firebase Storage upload (works cleanly inside Android APK!)
      try {
        return await uploadToFirebaseStorage(dataUrl, resolvedMime);
      } catch {
        throw serverErr instanceof Error
          ? serverErr
          : new Error('Imeshindwa kupakia picha. Weka Server URL kwenye Settings au jaribu tena.');
      }
    }
  }

  // On Capacitor APK with no VITE_API_BASE_URL configured, upload directly to Firebase Storage
  try {
    return await uploadToFirebaseStorage(dataUrl, resolvedMime);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Ingia kwanza')) throw err;
    throw new Error(
      'Imeshindwa kupakia kwenye APK. Weka Server URL yako kwenye Profile → Settings au washa Firebase Storage.'
    );
  }
}

export function formatViewerCount(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(1)}K`;
  return String(count);
}

export function formatClock(minute: number, second: number): string {
  const m = String(Math.max(0, Math.floor(minute))).padStart(2, '0');
  const s = String(Math.max(0, Math.floor(second % 60))).padStart(2, '0');
  return `${m}:${s}`;
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return 'now';
  const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
