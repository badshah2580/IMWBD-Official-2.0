import type {
  DownloadLink,
  EpisodeItem,
  ItemDetail,
  PlayerConfig,
  SeasonItem,
  ServerSource,
} from '../types/imwbd.ts';

const SITE_BASE = 'https://imwbd.zhlaundry.com';

export const DEFAULT_IFRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-presentation';
export const DEFAULT_IFRAME_REFERRER: ReferrerPolicy = 'strict-origin-when-cross-origin';

const ALLOWED_SANDBOX_TOKENS = new Set([
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-presentation',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-downloads',
  'allow-orientation-lock',
  'allow-modals',
]);

const ALLOWED_REFERRER_POLICIES = new Set<ReferrerPolicy>([
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
  'unsafe-url',
]);

export function sanitizeIframeSandbox(raw?: string): string {
  if (typeof raw !== 'string') return DEFAULT_IFRAME_SANDBOX;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_IFRAME_SANDBOX;
  const tokens = trimmed
    .split(/\s+/)
    .filter((token) => ALLOWED_SANDBOX_TOKENS.has(token));
  return tokens.length > 0 ? tokens.join(' ') : DEFAULT_IFRAME_SANDBOX;
}

export function sanitizeIframeReferrer(raw?: string): ReferrerPolicy {
  if (typeof raw !== 'string') return DEFAULT_IFRAME_REFERRER;
  const normalized = raw.trim().toLowerCase() as ReferrerPolicy;
  return ALLOWED_REFERRER_POLICIES.has(normalized)
    ? normalized
    : DEFAULT_IFRAME_REFERRER;
}

function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, SITE_BASE);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeUrl(url: string): string {
  const trimmed = (url || '').trim();
  return isSafeHttpUrl(trimmed) ? trimmed : '';
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&nbsp;/g, ' ');
}

function toOptNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : null;
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function qualityRank(link: Pick<DownloadLink, 'quality' | 'label'>): number {
  const t = `${link.quality || ''} ${link.label || ''}`.toLowerCase();
  const resMatch = t.match(/(\d{3,4})\s?p/);
  if (resMatch) return parseInt(resMatch[1], 10);
  if (/\b(4k|uhd)\b/.test(t)) return 2160;
  if (/\b(2k|qhd)\b/.test(t)) return 1440;
  if (/\b(fhd|full\s?hd)\b/.test(t)) return 1080;
  if (/\bhd\b/.test(t)) return 720;
  return 0;
}

function qualityLabel(rank: number): string {
  if (rank >= 2160) return '4K 2160p';
  return rank > 0 ? `${rank}p` : 'Other';
}

export function sortLinksLikeTheme(links: DownloadLink[], byQuality: boolean): DownloadLink[] {
  const rows = links.map((l, idx) => {
    const lab = l.label || '';
    let sn = typeof l.season === 'number' ? l.season : 0;
    let en = typeof l.episode === 'number' ? l.episode : 0;
    if (!sn && !en) {
      const seMatch = lab.match(/S(\d+)\s?E(\d+)/i);
      const sOnly = lab.match(/S(\d+)\b/i);
      if (seMatch) {
        sn = parseInt(seMatch[1], 10);
        en = parseInt(seMatch[2], 10);
      } else if (sOnly) {
        sn = parseInt(sOnly[1], 10);
      }
    }
    const szMatch = (l.size || '').match(/(\d+(?:\.\d+)?)\s?(GB|MB)/i);
    const sz = szMatch
      ? parseFloat(szMatch[1]) * (szMatch[2].toUpperCase() === 'GB' ? 1024 : 1)
      : 0;
    const rk = qualityRank(l);
    return { sn, en, rk, sz, idx, link: { ...l, qualityGroup: l.qualityGroup || qualityLabel(rk) } };
  });

  rows.sort((a, b) => {
    if (byQuality) {
      if (a.rk !== b.rk) return b.rk - a.rk;
      if (a.sn !== b.sn) return a.sn - b.sn;
      if (a.en !== b.en) return a.en - b.en;
      return a.idx - b.idx;
    }
    if (a.sn !== b.sn) return a.sn - b.sn;
    if (a.en !== b.en) return a.en - b.en;
    if (a.rk !== b.rk) return b.rk - a.rk;
    if (a.sz !== b.sz) return b.sz - a.sz;
    return a.idx - b.idx;
  });

  return rows.map((r) => r.link);
}

function normalizeServer(raw: Partial<ServerSource>): ServerSource | null {
  const url = sanitizeUrl(decodeEntities(String(raw.url || '')));
  const directUrl = sanitizeUrl(decodeEntities(String(raw.direct_url || '')));
  const finalUrl = url || directUrl;
  if (!finalUrl) return null;
  const server: ServerSource = {
    name: decodeEntities(String(raw.name || 'Server')).trim() || 'Server',
    url: finalUrl,
  };
  if (directUrl) server.direct_url = directUrl;
  return server;
}

