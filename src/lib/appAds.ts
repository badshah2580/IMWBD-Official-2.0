import { Capacitor } from '@capacitor/core';
import { DEFAULT_APP_ADS, type AppAdsConfig } from '../types/appAds.ts';
import { nativeGetAppAds, nativeSaveAppAds } from './nativeWpClient.ts';

const STORAGE_KEY = 'imwbd_app_ads_v1';
const UPDATE_EVENT = 'imwbd:app-ads-updated';
const API_BASE = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/$/, '');

const MAX_CODE_LEN = 30_000;
const MAX_LINK_LEN = 2_000;
const MAX_DOMAINS_LEN = 4_000;

export function parseShortenerDomains(raw: string): string[] {
  if (!raw) return [];
  const parts = raw.split(/[\s,;]+/);
  const seen = new Set<string>();
  for (const part of parts) {
    let token = part.trim().toLowerCase();
    if (!token) continue;
    token = token.replace(/^\*\./, '');
    if (/^https?:\/\//i.test(token)) {
      try {
        token = new URL(token).hostname.toLowerCase();
      } catch {
        continue;
      }
    } else {
      token = token.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
    }
    token = token.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
    if (!token || !token.includes('.') || /[^a-z0-9.-]/.test(token)) continue;
    seen.add(token);
  }
  return Array.from(seen);
}

export function sanitizeHttpUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function isPlainImageUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed || /[\s<>]/.test(trimmed)) return false;
  const safe = sanitizeHttpUrl(trimmed);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    return /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function normalizeAppAdsConfig(raw: unknown): AppAdsConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_ADS };
  }
  const obj = raw as Record<string, unknown>;
  const str = (key: string, max: number) =>
    typeof obj[key] === 'string' ? obj[key].trim().slice(0, max) : '';

  return {
    enabled:
      obj.enabled === true ||
      obj.enabled === 1 ||
      obj.enabled === '1' ||
      obj.enabled === 'true',
    interstitialCode: str('interstitialCode', MAX_CODE_LEN),
    interstitialLink: sanitizeHttpUrl(str('interstitialLink', MAX_LINK_LEN)),
    step1Code: str('step1Code', MAX_CODE_LEN),
    step1Link: sanitizeHttpUrl(str('step1Link', MAX_LINK_LEN)),
    step2Code: str('step2Code', MAX_CODE_LEN),
    step2Link: sanitizeHttpUrl(str('step2Link', MAX_LINK_LEN)),
    step3Code: str('step3Code', MAX_CODE_LEN),
    step3Link: sanitizeHttpUrl(str('step3Link', MAX_LINK_LEN)),
    shortenerDomains: str('shortenerDomains', MAX_DOMAINS_LEN),
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
  };
}

export function hasActiveAppAds(cfg: AppAdsConfig | null | undefined): boolean {
  if (!cfg || !cfg.enabled) return false;
  return Boolean(
    cfg.interstitialCode.trim() ||
      sanitizeHttpUrl(cfg.interstitialLink) ||
      cfg.step1Code.trim() ||
      sanitizeHttpUrl(cfg.step1Link) ||
      cfg.step2Code.trim() ||
      sanitizeHttpUrl(cfg.step2Link) ||
      cfg.step3Code.trim() ||
      sanitizeHttpUrl(cfg.step3Link),
  );
}

export function getCachedAppAds(): AppAdsConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_APP_ADS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_ADS };
    return normalizeAppAdsConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APP_ADS };
  }
}

function setCachedAppAds(cfg: AppAdsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore quota errors
  }
  window.dispatchEvent(new CustomEvent<AppAdsConfig>(UPDATE_EVENT, { detail: cfg }));
}

export function subscribeAppAds(listener: (cfg: AppAdsConfig) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<AppAdsConfig>;
    listener(custom.detail ? normalizeAppAdsConfig(custom.detail) : getCachedAppAds());
  };
  window.addEventListener(UPDATE_EVENT, handler);
  return () => window.removeEventListener(UPDATE_EVENT, handler);
}

function useNativeDirect(): boolean {
  return Capacitor.isNativePlatform() && !API_BASE;
}

export async function fetchAppAds(): Promise<AppAdsConfig> {
  const cached = getCachedAppAds();
  const mergeDomains = (raw: unknown): AppAdsConfig => {
    const normalized = normalizeAppAdsConfig(raw);
    const hasRemoteDomains =
      raw && typeof raw === 'object' && 'shortenerDomains' in (raw as Record<string, unknown>);
    if (!hasRemoteDomains && cached.shortenerDomains) {
      normalized.shortenerDomains = cached.shortenerDomains;
    }
    return normalized;
  };

  if (useNativeDirect()) {
    const data = await nativeGetAppAds();
    if (!data) return cached;
    const normalized = mergeDomains(data);
    setCachedAppAds(normalized);
    return normalized;
  }

  try {
    const res = await fetch(`${API_BASE}/api/app-ads`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return cached;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return cached;
    const data = await res.json();
    const normalized = mergeDomains(data);
    setCachedAppAds(normalized);
    return normalized;
  } catch {
    return cached;
  }
}

export async function saveAppAds(
  token: string | null,
  draft: Omit<AppAdsConfig, 'updatedAt'>,
): Promise<{ config: AppAdsConfig; savedToServer: boolean }> {
  const normalized = normalizeAppAdsConfig({ ...draft, updatedAt: Date.now() });

  if (useNativeDirect()) {
    const savedRaw = await nativeSaveAppAds(normalized);
    const candidate =
      savedRaw && typeof savedRaw === 'object'
        ? 'config' in savedRaw && savedRaw.config && typeof savedRaw.config === 'object'
          ? savedRaw.config
          : 'enabled' in savedRaw
            ? savedRaw
            : normalized
        : normalized;
    const finalCfg = normalizeAppAdsConfig(candidate);
    if (
      !(
        candidate &&
        typeof candidate === 'object' &&
        'shortenerDomains' in (candidate as Record<string, unknown>)
      )
    ) {
      finalCfg.shortenerDomains = normalized.shortenerDomains;
    }
    setCachedAppAds(finalCfg);
    return { config: finalCfg, savedToServer: true };
  }

  if (!token) {
    setCachedAppAds(normalized);
    return { config: normalized, savedToServer: false };
  }

  const res = await fetch(`${API_BASE}/api/app-ads`, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(normalized),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = 'Could not save app ad settings.';
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const savedJson = await res.json().catch(() => normalized);
  const candidate = savedJson?.config ?? savedJson;
  const finalCfg = normalizeAppAdsConfig(candidate);
  if (
    !(
      candidate &&
      typeof candidate === 'object' &&
      'shortenerDomains' in (candidate as Record<string, unknown>)
    )
  ) {
    finalCfg.shortenerDomains = normalized.shortenerDomains;
  }
  setCachedAppAds(finalCfg);
  return { config: finalCfg, savedToServer: true };
}
