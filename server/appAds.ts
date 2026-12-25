import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { DEFAULT_APP_ADS, type AppAdsConfig } from '../src/types/appAds.ts';
import { fetchWithTimeout, getWpSessionByAuthHeader } from './auth.ts';
import { executeCcAction } from './controlCenter.ts';

const SITE_BASE = 'https://imwbd.zhlaundry.com';
const WP_APP_ADS_URL = `${SITE_BASE}/wp-json/imwbd/v1/app-ads`;

const resolvedDir =
  typeof __dirname === 'string' && __dirname
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const DATA_DIR = process.env.IMWBD_DATA_DIR
  ? path.resolve(process.env.IMWBD_DATA_DIR)
  : path.resolve(resolvedDir, '..', '.data');

const APP_ADS_FILE = path.resolve(DATA_DIR, 'app-ads.json');
if (!APP_ADS_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid app-ads storage path.');
}

const MAX_CODE_LEN = 30_000;
const MAX_LINK_LEN = 2_000;
const MAX_DOMAINS_LEN = 4_000;

function sanitizeLink(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, MAX_LINK_LEN);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function sanitizeCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, MAX_CODE_LEN);
}

function normalizeConfig(raw: unknown): AppAdsConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_ADS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled:
      obj.enabled === true ||
      obj.enabled === 1 ||
      obj.enabled === '1' ||
      obj.enabled === 'true',
    interstitialCode: sanitizeCode(obj.interstitialCode),
    interstitialLink: sanitizeLink(obj.interstitialLink),
    step1Code: sanitizeCode(obj.step1Code),
    step1Link: sanitizeLink(obj.step1Link),
    step2Code: sanitizeCode(obj.step2Code),
    step2Link: sanitizeLink(obj.step2Link),
    step3Code: sanitizeCode(obj.step3Code),
    step3Link: sanitizeLink(obj.step3Link),
    shortenerDomains:
      typeof obj.shortenerDomains === 'string'
        ? obj.shortenerDomains.trim().slice(0, MAX_DOMAINS_LEN)
        : '',
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
  };
}

async function readAppAds(): Promise<AppAdsConfig> {
  try {
    const raw = await fs.readFile(APP_ADS_FILE, 'utf8');
    return normalizeConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APP_ADS };
  }
}

async function writeAppAds(config: AppAdsConfig): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = path.resolve(DATA_DIR, `.app-ads.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp file path.');
  }
  await fs.writeFile(tmpFile, JSON.stringify(config, null, 2), 'utf8');
  await fs.rename(tmpFile, APP_ADS_FILE);
}

async function fetchWpAppAds(): Promise<AppAdsConfig | null> {
  try {
    const res = await fetchWithTimeout(
      `${WP_APP_ADS_URL}?_t=${Date.now()}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'IMWBD-App/2.0',
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
          Cookie: 'hc_js_gate=1',
        },
      },
      8000,
    );
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    const parsed = (await res.json()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if ('code' in (parsed as Record<string, unknown>)) return null;
    return normalizeConfig(parsed);
  } catch {
    return null;
  }
}

export async function handleGetAppAds(_req: Request, res: Response): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const cached = await readAppAds();
  const remote = await fetchWpAppAds();
  if (remote) {
    if (!remote.shortenerDomains && cached.shortenerDomains) {
      remote.shortenerDomains = cached.shortenerDomains;
    }
    await writeAppAds(remote).catch(() => {});
    res.json(remote);
    return;
  }
  res.json(cached);
}

export async function handleSaveAppAds(req: Request, res: Response): Promise<void> {
  const found = getWpSessionByAuthHeader(req.headers.authorization);
  if (!found) {
    res.status(401).json({
      error: 'Your admin session expired. Please sign in again.',
      code: 'session_expired',
    });
    return;
  }
  if (found.session.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access is required.' });
    return;
  }

  const next = normalizeConfig({
    ...(req.body && typeof req.body === 'object' ? req.body : {}),
    updatedAt: Date.now(),
  });

  const reply = await executeCcAction(
    found.sid,
    found.session,
    'ads_save',
    next as unknown as Record<string, unknown>,
  );

  if (reply.networkError) {
    res.status(502).json({ error: reply.networkError });
    return;
  }

  if (!reply.ok) {
    res.status(reply.staleNonce ? 401 : 400).json({
      error: reply.msg || 'Could not save app ad settings.',
      code: reply.staleNonce ? 'session_expired' : undefined,
    });
    return;
  }

  const rawData = reply.data;
  const candidate =
    rawData && typeof rawData === 'object' && !Array.isArray(rawData)
      ? 'config' in (rawData as Record<string, unknown>) &&
        (rawData as Record<string, unknown>).config &&
        typeof (rawData as Record<string, unknown>).config === 'object'
        ? (rawData as Record<string, unknown>).config
        : 'enabled' in (rawData as Record<string, unknown>)
          ? rawData
          : next
      : next;

  const finalCfg = normalizeConfig(candidate);
  if (
    !(
      candidate &&
      typeof candidate === 'object' &&
      'shortenerDomains' in (candidate as Record<string, unknown>)
    )
  ) {
    finalCfg.shortenerDomains = next.shortenerDomains;
  }
  await writeAppAds(finalCfg).catch(() => {});
  res.json({ ok: true, config: finalCfg });
}
