import { Capacitor, registerPlugin } from '@capacitor/core';
import { getCachedAppAds, parseShortenerDomains } from './appAds.ts';

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadEntry {
  id: string;
  title: string;
  filename: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  speedBps: number;
  status: DownloadStatus;
  error?: string;
  startedAt: number;
  updatedAt: number;
  completedAt?: number;
  source: 'electron' | 'android' | 'web';
}

export interface ViewerState {
  url: string;
  title: string;
}

export interface DesktopDownloadsBridge {
  isElectron: boolean;
  platform: string;
  openDownloadLink?: (payload: { url: string; title: string; allowAdsHosts?: string[] }) => Promise<void>;
  startDownload?: (payload: { url: string; title: string; filename?: string }) => Promise<{ id: string }>;
  pauseDownload?: (id: string) => Promise<void>;
  resumeDownload?: (id: string) => Promise<void>;
  cancelDownload?: (id: string) => Promise<void>;
  openFile?: (id: string) => Promise<boolean>;
  showInFolder?: (id: string) => Promise<boolean>;
  openDownloadsFolder?: () => Promise<boolean>;
  listDownloads?: () => Promise<DownloadEntry[]>;
  onDownloadUpdate?: (cb: (entry: DownloadEntry) => void) => () => void;
  onOpenDownloads?: (cb: () => void) => () => void;
}

interface IMWBDDownloadsPlugin {
  openViewer(options: { url: string; title: string; allowAdsHosts?: string[] }): Promise<{ ok: boolean }>;
  closeViewer(): Promise<void>;
  startDownload(options: {
    url: string;
    title: string;
    filename?: string;
    userAgent?: string;
    cookies?: string;
    mimeType?: string;
  }): Promise<DownloadEntry>;
  cancelDownload(options: { id: string }): Promise<{ ok: boolean }>;
  openFile(options: { id: string }): Promise<{ ok: boolean }>;
  openDownloadsFolder(): Promise<{ ok: boolean }>;
  getDownloads(): Promise<{ items: DownloadEntry[] }>;
  setLandscapeFullscreen(options: { enabled: boolean }): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (entry: DownloadEntry) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'openDownloads',
    listenerFunc: () => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const AndroidDownloads = registerPlugin<IMWBDDownloadsPlugin>('IMWBDDownloads');

const STORAGE_KEY = 'imwbd_downloads_v1';
const MAX_HISTORY = 120;

let entries: DownloadEntry[] = loadStoredEntries();
let viewer: ViewerState | null = null;
let initialized = false;
let openDownloadsHandler: (() => void) | null = null;

const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

function getDesktopBridge(): DesktopDownloadsBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { imwbdDesktop?: DesktopDownloadsBridge };
  if (w.imwbdDesktop?.isElectron) return w.imwbdDesktop;
  return null;
}

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (getDesktopBridge()) return false;
  if (Capacitor.isNativePlatform()) return true;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return coarse || mobileUa;
}

export async function setMobileFullscreenOrientation(landscape: boolean): Promise<void> {
  if (!isMobileDevice()) return;

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      await AndroidDownloads.setLandscapeFullscreen({ enabled: landscape });
    } catch {
      // fall through to web API
    }
  }

  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
          unlock?: () => void;
        })
      | undefined;
    if (!orientation) return;
    if (landscape && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
    } else if (!landscape && typeof orientation.unlock === 'function') {
      orientation.unlock();
    }
  } catch {
    // Web orientation lock may be restricted by browser; native Android plugin handles APK rotation
  }
}

export function getDownloadPlatformMode(): 'electron' | 'android' | 'web' {
  if (getDesktopBridge()) return 'electron';
  if (Capacitor.isNativePlatform()) return 'android';
  return 'web';
}

export function getDownloadsFolderLabel(): string {
  const mode = getDownloadPlatformMode();
  if (mode === 'electron') return 'Downloads\\IMWBD Downloads';
  if (mode === 'android') return 'Download/IMWBD Downloads';
  return 'IMWBD Downloads';
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isDirectFileUrl(url: string): boolean {
  return /\.(mp4|mkv|webm|avi|mov|zip|rar|7z|srt|ass)(\?.*)?$/i.test(url);
}

function guessFilename(url: string, title: string): string {
  try {
    const parsed = new URL(url);
    const last = decodeURIComponent(parsed.pathname.split('/').pop() || '').trim();
    if (last && /\.[a-z0-9]{2,5}$/i.test(last)) {
      return last.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    }
  } catch {
    // ignore
  }
  const cleanTitle = (title || 'IMWBD_Download')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 80);
  return cleanTitle || 'IMWBD_Download';
}

