import { Capacitor } from '@capacitor/core';
import type { LiveTvChannel } from '../types/imwbd.ts';
import { getApiBase } from './apiBase.ts';
import { nativeGetLiveTv } from './nativeWpClient.ts';

const API_BASE = getApiBase();
const CACHE_TTL_MS = 5 * 60_000;
const FAV_KEY = 'imwbd_livetv_favorites_v1';
const RECENT_KEY = 'imwbd_livetv_recent_v1';

let cachedChannels: LiveTvChannel[] | null = null;
let cachedAt = 0;

function useNativeDirect(): boolean {
  return Capacitor.isNativePlatform() && !API_BASE;
}

export async function getLiveTvChannels(forceRefresh = false): Promise<LiveTvChannel[]> {
  if (!forceRefresh && cachedChannels && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedChannels;
  }

  let channels: LiveTvChannel[];
  if (useNativeDirect()) {
    channels = await nativeGetLiveTv();
  } else {
    const res = await fetch(
      `${API_BASE}/api/imwbd/livetv${forceRefresh ? '?refresh=1' : ''}`,
      {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      },
    );
    const data = (await res.json().catch(() => null)) as {
      success?: boolean;
      channels?: LiveTvChannel[];
      error?: string;
    } | null;
    if (!res.ok || !data?.success || !Array.isArray(data.channels)) {
      throw new Error(data?.error || 'Could not load live TV channels.');
    }
    channels = data.channels;
  }

  cachedChannels = channels;
  cachedAt = Date.now();
  return channels;
}

export function getLiveTvFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleLiveTvFavorite(url: string): string[] {
  const current = getLiveTvFavorites();
  const next = current.includes(url)
    ? current.filter((u) => u !== url)
    : [url, ...current].slice(0, 120);
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function getLiveTvRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

export function recordLiveTvRecent(url: string): string[] {
  const current = getLiveTvRecent();
  const next = [url, ...current.filter((u) => u !== url)].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
