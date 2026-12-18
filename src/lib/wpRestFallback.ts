import type {
  CardItem,
  CommentItem,
  ConfigResponse,
  DownloadLink,
  HomeResponse,
  ItemDetail,
  ListResponse,
  MediaType,
  MenuSection,
  NamedSlug,
  TaxonomiesResponse,
  TaxonomyTerm,
} from '../types/imwbd.ts';

const SITE_BASE = 'https://imwbd.zhlaundry.com';
const API_V1 = `${SITE_BASE}/wp-json/imwbd/v1`;
const WP_V2 = `${SITE_BASE}/wp-json/wp/v2`;

const DEFAULT_MENU_SECTIONS: MenuSection[] = [
  {
    title: 'Movies',
    tax: 'collections',
    items: [
      'DC, Marvel or Superhero Movies & TV Series',
      'Oscar Winning Movies',
      'Bollywood Hindi',
      'English (Hollywood)',
      'Tamil',
      'Telugu',
      'Malayalam',
      'Kannada',
      'Korean',
      'Japanese & Chinese',
      'Turkish',
      'Spanish',
      'Dual Audio',
      'Hindi Dubbed',
      'HEVC Collection',
      'Tv & Web Series',
      'Pakistani Movies',
      'TV Show',
      'Others',
    ],
  },
  {
    title: 'Genres',
    tax: 'genres',
    items: [
      'Anime',
      'Animation & Cartoon Movies',
      'Action',
      'Adventure',
      'Biography',
      'Comedy',
      'Crime',
      'Documentary',
      'Drama',
      'Fantasy',
      'Horror',
      'Mystery',
      'Psychological',
      'Romance',
      'Sci-Fi',
      'Thriller',
      'Sports',
      'War',
      'Western',
    ],
  },
  {
    title: 'Special Categories',
    tax: 'collections',
    items: [
      'IMDb Top 250 Movies',
      'Oscar Winning Movies',
      'DC, Marvel or Superhero Movies & TV Series',
    ],
  },
];