function normalizeLink(raw: Partial<DownloadLink> & { raw_url?: string }): DownloadLink | null {
  const directUrl = sanitizeUrl(decodeEntities(String(raw.direct_url || raw.raw_url || '')));
  const url = sanitizeUrl(decodeEntities(String(raw.url || ''))) || directUrl;
  if (!url) return null;
  const label = decodeEntities(String(raw.label || 'Download')).trim() || 'Download';
  const quality = decodeEntities(String(raw.quality || ''));
  const lang = decodeEntities(String(raw.lang || ''));
  const size = decodeEntities(String(raw.size || ''));
  const season = toOptNumber(raw.season);
  const episode = toOptNumber(raw.episode);
  const episodeTo = toOptNumber(raw.episode_to);
  const isRange =
    episode !== null && episodeTo !== null && episodeTo > episode;
  const zip = toBool(raw.zip) || isRange || /\bzip\b/i.test(label);

  return {
    ...raw,
    label,
    url,
    ...(directUrl ? { direct_url: directUrl } : {}),
    quality,
    lang,
    size,
    ...(season !== null ? { season } : {}),
    ...(episode !== null ? { episode } : {}),
    ...(episodeTo !== null ? { episode_to: episodeTo } : {}),
    ...(zip ? { zip: true } : {}),
  };
}

function formatEpisodeCode(seasonNum: number, epNum: number): string {
  const s = String(Math.max(1, seasonNum)).padStart(2, '0');
  const e = String(Math.max(0, epNum)).padStart(2, '0');
  return `S${s}E${e}`;
}

function normalizeSeason(raw: unknown, fallbackSeason = 1): SeasonItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const seasonNum =
    toOptNumber(obj.season ?? obj.number ?? obj.season_number) ?? fallbackSeason;
  const rawEpisodes = Array.isArray(obj.episodes) ? obj.episodes : [];
  const episodes: EpisodeItem[] = rawEpisodes
    .map((entry, idx): EpisodeItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const ep = entry as Record<string, unknown>;
      const epNum = toOptNumber(ep.episode ?? ep.number) ?? idx + 1;
      const code =
        decodeEntities(String(ep.code || '')).trim() ||
        formatEpisodeCode(seasonNum, epNum);
      const servers = (Array.isArray(ep.servers) ? ep.servers : [])
        .map((s) => normalizeServer((s || {}) as Partial<ServerSource>))
        .filter((s): s is ServerSource => s !== null);
      const links = (Array.isArray(ep.links) ? ep.links : [])
        .map((l) => normalizeLink((l || {}) as Partial<DownloadLink>))
        .filter((l): l is DownloadLink => l !== null);

      return {
        episode: epNum,
        code,
        name: decodeEntities(String(ep.name || ep.title || `Episode ${epNum}`)).trim(),
        overview: decodeEntities(String(ep.overview || ep.plot || '')).trim(),
        air_date: decodeEntities(String(ep.air_date || '')).trim(),
        still: sanitizeUrl(decodeEntities(String(ep.still || ''))),
        servers,
        links: sortLinksLikeTheme(links, true),
      };
    })
    .filter((ep): ep is EpisodeItem => ep !== null)
    .sort((a, b) => a.episode - b.episode);

  if (episodes.length === 0) return null;

  const rawName = decodeEntities(String(obj.name || '')).trim();
  return {
    season: seasonNum,
    ...(rawName ? { name: rawName } : {}),
    episodes,
  };
}

function normalizePlayerConfig(raw: unknown): PlayerConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const sandbox = sanitizeIframeSandbox(
    typeof obj.sandbox === 'string' ? obj.sandbox : undefined,
  );
  const referrer = sanitizeIframeReferrer(
    typeof obj.referrer === 'string' ? obj.referrer : undefined,
  );
  return { sandbox, referrer };
}

export function normalizePrimaryDetail(primary: ItemDetail): ItemDetail {
  const servers = (Array.isArray(primary.servers) ? primary.servers : [])
    .map((s) => normalizeServer(s || {}))
    .filter((s): s is ServerSource => s !== null);

  const rawLinks = (Array.isArray(primary.links) ? primary.links : [])
    .map((l) => normalizeLink(l || {}))
    .filter((l): l is DownloadLink => l !== null);
  const links = sortLinksLikeTheme(rawLinks, primary.type === 'tvshows');

  const rawPacks = (Array.isArray(primary.packs) ? primary.packs : [])
    .map((l): DownloadLink | null => {
      const normalized = normalizeLink(l || {});
      return normalized ? { ...normalized, zip: true } : null;
    })
    .filter((l): l is DownloadLink => l !== null);
  const packs = sortLinksLikeTheme(rawPacks, true);

  const itemSeason = toOptNumber(primary.season);
  const rawSeasons = Array.isArray(primary.seasons) ? primary.seasons : [];
  const seasons = rawSeasons
    .map((s, idx) => normalizeSeason(s, itemSeason ?? idx + 1))
    .filter((s): s is SeasonItem => s !== null)
    .sort((a, b) => a.season - b.season);

  const hasEpisodeMedia = seasons.some((s) =>
    s.episodes.some((ep) => ep.servers.length > 0 || ep.links.length > 0),
  );

  const player = normalizePlayerConfig(primary.player);

  return {
    ...primary,
    title: decodeEntities(primary.title || ''),
    plot: decodeEntities(primary.plot || ''),
    servers,
    links,
    ...(itemSeason !== null ? { season: itemSeason } : {}),
    ...(seasons.length > 0 ? { seasons } : {}),
    ...(packs.length > 0 ? { packs } : {}),
    ...(player ? { player } : {}),
    soon:
      servers.length === 0 &&
      links.length === 0 &&
      packs.length === 0 &&
      !hasEpisodeMedia,
  };
}
