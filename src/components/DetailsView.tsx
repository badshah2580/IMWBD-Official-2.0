import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Film,
  MessageSquare,
  Minimize,
  Package,
  Play,
  Send,
  Share2,
  Star,
  X,
  Youtube,
} from 'lucide-react';
import { getComments, getItemDetail, postComment } from '../lib/api.ts';
import { sanitizeIframeReferrer, sanitizeIframeSandbox } from '../lib/detailNormalize.ts';
import {
  handleInAppDownloadLink,
  isMobileDevice,
  setMobileFullscreenOrientation,
} from '../lib/downloads.ts';
import { getHistory, isInWatchlist, recordHistory, toggleWatchlist } from '../lib/storage.ts';
import type {
  AuthUser,
  CardItem,
  CommentItem,
  ConfigResponse,
  DownloadLink,
  EpisodeItem,
  ItemDetail,
  PersonInfo,
  ServerSource,
} from '../types/imwbd.ts';
import { hasActiveAppAds } from '../lib/appAds.ts';
import type { AppAdsConfig } from '../types/appAds.ts';
import { AppAdGateModal } from './AppAdGateModal.tsx';
import { HorizontalRow } from './HorizontalRow.tsx';
import { PlayerOverlay } from './PlayerOverlay.tsx';
import {
  buildVideoFilterCss,
  computeIframeScaleStyle,
  loadVideoFilters,
  nextVideoScaleMode,
  normalizeVideoFilters,
  VideoFilterButton,
  VideoScaleButton,
  type VideoFilterState,
  type VideoScaleMode,
} from './VideoFilterControl.tsx';

