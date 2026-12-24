import { Capacitor } from '@capacitor/core';
import type { CcConfig } from '../types/controlCenter.ts';
import {
  nativeCcAction,
  nativeCcGetConfig,
  nativeCcUpload,
} from './nativeWpClient.ts';

const API_BASE = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/$/, '');

function useNativeDirect(): boolean {
  return Capacitor.isNativePlatform() && !API_BASE;
}

function buildApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class CcSessionExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CcSessionExpiredError';
  }
}

export class CcApiError extends Error {
  data?: { msg?: string; existing?: { id: number; title: string } | null };
  constructor(
    message: string,
    data?: { msg?: string; existing?: { id: number; title: string } | null },
  ) {
    super(message);
    this.name = 'CcApiError';
    this.data = data;
  }
}

async function parseJsonReply<T>(res: Response): Promise<T> {
  const text = await res.text().catch(() => '');
  let parsed: { ok?: boolean; data?: T; error?: string; code?: string } = {};
  if (text.trimStart() && !text.trimStart().startsWith('<')) {
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      parsed = {};
    }
  }
  if (res.status === 401 || parsed.code === 'session_expired') {
    throw new CcSessionExpiredError(
      parsed.error || 'Your admin session expired. Please sign in again.',
    );
  }
  if (!res.ok) {
    throw new CcApiError(
      parsed.error ||
        (res.status === 404
          ? 'Control Center API is not available on this static preview link. Use the live preview, Android APK, or Windows EXE.'
          : `Control Center request failed (HTTP ${res.status}).`),
      parsed.data as { msg?: string; existing?: { id: number; title: string } | null } | undefined,
    );
  }
  return (parsed.data !== undefined ? parsed.data : (parsed as unknown)) as T;
}

export async function ccGetConfig(token: string | null): Promise<CcConfig> {
  if (useNativeDirect()) {
    return nativeCcGetConfig();
  }
  if (!token) {
    throw new CcSessionExpiredError('Please sign in with your administrator account.');
  }
  const res = await fetch(buildApiUrl('/api/cc/config'), {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  return parseJsonReply<CcConfig>(res);
}

export async function ccAction<T = unknown>(
  token: string | null,
  op: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  if (useNativeDirect()) {
    return nativeCcAction<T>(op, data);
  }
  if (!token) {
    throw new CcSessionExpiredError('Please sign in with your administrator account.');
  }
  const res = await fetch(buildApiUrl('/api/cc/action'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ op, data }),
  });
  return parseJsonReply<T>(res);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

export async function ccUploadPoster(
  token: string | null,
  file: File,
): Promise<{ id: number; url: string }> {
  if (useNativeDirect()) {
    return nativeCcUpload(file);
  }
  if (!token) {
    throw new CcSessionExpiredError('Please sign in with your administrator account.');
  }
  const base64 = await fileToBase64(file);
  const res = await fetch(buildApiUrl('/api/cc/upload'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      filename: file.name || 'poster.jpg',
      mimeType: file.type || 'image/jpeg',
      base64,
    }),
  });
  return parseJsonReply<{ id: number; url: string }>(res);
}
