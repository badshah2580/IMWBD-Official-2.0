export type CcSection = 'dash' | 'import' | 'movies' | 'tvshows' | 'anime' | 'edit' | 'settings';

export type CcContentType = 'movies' | 'tvshows';

export interface CcConfig {
  site: string;
  home: string;
  user: string;
  canOpts: boolean;
  canPub: boolean;
  canUp: boolean;
  hasKey: boolean;
}

export interface CcItem {
  id: number;
  title: string;
  type: CcContentType;
  status: string;
  thumb: string;
  year: string;
  rating: string;
  slider: boolean;
  featured: boolean;
  pinned?: boolean;
  date: string;
  link: string;
  links: number;
}

export interface CcStats {
  counts: {
    movies: { publish: number; draft: number };
    tvshows: { publish: number; draft: number };
    anime?: { publish: number; draft: number };
  };
  recent: CcItem[];
  nolinks: number;
  hasKey: boolean;
}

export interface CcListResponse {
  items: CcItem[];
  pages: number;
  total: number;
}

export interface CcTerms {
  genres: string[];
  collections: string[];
}

export interface CcServerRow {
  name: string;
  url: string;
}

export interface CcLinkRow {
  label: string;
  url: string;
  quality: string;
  lang: string;
  size: string;
}

export interface CcPersonRow {
  name: string;
  role: string;
  url: string;
  grp: string;
}

export interface CcItemDetail {
  id: number;
  type: CcContentType;
  status: 'publish' | 'draft' | string;
  link: string;
  title: string;
  content: string;
  thumb: string;
  thumb_id: number;
  meta: {
    quality?: string;
    rating?: string;
    year?: string;
    runtime?: string;
    director?: string;
    language?: string;
    original?: string;
    cast?: string;
    tmdb_id?: string;
    imdb_id?: string;
    trailer?: string;
    backdrop?: string;
    shots?: string;
    [key: string]: string | undefined;
  };
  site?: string;
  sites?: Record<string, string>;
  slider: boolean;
  featured: boolean;
  pinned?: boolean;
  servers: CcServerRow[];
  links: CcLinkRow[];
  people: CcPersonRow[];
  genres: string[];
  cats: string[];
}

export interface CcSearchResult {
  tmdb: string | number;
  title: string;
  year: string;
  poster: string;
  have: number;
}

export interface CcSrItem {
  ref: string;
  type: CcContentType;
  anime?: number | boolean;
  src: string;
  url?: string;
}

export interface CcSettings {
  [key: string]: string | number | undefined;
}