const INITIAL_VISIBLE_EPISODES = 8;
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function parseReferenceDateMs(airDate?: string, fallbackDate?: string): number | null {
  const candidates = [airDate, fallbackDate];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T00:00:00Z`
      : trimmed;
    const ms = Date.parse(normalized);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

function getLatestEpisodeBadge(airDate?: string, fallbackDate?: string): 'NEW' | 'END' {
  const ts = parseReferenceDateMs(airDate, fallbackDate);
  if (ts === null) return 'NEW';
  return Date.now() - ts > ONE_WEEK_MS ? 'END' : 'NEW';
}

interface DetailsViewProps {
  card: CardItem;
  preloadedDetail?: ItemDetail | null;
  preferredServer: string;
  authUser: AuthUser | null;
  authToken: string | null;
  appAds?: AppAdsConfig | null;
  playerPicture?: ConfigResponse['player_picture'];
  onBack: () => void;
  onSelectCard: (item: CardItem) => void;
  onBrowseGenre: (slug: string) => void;
  onBrowseCollection: (slug: string) => void;
  onWatchlistChange?: () => void;
  onRegisterOverlayBack?: (handler: (() => boolean) | null) => void;
}

function doesDetailMatchCard(detail: ItemDetail | null | undefined, card: CardItem): detail is ItemDetail {
  if (!detail) return false;
  if (card.id > 0 && detail.id === card.id) return true;
  if (card.web_url && detail.web_url && detail.web_url === card.web_url) return true;
  return false;
}

function resolveInitialPlayback(res: ItemDetail, preferredServer: string) {
  const defaultSeason = res.seasons?.[0];
  const defaultSeasonNum = defaultSeason?.season ?? res.season ?? 1;
  const savedHist = getHistory().find((h) => h.id === res.id);
  const firstEpServer = defaultSeason?.episodes.find((ep) => ep.servers.length > 0)?.servers[0];
  const candidateServers =
    res.servers.length > 0 ? res.servers : firstEpServer ? [firstEpServer] : [];
  const initialSrv =
    candidateServers.find((s) => s.name === (preferredServer || savedHist?.lastServer)) ||
    candidateServers[0];
  const matchedEp =
    initialSrv && defaultSeason
      ? defaultSeason.episodes.find((ep) =>
          ep.servers.some((srv) => srv.url === initialSrv.url),
        )
      : undefined;
  return {
    seasonNum: defaultSeasonNum,
    initialSrv,
    episodeNum: matchedEp?.episode ?? defaultSeason?.episodes?.[0]?.episode ?? null,
  };
}

function groupLinks(
  links: DownloadLink[],
  isSeries: boolean,
): Array<{ group: string; items: DownloadLink[] }> {
  if (isSeries) {
    const qSet = new Set(links.map((l) => l.qualityGroup || 'Other'));
    if (qSet.size > 1) {
      const groups = new Map<string, DownloadLink[]>();
      for (const link of links) {
        const key = link.qualityGroup || 'Other';
        const arr = groups.get(key) || [];
        arr.push(link);
        groups.set(key, arr);
      }
      return Array.from(groups.entries()).map(([group, items]) => ({ group, items }));
    }
  }

  const groups = new Map<string, DownloadLink[]>();
  for (const link of links) {
    const match = link.label.match(/\b(S\d{1,2})/i);
    const key = match ? `Season ${match[1].replace(/^S0?/i, '')}` : 'Download Links';
    const arr = groups.get(key) || [];
    arr.push(link);
    groups.set(key, arr);
  }
  return Array.from(groups.entries()).map(([group, items]) => ({ group, items }));
}

export const DetailsView: React.FC<DetailsViewProps> = ({
  card,
  preloadedDetail,
  preferredServer,
  authUser,
  authToken,
  appAds,
  playerPicture,
  onBack,
  onSelectCard,
  onBrowseGenre,
  onBrowseCollection,
  onWatchlistChange,
  onRegisterOverlayBack,
}) => {
  const initialMatched = doesDetailMatchCard(preloadedDetail, card) ? preloadedDetail : null;
  const initialPlayback = initialMatched
    ? resolveInitialPlayback(initialMatched, preferredServer)
    : null;

  const [detail, setDetail] = useState<ItemDetail | null>(initialMatched);
  const [loading, setLoading] = useState(!initialMatched);
  const [error, setError] = useState('');
  const [plotExpanded, setPlotExpanded] = useState(false);
  const [saved, setSaved] = useState(() => isInWatchlist(initialMatched?.id ?? card.id));
  const [showPlayer, setShowPlayer] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<string | null>(null);
  const [downloadAdGate, setDownloadAdGate] = useState<{ url: string; title: string } | null>(null);
  const [shareNotice, setShareNotice] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Inline top player state (auto-plays on content page open)
  const [activeServer, setActiveServer] = useState<ServerSource | undefined>(
    initialPlayback?.initialSrv,
  );
  const [activeSeason, setActiveSeason] = useState<number>(initialPlayback?.seasonNum ?? 1);
  const [selectedEpisodeNum, setSelectedEpisodeNum] = useState<number | null>(
    initialPlayback?.episodeNum ?? null,
  );
  const [episodeSortOrder, setEpisodeSortOrder] = useState<'oldest' | 'newest'>('newest');
  const [episodesExpanded, setEpisodesExpanded] = useState(false);
  const [expandedOverview, setExpandedOverview] = useState<Record<string, boolean>>({});
  const [isInlineFullscreen, setIsInlineFullscreen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const pictureEnabled = playerPicture?.enabled !== false;
  const pictureDefaults = useMemo(
    () => normalizeVideoFilters(playerPicture),
    [playerPicture],
  );
  const [videoFilters, setVideoFilters] = useState<VideoFilterState>(() =>
    loadVideoFilters(playerPicture),
  );
  const [videoScaleMode, setVideoScaleMode] = useState<VideoScaleMode>('fit');
  const [playerBoxSize, setPlayerBoxSize] = useState({ width: 0, height: 0 });
  const inlinePlayerRef = useRef<HTMLDivElement>(null);
  const playerStageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Comments state
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [cAuthor, setCAuthor] = useState(authUser?.name || '');
  const [cEmail, setCEmail] = useState(authUser?.email || '');
  const [cContent, setCContent] = useState('');
  const [cSubmitting, setCSubmitting] = useState(false);
  const [cNotice, setCNotice] = useState('');
  const [cError, setCError] = useState('');

  useEffect(() => {
    if (authUser) {
      setCAuthor(authUser.name);
      setCEmail(authUser.email);
    }
  }, [authUser]);

  const pushOverlayHistory = () => {
    if (Capacitor.isNativePlatform()) return;
    try {
      if (!window.history.state?.imwbdOverlay) {
        window.history.pushState({ ...(window.history.state || {}), imwbdOverlay: true }, '');
      }
    } catch {
      // ignore
    }
  };

  const openPlayerOverlay = () => {
    pushOverlayHistory();
    setShowPlayer(true);
  };

  const openTrailerModal = () => {
    pushOverlayHistory();
    setShowTrailer(true);
  };

  const openLightbox = (shot: string) => {
    pushOverlayHistory();
    setLightboxShot(shot);
  };

  const closeActiveOverlay = (mode: 'player' | 'trailer' | 'lightbox') => {
    if (!Capacitor.isNativePlatform() && window.history.state?.imwbdOverlay) {
      window.history.back();
      return;
    }
    if (mode === 'player') setShowPlayer(false);
    else if (mode === 'trailer') setShowTrailer(false);
    else setLightboxShot(null);
  };

  useEffect(() => {
    if (!onRegisterOverlayBack) return;
    onRegisterOverlayBack(() => {
      if (downloadAdGate) {
        setDownloadAdGate(null);
        return true;
      }
      if (showPlayer) {
        setShowPlayer(false);
        return true;
      }
      if (showTrailer) {
        setShowTrailer(false);
        return true;
      }
      if (lightboxShot) {
        setLightboxShot(null);
        return true;
      }
      return false;
    });
    return () => onRegisterOverlayBack(null);
  }, [onRegisterOverlayBack, downloadAdGate, showPlayer, showTrailer, lightboxShot]);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsInlineFullscreen(fs);
      setMobileFullscreenOrientation(fs).catch(() => {});
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      setMobileFullscreenOrientation(false).catch(() => {});
    };
  }, []);

  useEffect(() => {
    const el = playerStageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setPlayerBoxSize({ width: rect.width, height: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, activeServer?.url, isInlineFullscreen]);

  useEffect(() => {
    let cancelled = false;

    const applyResolvedDetail = (res: ItemDetail) => {
      setDetail(res);
      setSaved(isInWatchlist(res.id));
      const { seasonNum, initialSrv, episodeNum } = resolveInitialPlayback(res, preferredServer);
      setActiveSeason(seasonNum);
      setEpisodeSortOrder('newest');
      setEpisodesExpanded(false);
      setExpandedOverview({});
      setActiveServer(initialSrv);
      setSelectedEpisodeNum(episodeNum);
      recordHistory(res, initialSrv ? { lastServer: initialSrv.name } : undefined);
      if (res.id > 0) {
        setCommentsLoading(true);
        getComments(res.id)
          .then((list) => {
            if (!cancelled) setComments(list);
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setCommentsLoading(false);
          });
      }
    };

    setError('');
    setShowPlayer(false);
    setShowTrailer(false);
    setLightboxShot(null);
    setPlotExpanded(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (doesDetailMatchCard(preloadedDetail, card)) {
      setLoading(false);
      applyResolvedDetail(preloadedDetail);
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    setDetail(null);
    setActiveServer(undefined);

    getItemDetail(card.id, card.type, card.web_url)
      .then((res) => {
        if (cancelled) return;
        applyResolvedDetail(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load title details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [card.id, card.type, card.web_url, preferredServer, preloadedDetail]);

  const item: ItemDetail | null = detail;
  const heroBg = item?.backdrop || item?.poster || card.backdrop || card.poster;
  const posterImg = item?.poster || card.poster;
  const savedHistory = item ? getHistory().find((h) => h.id === item.id) : undefined;
  const playerSandbox = sanitizeIframeSandbox(item?.player?.sandbox);
  const playerReferrer = sanitizeIframeReferrer(item?.player?.referrer);
  const isImwbdPlayWrapper = Boolean(
    activeServer?.url && /[?&]imwbd_play=/i.test(activeServer.url),
  );
  const isDirectVideo = Boolean(
    activeServer?.url &&
      !isImwbdPlayWrapper &&
      /\.(mp4|m3u8|webm)(\?.*)?$/i.test(activeServer.url),
  );
  const showAppPlayerControls = !(isImwbdPlayWrapper && playerPicture?.in_player_controls);
  const videoFilterCss = buildVideoFilterCss(videoFilters);
  const videoObjectFitClass =
    videoScaleMode === 'fill'
      ? 'object-cover'
      : videoScaleMode === 'stretch'
        ? 'object-fill'
        : 'object-contain';
  const iframeScaleStyle = computeIframeScaleStyle(
    videoScaleMode,
    playerBoxSize.width,
    playerBoxSize.height,
  );

  useEffect(() => {
    if (item && activeServer) {
      recordHistory(item, { lastServer: activeServer.name });
    }
  }, [item, activeServer]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !isDirectVideo || !activeServer?.url) return;
    v.playbackRate = playbackRate;
    const playPromise = v.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        v.muted = true;
        v.play().catch(() => {});
      });
    }
  }, [isDirectVideo, activeServer?.url, playbackRate]);

  const getAutoplayEmbedUrl = (rawUrl: string): string => {
    try {
      const parsed = new URL(rawUrl);
      if (/youtube\.com|youtu\.be|vimeo\.com/i.test(parsed.hostname)) {
        parsed.searchParams.set('autoplay', '1');
        return parsed.toString();
      }
    } catch {
      // keep rawUrl if not parseable
    }
    return rawUrl;
  };

  const toggleInlineFullscreen = async () => {
    const el = inlinePlayerRef.current;
    const entering = !document.fullscreenElement;
    if (!el) {
      if (isMobileDevice()) {
        setMobileFullscreenOrientation(true).catch(() => {});
      }
      openPlayerOverlay();
      return;
    }
    try {
      if (entering) {
        if (isMobileDevice()) {
          await setMobileFullscreenOrientation(true);
        }
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else {
          openPlayerOverlay();
        }
      } else {
        await document.exitFullscreen();
        if (isMobileDevice()) {
          await setMobileFullscreenOrientation(false);
        }
      }
    } catch {
      openPlayerOverlay();
    }
  };

  const { allServers, packLinks, remainingLinks, totalDownloadCount } = useMemo(() => {
    if (!item) {
      return {
        allServers: [] as ServerSource[],
        packLinks: [] as DownloadLink[],
        remainingLinks: [] as DownloadLink[],
        totalDownloadCount: 0,
      };
    }

    const seenSrv = new Set<string>();
    const mergedServers: ServerSource[] = [];
    const addSrv = (s: ServerSource) => {
      if (!s.url || seenSrv.has(s.url)) return;
      seenSrv.add(s.url);
      mergedServers.push(s);
    };
    for (const s of item.servers) addSrv(s);
    for (const season of item.seasons || []) {
      for (const ep of season.episodes) {
        for (const s of ep.servers) addSrv(s);
      }
    }

    const isPackLink = (l: DownloadLink) =>
      Boolean(
        l.zip ||
          (typeof l.episode === 'number' &&
            typeof l.episode_to === 'number' &&
            l.episode_to > l.episode) ||
          /\bzip\b/i.test(l.label),
      );

    const seenPackUrls = new Set<string>();
    const packs: DownloadLink[] = [];
    for (const p of item.packs || []) {
      if (!seenPackUrls.has(p.url)) {
        seenPackUrls.add(p.url);
        packs.push({ ...p, zip: true });
      }
    }
    for (const l of item.links) {
      if (isPackLink(l) && !seenPackUrls.has(l.url)) {
        seenPackUrls.add(l.url);
        packs.push({ ...l, zip: true });
      }
    }

    const epLinkUrls = new Set<string>();
    for (const season of item.seasons || []) {
      for (const ep of season.episodes) {
        for (const l of ep.links) epLinkUrls.add(l.url);
      }
    }

    const restLinks = item.links.filter(
      (l) => !seenPackUrls.has(l.url) && !epLinkUrls.has(l.url),
    );
    const uniqueDlUrls = new Set<string>();
    for (const p of packs) uniqueDlUrls.add(p.url);
    for (const l of restLinks) uniqueDlUrls.add(l.url);
    for (const u of epLinkUrls) uniqueDlUrls.add(u);

    return {
      allServers: mergedServers,
      packLinks: packs,
      remainingLinks: restLinks,
      totalDownloadCount: uniqueDlUrls.size,
    };
  }, [item]);

  const currentSeason = useMemo(() => {
    const seasons = item?.seasons || [];
    if (seasons.length === 0) return null;
    return seasons.find((s) => s.season === activeSeason) || seasons[0];
  }, [item, activeSeason]);

  const sortedEpisodes = useMemo(() => {
    if (!currentSeason) return [] as EpisodeItem[];
    const copy = [...currentSeason.episodes];
    copy.sort((a, b) =>
      episodeSortOrder === 'oldest' ? a.episode - b.episode : b.episode - a.episode,
    );
    return copy;
  }, [currentSeason, episodeSortOrder]);

  const activeEpisode = useMemo(() => {
    if (sortedEpisodes.length === 0) return null;
    if (selectedEpisodeNum !== null) {
      const found = sortedEpisodes.find((ep) => ep.episode === selectedEpisodeNum);
      if (found) return found;
    }
    return sortedEpisodes[0];
  }, [sortedEpisodes, selectedEpisodeNum]);

  const latestSeasonNumber = useMemo(() => {
    const seasons = item?.seasons || [];
    if (seasons.length === 0) return -1;
    return Math.max(...seasons.map((s) => s.season));
  }, [item]);

  const latestEpisodeMeta = useMemo(() => {
    if (!currentSeason || currentSeason.episodes.length === 0) {
      return { epNum: -1, badge: 'NEW' as 'NEW' | 'END' };
    }
    const highest = currentSeason.episodes.reduce((best, cur) =>
      cur.episode > best.episode ? cur : best,
    );
    return {
      epNum: highest.episode,
      badge: getLatestEpisodeBadge(highest.air_date, item?.date),
    };
  }, [currentSeason, item?.date]);

  const visibleEpisodes = useMemo(() => {
    if (episodesExpanded || sortedEpisodes.length <= INITIAL_VISIBLE_EPISODES) {
      return sortedEpisodes;
    }
    return sortedEpisodes.slice(0, INITIAL_VISIBLE_EPISODES);
  }, [sortedEpisodes, episodesExpanded]);

  const hiddenEpisodesCount = Math.max(0, sortedEpisodes.length - visibleEpisodes.length);

  const groupedLinks = useMemo(() => {
    if (!item || remainingLinks.length === 0) return [];
    return groupLinks(remainingLinks, item.type === 'tvshows');
  }, [item, remainingLinks]);

  const scrollPlayerIntoViewIfNeeded = () => {
    window.setTimeout(() => {
      const el = inlinePlayerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.top > window.innerHeight * 0.45) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  };

  const playServerInInlinePlayer = (srv: ServerSource, forceScroll = true) => {
    setActiveServer(srv);
    if (item) {
      recordHistory(item, { lastServer: srv.name });
    }
    if (forceScroll) {
      window.setTimeout(() => {
        inlinePlayerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 30);
    } else {
      scrollPlayerIntoViewIfNeeded();
    }
  };

  const selectAndPlayEpisode = (ep: EpisodeItem) => {
    setSelectedEpisodeNum(ep.episode);
    if (ep.servers.length === 0) return;

    const preferredLower = preferredServer.trim().toLowerCase();
    const currentSuffix = activeServer?.name.includes('·')
      ? activeServer.name.split('·').slice(1).join('·').trim().toLowerCase()
      : '';

    const targetSrv =
      (currentSuffix
        ? ep.servers.find((s) => s.name.toLowerCase().includes(currentSuffix))
        : undefined) ||
      (preferredLower
        ? ep.servers.find(
            (s) =>
              s.name.toLowerCase() === preferredLower ||
              s.name.toLowerCase().includes(preferredLower),
          )
        : undefined) ||
      ep.servers[0];

    playServerInInlinePlayer(targetSrv, false);
  };

  const { directors, castMembers } = useMemo(() => {
    const dirs: PersonInfo[] = [];
    const cast: PersonInfo[] = [];
    for (const p of item?.people || []) {
      if (p.group === 'director') dirs.push(p);
      else cast.push(p);
    }
    return { directors: dirs, castMembers: cast };
  }, [item]);

  const handleToggleWatchlist = () => {
    const target = item || card;
    const res = toggleWatchlist(target);
    setSaved(res.saved);
    onWatchlistChange?.();
  };

  const shareUrl = window.location.href;
  const shareTitle = item?.title || card.title;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setShareNotice('Link copied');
      window.setTimeout(() => {
        setCopiedLink(false);
        setShareNotice('');
      }, 2500);
    } catch {
      // clipboard denied
    }
  };

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle, url: shareUrl });
      } else {
        await handleCopyLink();
      }
    } catch {
      // user cancelled
    }
  };

  const handleDownloadTap = (link: DownloadLink) => {
    const baseTitle = item?.title || card.title || 'IMWBD Download';
    const q = link.quality && !/^all$/i.test(link.quality.trim()) ? link.quality.trim() : '';
    const suffix = [link.label, q].filter(Boolean).join(' · ');
    const displayTitle = suffix && !suffix.toLowerCase().includes(baseTitle.toLowerCase())
      ? `${baseTitle} — ${suffix}`
      : suffix || baseTitle;
    const targetUrl = link.direct_url || link.url;
    if (hasActiveAppAds(appAds)) {
      setDownloadAdGate({ url: targetUrl, title: displayTitle });
      return;
    }
    handleInAppDownloadLink(targetUrl, displayTitle).catch(() => {});
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item?.id) return;
    setCError('');
    setCNotice('');
    setCSubmitting(true);
    try {
      const res = await postComment(
        item.id,
        { author: cAuthor, email: cEmail, content: cContent },
        authToken,
      );
      setCNotice(res.message);
      setCContent('');
      const refreshed = await getComments(item.id).catch(() => comments);
      setComments(refreshed);
    } catch (err) {
      setCError(err instanceof Error ? err.message : 'Unable to submit comment.');
    } finally {
      setCSubmitting(false);
    }
  };

  return (
    <div className="space-y-8 pb-8 imwbd-view-in">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-3 rounded-xl text-sm font-medium text-[var(--text-primary)] hover:text-[#00b7ba] hover:bg-[var(--bg-surface-1)] cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
          Back
        </button>

        <div className="flex items-center gap-2">
          {shareNotice && <span className="text-xs text-[#00b7ba] font-medium">{shareNotice}</span>}
          <button
            type="button"
            onClick={handleCopyLink}
            aria-label="Copy link"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
          >
            {copiedLink ? <Check className="w-4 h-4 text-[#00b7ba]" /> : <Copy className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleShare}
            aria-label="Share title"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleWatchlist}
            aria-label={saved ? 'Remove from My List' : 'Save to My List'}
            className={`inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
              saved
                ? 'bg-[#00b7ba]/15 border-[#00b7ba] text-[#00b7ba]'
                : 'bg-[var(--bg-surface-1)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
            }`}
          >
            {saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
            <span>{saved ? 'Saved' : 'My List'}</span>
          </button>
        </div>
      </div>

      <div className="space-y-3">
      {/* Inline Auto-Playing Streaming Player at Top of Content Page */}
      {loading ? (
        <section className="rounded-2xl overflow-hidden bg-[var(--bg-surface-1)] border border-[var(--border-strong)]">
          <div className="relative aspect-video bg-[#0b0f12] flex flex-col items-center justify-center gap-3 overflow-hidden">
            {heroBg && (
              <img
                src={heroBg}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-20 blur-sm"
              />
            )}
            <div className="relative z-10 flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-full border-2 border-[#00b7ba] border-t-transparent animate-spin" />
              <p className="text-xs sm:text-sm font-medium text-[#e9edf0]">
                Loading stream…
              </p>
            </div>
          </div>
        </section>
      ) : item && allServers.length > 0 && activeServer ? (
        <section
          ref={inlinePlayerRef}
          className={`flex flex-col scroll-mt-20 ${
            isInlineFullscreen
              ? 'fixed inset-0 z-50 bg-black rounded-none border-0 w-screen h-screen m-0 p-0 overflow-hidden'
              : 'rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)]'
          }`}
        >
          <div
            ref={playerStageRef}
            className={`relative bg-black w-full overflow-hidden ${
              isInlineFullscreen ? 'flex-1 min-h-0' : 'aspect-video rounded-t-2xl'
            }`}
          >
            <div
              className="absolute inset-0 w-full h-full overflow-hidden"
              style={videoFilterCss ? { filter: videoFilterCss } : undefined}
            >
              {isDirectVideo ? (
                <video
                  ref={videoRef}
                  key={activeServer.url}
                  src={activeServer.url}
                  controls
                  autoPlay
                  playsInline
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (savedHistory?.positionSec && savedHistory.positionSec > 5) {
                      v.currentTime = savedHistory.positionSec;
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const sec = Math.floor(e.currentTarget.currentTime);
                    if (sec > 0 && sec % 10 === 0) {
                      recordHistory(item, { positionSec: sec, lastServer: activeServer.name });
                    }
                  }}
                  className={`w-full h-full ${videoObjectFitClass}`}
                />
              ) : (
                <iframe
                  key={activeServer.url}
                  src={getAutoplayEmbedUrl(activeServer.url)}
                  title={`${item.title} — ${activeServer.name}`}
                  allow="autoplay *; encrypted-media *; picture-in-picture; fullscreen *"
                  allowFullScreen
                  sandbox={playerSandbox}
                  referrerPolicy={playerReferrer}
                  style={iframeScaleStyle}
                  className="w-full h-full border-0 transition-transform duration-200"
                />
              )}
            </div>

            {(showAppPlayerControls || isInlineFullscreen) && (
              <div className="absolute top-2.5 left-2.5 z-30 flex items-center gap-1.5">
                {showAppPlayerControls && pictureEnabled && (
                  <VideoFilterButton
                    filters={videoFilters}
                    defaults={pictureDefaults}
                    onChange={setVideoFilters}
                    openUpward={false}
                    align="left"
                    compact
                  />
                )}
                {showAppPlayerControls && (
                  <VideoScaleButton
                    mode={videoScaleMode}
                    onCycle={() => setVideoScaleMode((m) => nextVideoScaleMode(m))}
                    compact
                  />
                )}
                {isInlineFullscreen && (
                  <button
                    type="button"
                    onClick={toggleInlineFullscreen}
                    aria-label="Exit fullscreen"
                    className="inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg bg-black/50 hover:bg-black/75 backdrop-blur-md border border-white/20 text-[11px] font-medium text-white hover:border-[#00b7ba] transition-colors cursor-pointer"
                  >
                    <Minimize className="w-3.5 h-3.5" />
                    <span>Exit</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {!isInlineFullscreen && (
            <div className="px-3.5 sm:px-4 py-2.5 rounded-b-2xl bg-[var(--bg-surface-1)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-2.5">
              <div className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar min-w-0">
                <span className="text-xs font-medium text-[var(--text-muted)] shrink-0">Servers:</span>
                {allServers.map((srv) => {
                  const selected = activeServer.url === srv.url;
                  return (
                    <button
                      key={`${srv.name}-${srv.url}`}
                      type="button"
                      onClick={() => setActiveServer(srv)}
                      className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#00b7ba] text-[#04171a]'
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[#00b7ba]/50'
                      }`}
                    >
                      {srv.name}
                    </button>
                  );
                })}
              </div>

              {isDirectVideo && (
                <div className="flex items-center gap-1 shrink-0">
                  {[1, 1.25, 1.5, 2].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setPlaybackRate(rate)}
                      className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium tabular-nums cursor-pointer ${
                        playbackRate === rate
                          ? 'bg-[#00b7ba] text-[#04171a]'
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      ) : null}

      {/* Seasons & Episodes (v2.2.103 API) — directly below player */}
      {item && item.seasons && item.seasons.length > 0 && currentSeason && (
        <section id="episodes-section" className="space-y-4 scroll-mt-20">
          {item.seasons.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {item.seasons.map((s) => {
                const selected = s.season === currentSeason.season;
                return (
                  <button
                    key={`season-${s.season}`}
                    type="button"
                    onClick={() => {
                      setActiveSeason(s.season);
                      setEpisodesExpanded(false);
                      const firstEp = s.episodes[0];
                      if (firstEp) {
                        selectAndPlayEpisode(firstEp);
                      } else {
                        setSelectedEpisodeNum(null);
                      }
                    }}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#00b7ba] text-[#04171a]'
                        : 'bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
                    }`}
                  >
                    {s.name || `Season ${s.season}`}
                  </button>
                );
              })}
            </div>
          )}

          {/* Episode Selector Grid */}
          <div className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Resources
                </p>
                <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] leading-tight tabular-nums">
                  {sortedEpisodes.length} {sortedEpisodes.length === 1 ? 'Episode' : 'Episodes'}
                  {item.seasons.length > 1 ? ` · S${currentSeason.season}` : ''}
                </h2>
              </div>

              {sortedEpisodes.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setEpisodeSortOrder((prev) => (prev === 'oldest' ? 'newest' : 'oldest'))
                  }
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#00b7ba]/12 border border-[#00b7ba]/45 text-xs sm:text-sm font-semibold text-[#00b7ba] hover:bg-[#00b7ba]/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {episodeSortOrder === 'oldest' ? 'Oldest First' : 'Newest First'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3 pt-2">
              {visibleEpisodes.map((ep: EpisodeItem, idx: number) => {
                const isSelected = activeEpisode?.episode === ep.episode;
                const isPlayingEp = Boolean(
                  activeServer && ep.servers.some((srv) => srv.url === activeServer.url),
                );
                const showLatestBadge =
                  currentSeason.season === latestSeasonNumber &&
                  ep.episode === latestEpisodeMeta.epNum;
                const badgeLabel = latestEpisodeMeta.badge;
                return (
                  <div
                    key={`ep-grid-${currentSeason.season}-${ep.episode}-${idx}`}
                    className="relative"
                  >
                    {showLatestBadge && (
                      <span
                        className={`pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 px-1.5 py-[1px] rounded-md text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider leading-tight shadow-sm ${
                          badgeLabel === 'END'
                            ? 'bg-[#2b1418] text-[#ff8d96] border border-[#ef4444]/55'
                            : 'bg-[#0f172a] text-[#5ef2f5] border border-[#00b7ba]/65'
                        }`}
                      >
                        {badgeLabel}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => selectAndPlayEpisode(ep)}
                      className={`group relative overflow-hidden w-full min-h-[46px] sm:min-h-[52px] px-1.5 sm:px-2 rounded-xl text-xs sm:text-sm font-bold tracking-wide tabular-nums inline-flex items-center justify-center gap-1 active:scale-[0.95] transition-all duration-200 cursor-pointer ${
                        isSelected
                          ? 'bg-[#00b7ba] text-[#04171a] shadow-[0_0_20px_rgba(0,183,186,0.45)] imwbd-shine'
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[#00b7ba]/60 hover:-translate-y-0.5 hover:text-[#00b7ba]'
                      }`}
                    >
                      {isPlayingEp && (
                        <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current shrink-0" />
                      )}
                      <span>EP {ep.episode}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            {sortedEpisodes.length > INITIAL_VISIBLE_EPISODES && (
              <button
                type="button"
                aria-expanded={episodesExpanded}
                onClick={() => setEpisodesExpanded((prev) => !prev)}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#00b7ba]/12 border border-[#00b7ba]/45 text-sm font-semibold text-[#00b7ba] hover:bg-[#00b7ba]/20 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer tabular-nums"
              >
                {episodesExpanded ? (
                  <>
                    <span>Show less</span>
                    <ChevronUp className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <span>Show more ({hiddenEpisodesCount})</span>
                    <ChevronDown className="w-4 h-4" />
                  </>
                )}
              </button>
            )}
          </div>

          {/* Selected Episode Card */}
          <div className="space-y-3">
            {(activeEpisode ? [activeEpisode] : []).map((ep: EpisodeItem) => {
              const epKey = `${currentSeason.season}-${ep.episode}`;
              const isPlayingEp = Boolean(
                activeServer && ep.servers.some((srv) => srv.url === activeServer.url),
              );
              const overviewOpen = Boolean(expandedOverview[epKey]);
              const fallbackAnchor =
                packLinks.length > 0
                  ? '#packs-section'
                  : groupedLinks.length > 0
                    ? '#downloads-section'
                    : '';

              return (
                <article
                  key={epKey}
                  className={`rounded-2xl bg-[var(--bg-surface-1)] border overflow-hidden transition-colors imwbd-up-in ${
                    isPlayingEp
                      ? 'border-[#00b7ba]'
                      : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3.5 sm:gap-4">
                    {/* Still thumbnail */}
                    <button
                      type="button"
                      disabled={ep.servers.length === 0}
                      onClick={() => ep.servers[0] && playServerInInlinePlayer(ep.servers[0])}
                      className={`relative w-full sm:w-44 md:w-48 aspect-video shrink-0 rounded-xl overflow-hidden bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] hover:border-[#00b7ba]/60 flex items-center justify-center transition-colors ${
                        ep.servers.length > 0 ? 'cursor-pointer group' : 'cursor-default'
                      }`}
                    >
                      {ep.still ? (
                        <img
                          src={ep.still}
                          alt={`${ep.code} — ${ep.name}`}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-107"
                        />
                      ) : (
                        <span className="text-sm font-bold text-[#00b7ba]/80 tabular-nums">
                          {ep.code}
                        </span>
                      )}
                      {ep.servers.length > 0 && (
                        <div className="absolute inset-0 bg-black/30 group-hover:bg-black/50 flex items-center justify-center transition-colors duration-200">
                          <span className="w-10 h-10 rounded-full bg-[#00b7ba] text-[#04171a] flex items-center justify-center shadow-md transition-transform duration-200 group-hover:scale-110 imwbd-play-hover-pulse">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                      )}
                    </button>

                    {/* Episode info & actions */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                          <span className="font-bold text-[#00b7ba]">{ep.code}</span>
                          {ep.air_date && (
                            <>
                              <span className="text-[var(--text-muted)]" aria-hidden="true">
                                ·
                              </span>
                              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                                <Calendar className="w-3 h-3" />
                                {ep.air_date}
                              </span>
                            </>
                          )}
                          {isPlayingEp && (
                            <span className="text-[11px] font-semibold text-[#00b7ba]">
                              · Playing
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] leading-snug">
                          {ep.name}
                        </h3>
                        {ep.overview && (
                          <div>
                            <p
                              className={`text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed ${
                                overviewOpen ? '' : 'line-clamp-2'
                              }`}
                            >
                              {ep.overview}
                            </p>
                            {ep.overview.length > 130 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedOverview((prev) => ({
                                    ...prev,
                                    [epKey]: !prev[epKey],
                                  }))
                                }
                                className="mt-0.5 text-[11px] font-medium text-[#00b7ba] hover:underline cursor-pointer"
                              >
                                {overviewOpen ? 'Show less' : 'Read more'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Stream & Download buttons for this episode */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {ep.servers.map((srv, sIdx) => {
                          const selected = activeServer?.url === srv.url;
                          const shortLabel =
                            srv.name.includes('·')
                              ? srv.name.split('·').slice(1).join('·').trim()
                              : srv.name || `Server ${sIdx + 1}`;
                          return (
                            <button
                              key={`${epKey}-srv-${sIdx}`}
                              type="button"
                              onClick={() => playServerInInlinePlayer(srv)}
                              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#00b7ba] text-[#04171a]'
                                  : 'bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
                              }`}
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              {ep.servers.length === 1 ? 'Watch' : shortLabel}
                            </button>
                          );
                        })}

                        {ep.links.length > 0 ? (
                          ep.links.map((link, lIdx) => {
                            const q =
                              link.quality && !/^all$/i.test(link.quality.trim())
                                ? link.quality.trim()
                                : '';
                            const meta = [q, link.size].filter(Boolean).join(' · ');
                            const label = meta ? `Download (${meta})` : 'Download';
                            return (
                              <button
                                key={`${epKey}-dl-${lIdx}`}
                                type="button"
                                onClick={() => handleDownloadTap(link)}
                                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-[#00b7ba]/15 border border-[#00b7ba]/40 text-xs font-semibold text-[#00b7ba] hover:bg-[#00b7ba] hover:text-[#04171a] transition-colors cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>{label}</span>
                              </button>
                            );
                          })
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                            <span>No download link yet</span>
                            {fallbackAnchor && (
                              <button
                                type="button"
                                onClick={() => {
                                  const targetId = fallbackAnchor.replace(/^#/, '');
                                  document
                                    .getElementById(targetId)
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }}
                                className="text-[#00b7ba] font-medium hover:underline cursor-pointer"
                              >
                                (View ZIP / links)
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      </div>

      {/* Hero Section */}
      <section className="relative rounded-2xl overflow-hidden bg-[var(--bg-surface-1)] border border-[var(--border-subtle)]">
        {heroBg && (
          <div className="absolute inset-0">
            <img
              src={heroBg}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-25 blur-sm scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--hero-fade-from)] via-[var(--hero-fade-via)] to-[var(--hero-fade-to)]" />
          </div>
        )}

        <div className="relative p-5 sm:p-8 flex flex-col md:flex-row gap-6 md:gap-8 items-start">
          <div className="w-36 sm:w-48 md:w-56 shrink-0 aspect-[2/3] rounded-xl overflow-hidden bg-[var(--bg-surface-2)] border border-[var(--border-strong)] mx-auto md:mx-0 imwbd-pop-in">
            {posterImg ? (
              <img
                src={posterImg}
                alt={item?.title || card.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Film className="w-10 h-10 text-[#00b7ba]/50" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-4 imwbd-hero-stagger">
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[var(--text-muted)] tabular-nums mb-2">
                <span>{(item?.type || card.type) === 'tvshows' ? 'TV Series' : 'Movie'}</span>
                {typeof item?.season === 'number' && item.season > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#00b7ba] font-semibold">Season {item.season}</span>
                  </>
                )}
                {(item?.year || card.year) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item?.year || card.year}</span>
                  </>
                )}
                {item?.runtime && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item.runtime}</span>
                  </>
                )}
                {(item?.quality || card.quality) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#00b7ba] font-semibold">
                      {item?.quality || card.quality}
                    </span>
                  </>
                )}
                {(item?.rating || card.rating) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--gold)] font-semibold">
                      <Star className="w-3.5 h-3.5 fill-current" />
                      {item?.rating || card.rating}/10
                    </span>
                  </>
                )}
              </div>

              <h1
                className="text-xl sm:text-3xl font-bold text-[var(--text-primary)] leading-snug"
                style={{ textWrap: 'balance' }}
              >
                {item?.title || card.title}
              </h1>

              {item?.original && item.original !== item.title && (
                <p className="text-sm text-[var(--text-muted)] mt-1">Original title: {item.original}</p>
              )}
            </div>

            {/* Metadata text line (zero-pill discipline) */}
            {(item?.language ||
              item?.director ||
              (item?.genres && item.genres.length > 0) ||
              (item?.categories && item.categories.length > 0)) && (
              <div className="space-y-1.5 text-sm">
                {item.language && (
                  <p className="text-[var(--text-muted)]">
                    Language: <span className="text-[var(--text-primary)]">{item.language}</span>
                  </p>
                )}
                {item.director && (
                  <p className="text-[var(--text-muted)]">
                    {item.type === 'tvshows' ? 'Creator' : 'Director'}:{' '}
                    <span className="text-[var(--text-primary)]">{item.director}</span>
                  </p>
                )}
                {item.genres.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="text-[var(--text-muted)]">Genres:</span>
                    {item.genres.map((g, i) => (
                      <React.Fragment key={g.slug}>
                        <button
                          type="button"
                          onClick={() => onBrowseGenre(g.slug)}
                          className="text-[#00b7ba] hover:underline cursor-pointer"
                        >
                          {g.name}
                        </button>
                        {i < item.genres.length - 1 && (
                          <span className="text-[var(--text-muted)]" aria-hidden="true">
                            ·
                          </span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                )}
                {item.categories.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="text-[var(--text-muted)]">Categories:</span>
                    {item.categories.map((c, i) => (
                      <React.Fragment key={c.slug}>
                        <button
                          type="button"
                          onClick={() => onBrowseCollection(c.slug)}
                          className="text-[var(--text-primary)] hover:text-[#00b7ba] hover:underline cursor-pointer"
                        >
                          {c.name}
                        </button>
                        {i < item.categories.length - 1 && (
                          <span className="text-[var(--text-muted)]" aria-hidden="true">
                            ·
                          </span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Plot */}
            {item?.plot && (
              <div className="max-w-2xl">
                <p
                  className={`text-sm sm:text-base text-[var(--text-primary)]/90 leading-relaxed ${
                    plotExpanded ? '' : 'line-clamp-3'
                  }`}
                >
                  {item.plot}
                </p>
                {item.plot.length > 180 && (
                  <button
                    type="button"
                    onClick={() => setPlotExpanded((v) => !v)}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#00b7ba] hover:underline cursor-pointer"
                  >
                    {plotExpanded ? (
                      <>
                        Show less <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Read more <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Primary Actions */}
            {!loading && item && (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {allServers.length > 0 && (
                  <button
                    type="button"
                    onClick={openPlayerOverlay}
                    className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap imwbd-shine"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Fullscreen Player
                  </button>
                )}

                {totalDownloadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = currentSeason
                        ? 'episodes-section'
                        : packLinks.length > 0
                          ? 'packs-section'
                          : 'downloads-section';
                      document
                        .getElementById(targetId)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className={`inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold active:scale-[0.97] transition-all whitespace-nowrap cursor-pointer imwbd-dl-hover ${
                      allServers.length === 0
                        ? 'bg-[#00b7ba] text-[#04171a] hover:bg-[#19c8cb] imwbd-shine'
                        : 'bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
                    }`}
                  >
                    <Download className="w-4 h-4 imwbd-dl-icon" />
                    Download ({totalDownloadCount})
                  </button>
                )}

                {allServers.length === 0 && totalDownloadCount === 0 && (
                  <span className="inline-flex items-center min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bg-surface-3)] text-[var(--gold)] text-sm font-semibold">
                    Coming Soon
                  </span>
                )}

                {item.trailer_embed && (
                  <button
                    type="button"
                    onClick={openTrailerModal}
                    className="inline-flex items-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm font-medium text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer whitespace-nowrap"
                  >
                    <Youtube className="w-4 h-4 text-[var(--gold)]" />
                    Trailer
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {error && !loading && (
        <div className="p-6 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-2">
          <p className="text-sm text-[var(--text-primary)]">{error}</p>
        </div>
      )}

      {/* Season / Range ZIP Packs (v2.2.102 & v2.2.103 API) */}
      {item && packLinks.length > 0 && (
        <section id="packs-section" className="space-y-3 scroll-mt-20">
          <h2 className="inline-flex items-center gap-2 text-lg sm:text-xl font-bold text-[var(--text-primary)]">
            <Package className="w-5 h-5 text-[#00b7ba]" />
            <span>Season &amp; ZIP Packs</span>
            <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
              ({packLinks.length})
            </span>
          </h2>
          <div className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
            {packLinks.map((pack, idx) => (
              <div
                key={`pack-${pack.url}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-surface-2)] transition-colors imwbd-link-row"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">{pack.label}</p>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[#00b7ba] bg-[#00b7ba]/12 px-1.5 py-0.5 rounded">
                      ZIP
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                    {pack.quality && <span className="text-[#00b7ba]">{pack.quality}</span>}
                    {pack.quality && pack.lang && <span aria-hidden="true">·</span>}
                    {pack.lang && <span>{pack.lang}</span>}
                    {(pack.quality || pack.lang) && pack.size && <span aria-hidden="true">·</span>}
                    {pack.size && <span>{pack.size}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDownloadTap(pack)}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs sm:text-sm font-semibold hover:bg-[#19c8cb] active:scale-[0.97] transition-all cursor-pointer shrink-0 imwbd-shine imwbd-dl-hover"
                >
                  <Download className="w-4 h-4 imwbd-dl-icon" />
                  Download ZIP
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Download Links (Quality grouped for TV series, Season grouped otherwise) */}
      {item && groupedLinks.length > 0 && (
        <section id="downloads-section" className="space-y-4 scroll-mt-20">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
            {packLinks.length > 0 || (item.seasons && item.seasons.length > 0)
              ? 'More Download Links'
              : 'Download Links'}
          </h2>
          <div className="space-y-4">
            {groupedLinks.map(({ group, items }) => (
              <div
                key={group}
                className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] overflow-hidden"
              >
                {groupedLinks.length > 1 && (
                  <div className="px-4 py-2.5 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-xs font-semibold text-[#00b7ba]">
                    {group}
                  </div>
                )}
                <div className="divide-y divide-[var(--border-subtle)]">
                  {items.map((link, idx) => (
                    <div
                      key={`${link.url}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-surface-2)] transition-colors imwbd-link-row"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">{link.label}</p>
                        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                          {link.quality && <span className="text-[#00b7ba]">{link.quality}</span>}
                          {link.quality && link.lang && <span aria-hidden="true">·</span>}
                          {link.lang && <span>{link.lang}</span>}
                          {(link.quality || link.lang) && link.size && <span aria-hidden="true">·</span>}
                          {link.size && <span>{link.size}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadTap(link)}
                        className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs sm:text-sm font-semibold hover:bg-[#19c8cb] active:scale-[0.97] transition-all cursor-pointer shrink-0 imwbd-shine imwbd-dl-hover"
                      >
                        <Download className="w-4 h-4 imwbd-dl-icon" />
                        Download
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Screenshots */}
      {item && item.screenshots.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">Screenshots</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {item.screenshots.map((shot, idx) => (
              <button
                key={`${shot}-${idx}`}
                type="button"
                onClick={() => openLightbox(shot)}
                className="group relative aspect-video rounded-xl overflow-hidden bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] hover:border-[#00b7ba] transition-all duration-200 cursor-zoom-in"
              >
                <img
                  src={shot}
                  alt={`Screenshot ${idx + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <span className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-200 pointer-events-none" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Director / Creator & Cast */}
      {item && (directors.length > 0 || castMembers.length > 0) && (
        <section className="space-y-5">
          {directors.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
                {item.type === 'tvshows' ? 'Creator' : 'Director'}
              </h2>
              <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                {directors.map((person, idx) => (
                  <div
                    key={`${person.name}-${idx}`}
                    className="group w-28 shrink-0 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] hover:border-[#00b7ba]/45 hover:-translate-y-1 transition-all duration-200 p-2.5 text-center space-y-2"
                  >
                    <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-[var(--bg-surface-3)] flex items-center justify-center">
                      {person.photo ? (
                        <img
                          src={person.photo}
                          alt={person.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                        />
                      ) : (
                        <span className="text-sm font-semibold text-[#00b7ba]">
                          {person.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)] line-clamp-1">{person.name}</p>
                      {person.role && (
                        <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">{person.role}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {castMembers.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">Cast</h2>
              <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                {castMembers.map((person, idx) => (
                  <div
                    key={`${person.name}-${idx}`}
                    className="group w-28 shrink-0 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] hover:border-[#00b7ba]/45 hover:-translate-y-1 transition-all duration-200 p-2.5 text-center space-y-2"
                  >
                    <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-[var(--bg-surface-3)] flex items-center justify-center">
                      {person.photo ? (
                        <img
                          src={person.photo}
                          alt={person.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                        />
                      ) : (
                        <span className="text-sm font-semibold text-[#00b7ba]">
                          {person.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)] line-clamp-1">{person.name}</p>
                      {person.role && (
                        <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">{person.role}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Related Titles */}
      {item && item.related.length > 0 && (
        <HorizontalRow title="Similar Titles" items={item.related} onSelect={onSelectCard} />
      )}

      {/* Comments Section */}
      {item && item.id > 0 && (
        <section className="p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="inline-flex items-center gap-2 text-lg font-bold text-[var(--text-primary)]">
              <MessageSquare className="w-5 h-5 text-[#00b7ba]" />
              Comments ({comments.length})
            </h2>
          </div>

          <form onSubmit={handleCommentSubmit} className="space-y-3">
            {!authUser && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={cAuthor}
                  onChange={(e) => setCAuthor(e.target.value)}
                  placeholder="Your name"
                  className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
                />
                <input
                  type="email"
                  required
                  value={cEmail}
                  onChange={(e) => setCEmail(e.target.value)}
                  placeholder="Your email"
                  className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
                />
              </div>
            )}
            <textarea
              required
              minLength={2}
              maxLength={1000}
              rows={3}
              value={cContent}
              onChange={(e) => setCContent(e.target.value)}
              placeholder={
                authUser
                  ? `Comment as ${authUser.name}…`
                  : 'Leave a comment or report a broken link…'
              }
              className="w-full p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
            />
            {cError && <p className="text-xs text-[var(--gold)]">{cError}</p>}
            {cNotice && <p className="text-xs text-[#00b7ba]">{cNotice}</p>}
            <button
              type="submit"
              disabled={cSubmitting}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {cSubmitting ? 'Posting…' : 'Post Comment'}
            </button>
          </form>

          {commentsLoading ? (
            <p className="text-xs text-[var(--text-muted)]">Loading comments…</p>
          ) : comments.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No comments yet. Be the first to share your thoughts.</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {comments.map((cm) => (
                <div key={cm.id} className="py-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{cm.author}</span>
                    {cm.date && <span className="text-xs text-[var(--text-muted)]">{cm.date}</span>}
                  </div>
                  <p className="text-sm text-[var(--text-primary)]/90 leading-relaxed">{cm.content}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Player Overlay */}
      {showPlayer && item && (
        <PlayerOverlay
          item={item}
          servers={allServers}
          initialServer={activeServer?.name || preferredServer}
          initialServerUrl={activeServer?.url}
          playerPicture={playerPicture}
          autoLandscapeOnMobile={isMobileDevice()}
          onClose={() => closeActiveOverlay('player')}
        />
      )}

      {/* Trailer Modal */}
      {showTrailer && item?.trailer_embed && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => closeActiveOverlay('trailer')}
        >
          <div
            className="w-full max-w-4xl rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
              <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Trailer — {item.title}
              </p>
              <button
                type="button"
                aria-label="Close trailer"
                onClick={() => closeActiveOverlay('trailer')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                src={getAutoplayEmbedUrl(item.trailer_embed)}
                title="Trailer"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}

      {/* Screenshot Lightbox */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => closeActiveOverlay('lightbox')}
        >
          <button
            type="button"
            aria-label="Close screenshot"
            onClick={() => closeActiveOverlay('lightbox')}
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-[#151a1e] text-[#e9edf0] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxShot}
            alt="Full screenshot"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[90vh] rounded-xl object-contain"
          />
        </div>
      )}
      {downloadAdGate && appAds && (
        <AppAdGateModal
          mode="download"
          title={downloadAdGate.title}
          config={appAds}
          onComplete={() => {
            const target = downloadAdGate;
            setDownloadAdGate(null);
            if (target) {
              handleInAppDownloadLink(target.url, target.title).catch(() => {});
            }
          }}
          onCancel={() => setDownloadAdGate(null)}
        />
      )}
    </div>
  );
};
