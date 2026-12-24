import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { DEFAULT_APP_ADS, type AppAdsConfig } from '../src/types/appAds.ts';
import { getWpSessionByAuthHeader } from './auth.ts';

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
    enabled: Boolean(obj.enabled),
    interstitialCode: sanitizeCode(obj.interstitialCode),
    interstitialLink: sanitizeLink(obj.interstitialLink),
    step1Code: sanitizeCode(obj.step1Code),
    step1Link: sanitizeLink(obj.step1Link),
    step2Code: sanitizeCode(obj.step2Code),
    step2Link: sanitizeLink(obj.step2Link),
    step3Code: sanitizeCode(obj.step3Code),
    step3Link: sanitizeLink(obj.step3Link),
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

export async function handleGetAppAds(_req: Request, res: Response): Promise<void> {
  const cfg = await readAppAds();
  res.setHeader('Cache-Control', 'no-store');
  res.json(cfg);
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

  try {
    await writeAppAds(next);
    res.json({ ok: true, config: next });
  } catch {
    res.status(500).json({ error: 'Could not save app ad settings.' });
  }
}
