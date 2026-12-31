import { Capacitor, registerPlugin } from '@capacitor/core';
import type { LiveTvChannel } from '../types/imwbd.ts';
import { getApiBase } from './apiBase.ts';
import { nativeGetLiveTv } from './nativeWpClient.ts';

interface IMWBDLiveTvPlugin {
  play(options: {
    url: string;
    title: string;
    group?: string;
    index?: number;
    channels?: Array<{ name: string; group: string; url: string }>;
  }): Promise<{ ok: boolean }>;
  close(): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'channelChanged',
    listenerFunc: (data: { url: string; name: string; group: string; index: number }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'playerError',
    listenerFunc: (data: { url?: string; name?: string; code: string; message: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeLiveTv = registerPlugin<IMWBDLiveTvPlugin>('IMWBDLiveTv');
const MAX_NATIVE_PLAYLIST = 400;

export function isNativeLiveTvAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function openNativeLiveTv(
  channel: LiveTvChannel,
  pool: LiveTvChannel[],
): Promise<void> {
  const sourcePool = pool.length > 0 ? pool : [channel];
  const fullIndex = Math.max(
    0,
    sourcePool.findIndex((c) => c.url === channel.url),
  );
  let sliceStart = 0;
  let sliceEnd = sourcePool.length;
  if (sourcePool.length > MAX_NATIVE_PLAYLIST) {
    const half = Math.floor(MAX_NATIVE_PLAYLIST / 2);
    sliceStart = Math.max(0, fullIndex - half);
    sliceEnd = Math.min(sourcePool.length, sliceStart + MAX_NATIVE_PLAYLIST);
    if (sliceEnd - sliceStart < MAX_NATIVE_PLAYLIST) {
      sliceStart = Math.max(0, sliceEnd - MAX_NATIVE_PLAYLIST);
    }
  }
  const trimmed = sourcePool.slice(sliceStart, sliceEnd).map((c) => ({
    name: c.name,
    group: c.group,
    url: c.url,
  }));
  const index = Math.max(0, fullIndex - sliceStart);
  await NativeLiveTv.play({
    url: channel.url,
    title: channel.name,
    group: channel.group,
    index,
    channels: trimmed,
  });
}

export async function closeNativeLiveTv(): Promise<void> {
  if (!isNativeLiveTvAvailable()) return;
  await NativeLiveTv.close().catch(() => {});
}

export function subscribeNativeLiveTv(handlers: {
  onChannelChanged?: (data: { url: string; name: string; group: string; index: number }) => void;
  onPlayerError?: (data: { url?: string; name?: string; code: string; message: string }) => void;
}): () => void {
  if (!isNativeLiveTvAvailable()) return () => {};
  const removers: Array<Promise<{ remove: () => Promise<void> }>> = [];
  if (handlers.onChannelChanged) {
    removers.push(NativeLiveTv.addListener('channelChanged', handlers.onChannelChanged));
  }
  if (handlers.onPlayerError) {
    removers.push(NativeLiveTv.addListener('playerError', handlers.onPlayerError));
  }
  return () => {
    for (const p of removers) {
      p.then((h) => h.remove()).catch(() => {});
    }
  };
}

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