function loadStoredEntries(): DownloadEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is DownloadEntry => Boolean(item && typeof item.id === 'string'))
      .map((item) => {
        if (item.status === 'downloading' || item.status === 'queued') {
          return item.source === 'web'
            ? { ...item, status: 'completed' as DownloadStatus }
            : item;
        }
        return item;
      });
  } catch {
    return [];
  }
}

function persistEntries(): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = entries.slice(0, MAX_HISTORY);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

function upsertEntry(incoming: DownloadEntry): void {
  const idx = entries.findIndex((e) => e.id === incoming.id);
  if (idx >= 0) {
    const prev = entries[idx];
    const merged: DownloadEntry = {
      ...prev,
      ...incoming,
      title: incoming.title || prev.title,
      filename: incoming.filename || prev.filename,
      savePath: incoming.savePath || prev.savePath,
      completedAt:
        incoming.status === 'completed'
          ? incoming.completedAt || prev.completedAt || Date.now()
          : prev.completedAt,
    };
    const next = [...entries];
    next[idx] = merged;
    entries = next;
  } else {
    entries = [incoming, ...entries].slice(0, MAX_HISTORY);
  }
  persistEntries();
  notify();
}

export function initDownloadsBridge(onOpenDownloads: () => void): () => void {
  openDownloadsHandler = onOpenDownloads;
  if (initialized) {
    return () => {
      if (openDownloadsHandler === onOpenDownloads) {
        openDownloadsHandler = null;
      }
    };
  }
  initialized = true;

  const desktop = getDesktopBridge();
  if (desktop) {
    desktop.listDownloads?.().then((list) => {
      if (Array.isArray(list)) {
        list.forEach((item) => upsertEntry(item));
      }
    }).catch(() => {});

    desktop.onDownloadUpdate?.((entry) => {
      upsertEntry(entry);
    });
    desktop.onOpenDownloads?.(() => {
      openDownloadsHandler?.();
    });
  } else if (Capacitor.isNativePlatform()) {
    AndroidDownloads.getDownloads()
      .then((res) => {
        if (Array.isArray(res?.items)) {
          res.items.forEach((item) => upsertEntry(item));
        }
      })
      .catch(() => {});

    AndroidDownloads.addListener('downloadProgress', (entry) => {
      upsertEntry(entry);
    }).catch(() => {});

    AndroidDownloads.addListener('openDownloads', () => {
      openDownloadsHandler?.();
    }).catch(() => {});
  }

  return () => {
    if (openDownloadsHandler === onOpenDownloads) {
      openDownloadsHandler = null;
    }
  };
}

export function subscribeDownloads(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDownloadsSnapshot(): {
  items: DownloadEntry[];
  viewer: ViewerState | null;
  activeCount: number;
} {
  let activeCount = 0;
  for (const item of entries) {
    if (item.status === 'downloading' || item.status === 'queued' || item.status === 'paused') {
      activeCount += 1;
    }
  }
  return { items: entries, viewer, activeCount };
}

export function closeInAppViewer(): void {
  viewer = null;
  notify();
  if (Capacitor.isNativePlatform()) {
    AndroidDownloads.closeViewer().catch(() => {});
  }
}

export function recordWebDownloadEntry(url: string, title: string): void {
  if (!isSafeHttpUrl(url)) return;
  const id = `web-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const filename = guessFilename(url, title);
  const now = Date.now();
  upsertEntry({
    id,
    title: (title || filename).trim(),
    filename,
    url,
    savePath: `IMWBD Downloads/${filename}`,
    receivedBytes: 0,
    totalBytes: 0,
    speedBps: 0,
    status: 'completed',
    startedAt: now,
    updatedAt: now,
    completedAt: now,
    source: 'web',
  });
}

export async function openInAppViewer(url: string, title: string): Promise<void> {
  if (!isSafeHttpUrl(url)) return;
  const cleanTitle = (title || 'IMWBD Admin').trim();
  const mode = getDownloadPlatformMode();
  const allowAdsHosts = parseShortenerDomains(getCachedAppAds().shortenerDomains);

  if (mode === 'electron') {
    const desktop = getDesktopBridge();
    if (desktop?.openDownloadLink) {
      await desktop.openDownloadLink({ url, title: cleanTitle, allowAdsHosts });
      return;
    }
  }

  if (mode === 'android') {
    try {
      await AndroidDownloads.openViewer({ url, title: cleanTitle, allowAdsHosts });
      return;
    } catch {
      // fall through to web modal
    }
  }

  viewer = { url, title: cleanTitle };
  notify();
}

export async function handleInAppDownloadLink(url: string, title: string): Promise<void> {
  if (!isSafeHttpUrl(url)) return;
  const cleanTitle = (title || 'Download').trim();
  const mode = getDownloadPlatformMode();
  const allowAdsHosts = parseShortenerDomains(getCachedAppAds().shortenerDomains);

  if (mode === 'electron') {
    const desktop = getDesktopBridge();
    if (!desktop) return;
    if (isDirectFileUrl(url) && desktop.startDownload) {
      await desktop.startDownload({
        url,
        title: cleanTitle,
        filename: guessFilename(url, cleanTitle),
      });
      openDownloadsHandler?.();
      return;
    }
    if (desktop.openDownloadLink) {
      await desktop.openDownloadLink({ url, title: cleanTitle, allowAdsHosts });
      return;
    }
  }

  if (mode === 'android') {
    try {
      if (isDirectFileUrl(url)) {
        const entry = await AndroidDownloads.startDownload({
          url,
          title: cleanTitle,
          filename: guessFilename(url, cleanTitle),
        });
        if (entry?.id) upsertEntry(entry);
        openDownloadsHandler?.();
        return;
      }
      await AndroidDownloads.openViewer({ url, title: cleanTitle, allowAdsHosts });
      return;
    } catch {
      // Fall through to in-app web modal if native call unavailable
    }
  }

  // Web preview fallback
  if (isDirectFileUrl(url)) {
    const id = `web-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const filename = guessFilename(url, cleanTitle);
    const now = Date.now();
    upsertEntry({
      id,
      title: cleanTitle,
      filename,
      url,
      savePath: `IMWBD Downloads/${filename}`,
      receivedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      status: 'completed',
      startedAt: now,
      updatedAt: now,
      completedAt: now,
      source: 'web',
    });
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    openDownloadsHandler?.();
    return;
  }

  viewer = { url, title: cleanTitle };
  notify();
}

