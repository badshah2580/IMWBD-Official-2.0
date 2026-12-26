import { Capacitor } from '@capacitor/core';
import type { CardItem } from '../types/imwbd.ts';
import { getList } from './api.ts';
import {
  nativeCheckMovieRequestStatus,
  nativeSubmitMovieRequest,
  type WpRequestStatusResponse,
  type WpRequestSubmitResponse,
} from './nativeWpClient.ts';

const API_BASE = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/$/, '');

function useNativeDirect(): boolean {
  return Capacitor.isNativePlatform() && !API_BASE;
}

export type RequestMediaKind = 'movies' | 'tvshows';
export type RequestSubmitResult = WpRequestSubmitResponse;
export type RequestStatusResult = WpRequestStatusResponse;

export async function submitMovieRequest(payload: {
  title: string;
  kind: RequestMediaKind;
  ts: number;
}): Promise<RequestSubmitResult> {
  if (useNativeDirect()) {
    return nativeSubmitMovieRequest(payload);
  }

  const res = await fetch(`${API_BASE}/api/imwbd/request/submit`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => null)) as (RequestSubmitResult & { error?: string }) | null;
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error || data?.msg || 'Could not submit request. Please try again.');
  }
  return data;
}

export async function checkMovieRequestStatus(payload: {
  id: number;
  token: string;
}): Promise<RequestStatusResult> {
  if (useNativeDirect()) {
    return nativeCheckMovieRequestStatus(payload);
  }

  const res = await fetch(`${API_BASE}/api/imwbd/request/status`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => null)) as (RequestStatusResult & { error?: string }) | null;
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error || data?.msg || 'Unknown request.');
  }
  return data;
}

function normalizeUrlPath(raw: string): string {
  try {
    return new URL(raw).pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return '';
  }
}

function slugToQuery(url: string, fallbackTitle: string): string {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    const cleaned = decodeURIComponent(seg).replace(/[-_]+/g, ' ').trim();
    if (cleaned.length >= 2) return cleaned;
  } catch {
    // ignore
  }
  return fallbackTitle.replace(/https?:\/\/\S+/gi, '').trim();
}

export async function resolveRequestUrlToCard(
  url: string,
  fallbackTitle: string,
  kind: RequestMediaKind,
): Promise<CardItem | null> {
  const targetPath = normalizeUrlPath(url);
  const query = slugToQuery(url, fallbackTitle);
  const queries = Array.from(new Set([query, fallbackTitle.trim()].filter((s) => s.length >= 2)));

  for (const q of queries) {
    try {
      const res = await getList({ type: kind, q, per_page: 12 });
      const exact = targetPath
        ? res.items.find((item) => item.web_url && normalizeUrlPath(item.web_url) === targetPath)
        : undefined;
      if (exact) return exact;
      if (res.items.length === 1) return res.items[0];
    } catch {
      // try next query
    }
  }

  try {
    const res = await getList({ type: 'all', q: query || fallbackTitle, per_page: 12 });
    const exact = targetPath
      ? res.items.find((item) => item.web_url && normalizeUrlPath(item.web_url) === targetPath)
      : undefined;
    if (exact) return exact;
  } catch {
    // ignore
  }

  return null;
}