interface WpPostRaw {
  id: number;
  date: string;
  type: string;
  link: string;
  slug: string;
  title?: { rendered?: string };
  content?: { rendered?: string };
  genres?: number[];
  collections?: number[];
  class_list?: string[];
  _embedded?: {
    'wp:featuredmedia'?: Array<{ source_url?: string }>;
    'wp:term'?: Array<Array<{ id: number; name: string; slug: string; taxonomy: string }>>;
  };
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

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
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

function sortLinksLikeTheme(links: DownloadLink[], byQuality: boolean): DownloadLink[] {
  const rows = links.map((l, idx) => {
    const lab = l.label || '';
    let sn = 0;
    let en = 0;
    const seMatch = lab.match(/S(\d+)\s?E(\d+)/i);
    const sOnly = lab.match(/S(\d+)\b/i);
    if (seMatch) {
      sn = parseInt(seMatch[1], 10);
      en = parseInt(seMatch[2], 10);
    } else if (sOnly) {
      sn = parseInt(sOnly[1], 10);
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

/**
 * Append a per-request cache-buster so LiteSpeed returns fresh CORS headers
 * matching the current browser Origin instead of a cached non-CORS response.
 */
async function fetchPrimaryApi<T>(endpoint: string): Promise<T | null> {
  try {
    const sep = endpoint.includes('?') ? '&' : '?';
    const cb = `_cb=${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const res = await fetch(`${API_V1}${endpoint}${sep}${cb}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!data || typeof data !== 'object' || 'code' in (data as Record<string, unknown>)) {
      return null;
    }
    return data as T;
  } catch {
    return null;
  }
}

function extractMeta(rawTitle: string) {
  const title = decodeEntities(rawTitle).trim();
  const year = title.match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '';
  const bracket = title.match(/\[([^\]]+)\]/)?.[1] || '';
  const language = /dual\s*audio/i.test(title)
    ? bracket || 'Dual Audio'
    : /hindi\s*dubbed/i.test(title)
      ? 'Hindi Dubbed'
      : /bangla/i.test(title)
        ? 'Bangla'
        : /english/i.test(title)
          ? 'English'
          : '';
  const quality = /\bdual\s*audio\b/i.test(title) ? 'Dual Audio' : 'WEB-DL';
  return { title, year, quality, language };
}

function toCard(post: WpPostRaw, animeId = 39): CardItem {
  const meta = extractMeta(post.title?.rendered || 'Untitled');
  const poster = sanitizeUrl(post._embedded?.['wp:featuredmedia']?.[0]?.source_url || '');
  const classList = post.class_list || [];
  const isAnime =
    (post.genres || []).includes(animeId) ||
    classList.some((c) => c.includes('genres-anime') || c.includes('collections-anime'));
  const type: MediaType = post.type === 'tvshows' ? 'tvshows' : 'movies';

  return {
    id: post.id,
    type,
    anime: isAnime,
    title: meta.title,
    poster,
    year: meta.year,
    rating: '',
    quality: meta.quality,
    language: meta.language,
    soon: false,
    date: post.date || '',
    web_url: sanitizeUrl(post.link || ''),
  };
}

function normalizePrimaryDetail(primary: ItemDetail): ItemDetail {
  const servers = (primary.servers || [])
    .map((s) => ({
      name: decodeEntities(s.name || 'Server').trim() || 'Server',
      url: sanitizeUrl(decodeEntities(s.url || '')),
    }))
    .filter((s) => Boolean(s.url));
  const rawLinks = (primary.links || [])
    .map((l) => ({
      ...l,
      label: decodeEntities(l.label || 'Download').trim() || 'Download',
      url: sanitizeUrl(decodeEntities(l.url || '')),
      quality: decodeEntities(l.quality || ''),
      lang: decodeEntities(l.lang || ''),
      size: decodeEntities(l.size || ''),
    }))
    .filter((l) => Boolean(l.url));
  const links = sortLinksLikeTheme(rawLinks, primary.type === 'tvshows');
  return {
    ...primary,
    title: decodeEntities(primary.title || ''),
    plot: decodeEntities(primary.plot || ''),
    servers,
    links,
    soon: servers.length === 0 && links.length === 0,
  };
}

export async function wpFallbackConfig(): Promise<ConfigResponse> {
  const primary = await fetchPrimaryApi<ConfigResponse>('/config');
  if (primary) {
    return {
      ...primary,
      name: 'IMWBD Official',
      accent: '#00b7ba',
      footer_email: primary.footer_email || 'contact@imwbd.com',
      footer_notice:
        primary.footer_notice ||
        'IMWBD.com does not rip or host any files on its servers. All contents are hosted on third-party websites.',
      menu_sections: primary.menu_sections || DEFAULT_MENU_SECTIONS,
    };
  }
  return {
    name: 'IMWBD Official',
    url: `${SITE_BASE}/`,
    accent: '#00b7ba',
    anime: { title: 'Anime', split: true },
    app: {
      version: '2.0.0',
      android: '7.0+',
      updated: '12 Dec 2026',
      download_page: `${SITE_BASE}/app/`,
      apk: `${SITE_BASE}/?imwbd_app_dl=1`,
    },
    telegram: '',
    facebook: '',
    footer_email: 'contact@imwbd.com',
    footer_notice:
      'IMWBD.com does not rip or host any files on its servers. All contents are hosted on third-party websites.',
    menu_sections: DEFAULT_MENU_SECTIONS,
  };
}

export async function wpFallbackTaxonomies(): Promise<TaxonomiesResponse> {
  const primary = await fetchPrimaryApi<TaxonomiesResponse>('/taxonomies');
  if (primary && Array.isArray(primary.genres) && Array.isArray(primary.categories)) {
    return primary;
  }
  const [gRes, cRes] = await Promise.all([
    fetch(`${WP_V2}/genres?per_page=100`),
    fetch(`${WP_V2}/collections?per_page=100`),
  ]);
  const genres = gRes.ok ? ((await gRes.json()) as TaxonomyTerm[]) : [];
  const categories = cRes.ok ? ((await cRes.json()) as TaxonomyTerm[]) : [];
  return {
    genres: genres.filter((g) => g.count > 0).map((g) => ({ ...g, name: decodeEntities(g.name) })),
    categories: categories.filter((c) => c.count > 0).map((c) => ({ ...c, name: decodeEntities(c.name) })),
  };
}

export async function wpFallbackHome(): Promise<HomeResponse> {
  const primary = await fetchPrimaryApi<HomeResponse>('/home');
  if (primary && Array.isArray(primary.movies)) {
    const movies = primary.movies || [];
    const series = primary.series || [];
    const anime = primary.anime || [];
    const updates =
      primary.updates && primary.updates.length > 0
        ? primary.updates
        : [...movies, ...series, ...anime]
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
            .slice(0, 6);
    return {
      slider: primary.slider || [],
      featured: primary.featured || [],
      movies,
      series,
      anime,
      updates,
    };
  }

  const tax = await wpFallbackTaxonomies().catch(() => ({ genres: [], categories: [] }));
  const animeId = tax.genres.find((g) => g.slug === 'anime')?.id || 39;

  const [mRes, sRes, amRes, asRes] = await Promise.all([
    fetch(`${WP_V2}/movies?_embed&genres_exclude=${animeId}&per_page=18`),
    fetch(`${WP_V2}/tvshows?_embed&genres_exclude=${animeId}&per_page=18`),
    fetch(`${WP_V2}/movies?_embed&genres=${animeId}&per_page=12`),
    fetch(`${WP_V2}/tvshows?_embed&genres=${animeId}&per_page=12`),
  ]);

  const movies = (mRes.ok ? ((await mRes.json()) as WpPostRaw[]) : []).map((p) => toCard(p, animeId));
  const series = (sRes.ok ? ((await sRes.json()) as WpPostRaw[]) : []).map((p) => toCard(p, animeId));
  const anime = [
    ...(amRes.ok ? ((await amRes.json()) as WpPostRaw[]) : []),
    ...(asRes.ok ? ((await asRes.json()) as WpPostRaw[]) : []),
  ]
    .map((p) => ({ ...toCard(p, animeId), anime: true }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 14);

  const featured = movies.slice(0, 10);
  const slider = featured.slice(0, 5).map((item) => ({ ...item, backdrop: item.poster }));
  const updates = [...movies, ...series].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  return { slider, featured, movies, series, anime, updates };
}

export async function wpFallbackList(params: {
  type?: string;
  subtype?: string;
  q?: string;
  genre?: string;
  collection?: string;
  year?: string;
  letter?: string;
  sort?: string;
  page?: number;
  per_page?: number;
}): Promise<ListResponse> {
  const isAnimeSubtype = params.type === 'anime' && params.subtype && params.subtype !== 'all';
  if (!params.letter && !isAnimeSubtype) {
    const qs = new URLSearchParams();
    if (params.type) qs.set('type', params.type);
    if (params.q) qs.set('q', params.q);
    if (params.genre) qs.set('genre', params.genre);
    if (params.collection) qs.set('collection', params.collection);
    if (params.year) qs.set('year', params.year);
    if (params.sort) qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    if (params.per_page) qs.set('per_page', String(params.per_page));
    const primary = await fetchPrimaryApi<ListResponse>(`/list?${qs.toString()}`);
    if (primary && Array.isArray(primary.items)) return primary;
  }

  const tax = await wpFallbackTaxonomies().catch(() => ({ genres: [], categories: [] }));
  const animeId = tax.genres.find((g) => g.slug === 'anime')?.id || 39;
  const genreTerm = params.genre ? tax.genres.find((g) => g.slug === params.genre) : undefined;
  const catTerm = params.collection ? tax.categories.find((c) => c.slug === params.collection) : undefined;
  const page = Math.max(1, params.page || 1);
  const perPage = Math.min(40, Math.max(1, params.per_page || 24));
  const type = params.type || 'all';
  const subtype = params.subtype || 'all';

  const fetchEndpoint = async (ep: 'movies' | 'tvshows', isAnimeOnly: boolean, perPageOverride?: number) => {
    const qs = new URLSearchParams({
      _embed: '1',
      per_page: String(perPageOverride || perPage),
      page: String(params.letter ? 1 : page),
    });
    if (params.q) qs.set('search', params.q);
    if (isAnimeOnly) {
      qs.set('genres', genreTerm ? `${animeId},${genreTerm.id}` : String(animeId));
    } else if (genreTerm) {
      qs.set('genres', String(genreTerm.id));
    }
    if (catTerm) qs.set('collections', String(catTerm.id));
    if (params.sort === 'title' || params.letter) {
      qs.set('orderby', 'title');
      qs.set('order', 'asc');
    } else {
      qs.set('orderby', 'date');
      qs.set('order', 'desc');
    }
    const res = await fetch(`${WP_V2}/${ep}?${qs.toString()}`);
    if (!res.ok) return { items: [] as CardItem[], total: 0, pages: 1 };
    const total = parseInt(res.headers.get('X-WP-Total') || '0', 10) || 0;
    const pages = parseInt(res.headers.get('X-WP-TotalPages') || '1', 10) || 1;
    const raw = (await res.json()) as WpPostRaw[];
    return { items: raw.map((p) => toCard(p, animeId)), total, pages };
  };

  let items: CardItem[] = [];
  let total = 0;
  let pages = 1;

  const isAnimeMode = type === 'anime';
  const wantMovies = type === 'movies' || type === 'all' || (isAnimeMode && subtype !== 'tvshows');
  const wantSeries = type === 'tvshows' || type === 'all' || (isAnimeMode && subtype !== 'movies');

  if (wantMovies && !wantSeries) {
    const r = await fetchEndpoint('movies', isAnimeMode, params.letter ? 50 : perPage);
    items = r.items;
    total = r.total;
    pages = r.pages;
  } else if (wantSeries && !wantMovies) {
    const r = await fetchEndpoint('tvshows', isAnimeMode, params.letter ? 50 : perPage);
    items = r.items;
    total = r.total;
    pages = r.pages;
  } else {
    const half = params.letter ? 40 : Math.ceil(perPage / 2);
    const [m, s] = await Promise.all([
      fetchEndpoint('movies', isAnimeMode, half),
      fetchEndpoint('tvshows', isAnimeMode, half),
    ]);
    items = [...m.items, ...s.items].sort((a, b) =>
      params.sort === 'title' || params.letter ? a.title.localeCompare(b.title) : b.date.localeCompare(a.date),
    );
    total = m.total + s.total;
    pages = Math.max(m.pages, s.pages);
  }

  if (params.letter) {
    const letter = params.letter.toUpperCase();
    items = items.filter((item) => {
      const firstChar = (item.title || '').trim().charAt(0);
      return letter === '#' ? !/^[A-Za-z]/.test(firstChar) : firstChar.toUpperCase() === letter;
    });
    total = items.length;
    pages = Math.max(1, Math.ceil(total / perPage));
    const offset = (page - 1) * perPage;
    items = items.slice(offset, offset + perPage);
  }

  if (params.year && /^\d{4}$/.test(params.year)) {
    items = items.filter((item) => item.year === params.year || item.title.includes(params.year!));
  }

  return { page, pages, total, items };
}

export async function wpFallbackDetail(id: number, type?: string, webUrl?: string): Promise<ItemDetail> {
  if (id > 0) {
    const primary = await fetchPrimaryApi<ItemDetail>(`/item/${id}`);
    if (primary) return normalizePrimaryDetail(primary);
  }

  const order: Array<'movies' | 'tvshows'> = type === 'tvshows' ? ['tvshows', 'movies'] : ['movies', 'tvshows'];
  let post: WpPostRaw | null = null;
  if (id > 0) {
    for (const ep of order) {
      const res = await fetch(`${WP_V2}/${ep}/${id}?_embed`);
      if (res.ok) {
        post = (await res.json()) as WpPostRaw;
        break;
      }
    }
  } else if (webUrl) {
    const slug = webUrl.replace(/\/$/, '').split('/').pop() || '';
    if (slug) {
      for (const ep of order) {
        const res = await fetch(`${WP_V2}/${ep}?slug=${encodeURIComponent(slug)}&_embed`);
        if (res.ok) {
          const arr = (await res.json()) as WpPostRaw[];
          if (arr[0]) {
            post = arr[0];
            break;
          }
        }
      }
    }
  }

  if (!post) throw new Error('Title not found.');

  if (post.id > 0) {
    const primary = await fetchPrimaryApi<ItemDetail>(`/item/${post.id}`);
    if (primary) return normalizePrimaryDetail(primary);
  }

  const card = toCard(post);
  const terms = post._embedded?.['wp:term']?.flat() || [];
  const genres: NamedSlug[] = terms
    .filter((t) => t.taxonomy === 'genres')
    .map((t) => ({ name: decodeEntities(t.name), slug: t.slug }));
  const categories: NamedSlug[] = terms
    .filter((t) => t.taxonomy === 'collections')
    .map((t) => ({ name: decodeEntities(t.name), slug: t.slug }));
  return {
    ...card,
    plot: stripTags(post.content?.rendered || ''),
    original: '',
    runtime: '',
    director: '',
    cast: '',
    genres,
    categories,
    backdrop: card.poster,
    screenshots: [],
    trailer: '',
    trailer_embed: '',
    people: [],
    servers: [],
    links: [],
    web_url: post.link || '',
    related: [],
  };
}

export async function wpFallbackComments(postId: number): Promise<CommentItem[]> {
  const res = await fetch(`${WP_V2}/comments?post=${postId}&per_page=30&orderby=date&order=desc`);
  if (!res.ok) return [];
  const raw = (await res.json()) as Array<{
    id: number;
    author_name?: string;
    date?: string;
    content?: { rendered?: string };
    author_avatar_urls?: Record<string, string>;
  }>;
  return raw.map((c) => ({
    id: c.id,
    author: decodeEntities(c.author_name || 'Visitor'),
    date: c.date ? new Date(c.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '',
    content: stripTags(c.content?.rendered || ''),
    avatar: c.author_avatar_urls?.['48'] || '',
  }));
}