export async function pauseDownload(id: string): Promise<void> {
  const desktop = getDesktopBridge();
  if (desktop?.pauseDownload) {
    await desktop.pauseDownload(id);
  }
}

export async function resumeDownload(id: string): Promise<void> {
  const desktop = getDesktopBridge();
  if (desktop?.resumeDownload) {
    await desktop.resumeDownload(id);
  }
}

export async function cancelDownload(id: string): Promise<void> {
  const item = entries.find((e) => e.id === id);
  if (!item) return;

  if (item.source === 'electron') {
    const desktop = getDesktopBridge();
    await desktop?.cancelDownload?.(id);
  } else if (item.source === 'android') {
    await AndroidDownloads.cancelDownload({ id }).catch(() => {});
  }
  upsertEntry({ ...item, status: 'cancelled', speedBps: 0, updatedAt: Date.now() });
}

export async function retryDownload(entry: DownloadEntry): Promise<void> {
  await handleInAppDownloadLink(entry.url, entry.title);
}

export async function openDownloadedFile(entry: DownloadEntry): Promise<boolean> {
  if (entry.source === 'electron') {
    const desktop = getDesktopBridge();
    return Boolean(await desktop?.openFile?.(entry.id));
  }
  if (entry.source === 'android') {
    const res = await AndroidDownloads.openFile({ id: entry.id }).catch(() => ({ ok: false }));
    return Boolean(res?.ok);
  }
  return false;
}

export async function showDownloadedInFolder(entry: DownloadEntry): Promise<boolean> {
  if (entry.source === 'electron') {
    const desktop = getDesktopBridge();
    return Boolean(await desktop?.showInFolder?.(entry.id));
  }
  return openDownloadsFolder();
}

export async function openDownloadsFolder(): Promise<boolean> {
  const mode = getDownloadPlatformMode();
  if (mode === 'electron') {
    const desktop = getDesktopBridge();
    return Boolean(await desktop?.openDownloadsFolder?.());
  }
  if (mode === 'android') {
    const res = await AndroidDownloads.openDownloadsFolder().catch(() => ({ ok: false }));
    return Boolean(res?.ok);
  }
  return false;
}

export function removeDownload(id: string): void {
  entries = entries.filter((e) => e.id !== id);
  persistEntries();
  notify();
}

export function clearCompletedDownloads(): void {
  entries = entries.filter(
    (e) => e.status === 'downloading' || e.status === 'queued' || e.status === 'paused',
  );
  persistEntries();
  notify();
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  const fixed = val >= 100 || idx === 0 ? 0 : val >= 10 ? 1 : 2;
  return `${val.toFixed(fixed)} ${units[idx]}`;
}
