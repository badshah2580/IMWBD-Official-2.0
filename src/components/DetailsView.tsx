import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Film,
  Maximize,
  MessageSquare,
  Minimize,
  Play,
  Send,
  Share2,
  Star,
  X,
  Youtube,
} from 'lucide-react';
import { getComments, getItemDetail, postComment } from '../lib/api.ts';
import { getHistory, isInWatchlist, recordHistory, toggleWatchlist } from '../lib/storage.ts';
import type {
  AuthUser,
  CardItem,
  CommentItem,
  DownloadLink,
  ItemDetail,
  PersonInfo,
  ServerSource,
} from '../types/imwbd.ts';
import { HorizontalRow } from './HorizontalRow.tsx';
import { PlayerOverlay } from './PlayerOverlay.tsx';

interface DetailsViewProps {
  card: CardItem;
  preferredServer: string;
  authUser: AuthUser | null;
  authToken: string | null;
  onBack: () => void;
  onSelectCard: (item: CardItem) => void;
  onBrowseGenre: (slug: string) => void;
  onBrowseCollection: (slug: string) => void;
  onWatchlistChange?: () => void;
  onRegisterOverlayBack?: (handler: (() => boolean) | null) => void;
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
  preferredServer,
  authUser,
  authToken,
  onBack,
  onSelectCard,
  onBrowseGenre,
  onBrowseCollection,
  onWatchlistChange,
  onRegisterOverlayBack,
}) => {
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [plotExpanded, setPlotExpanded] = useState(false);
  const [saved, setSaved] = useState(() => isInWatchlist(card.id));
  const [showPlayer, setShowPlayer] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Inline top player state (auto-plays on content page open)
  const [activeServer, setActiveServer] = useState<ServerSource | undefined>(undefined);
  const [isInlineFullscreen, setIsInlineFullscreen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const inlinePlayerRef = useRef<HTMLDivElement>(null);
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
  }, [onRegisterOverlayBack, showPlayer, showTrailer, lightboxShot]);

  useEffect(() => {
    const onFsChange = () => {
      setIsInlineFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setDetail(null);
    setActiveServer(undefined);
    setShowPlayer(false);
    setShowTrailer(false);
    setLightboxShot(null);
    setPlotExpanded(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    getItemDetail(card.id, card.type, card.web_url)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setSaved(isInWatchlist(res.id));
        const savedHist = getHistory().find((h) => h.id === res.id);
        const initialSrv =
          res.servers.find((s) => s.name === (preferredServer || savedHist?.lastServer)) ||
          res.servers[0];
        setActiveServer(initialSrv);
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
  }, [card.id, card.type, card.web_url, preferredServer]);

  const item: ItemDetail | null = detail;
  const heroBg = item?.backdrop || item?.poster || card.backdrop || card.poster;
  const posterImg = item?.poster || card.poster;
  const savedHistory = item ? getHistory().find((h) => h.id === item.id) : undefined;
  const isDirectVideo = Boolean(
    activeServer?.url && /\.(mp4|m3u8|webm)(\?.*)?$/i.test(activeServer.url),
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
    if (!el) {
      openPlayerOverlay();
      return;
    }
    try {
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else {
          openPlayerOverlay();
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      openPlayerOverlay();
    }
  };

  const groupedLinks = useMemo(() => {
    if (!item) return [];
    return groupLinks(item.links, item.type === 'tvshows');
  }, [item]);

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

  const openExternalUrl = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadTap = (link: DownloadLink) => {
    const isDirect = /\.(mp4|mkv|zip|avi)(\?.*)?$/i.test(link.url);
    if (isDirect) {
      const a = document.createElement('a');
      a.href = link.url;
      a.download = '';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      openExternalUrl(link.url);
    }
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
    <div className="space-y-8 pb-8">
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
      ) : item && item.servers.length > 0 && activeServer ? (
        <section
          ref={inlinePlayerRef}
          className="rounded-2xl overflow-hidden bg-[var(--bg-surface-1)] border border-[var(--border-strong)] flex flex-col"
        >
          <div className="relative aspect-video bg-black w-full">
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
                className="w-full h-full object-contain"
              />
            ) : (
              <iframe
                key={activeServer.url}
                src={getAutoplayEmbedUrl(activeServer.url)}
                title={`${item.title} — ${activeServer.name}`}
                allow="autoplay *; encrypted-media *; picture-in-picture; fullscreen *"
                allowFullScreen
                sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
                referrerPolicy="strict-origin-when-cross-origin"
                className="w-full h-full border-0"
              />
            )}
          </div>

          <div className="px-3.5 sm:px-4 py-2.5 bg-[var(--bg-surface-1)] border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar min-w-0">
              <span className="text-xs font-medium text-[var(--text-muted)] shrink-0">Servers:</span>
              {item.servers.map((srv) => {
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

            <div className="flex items-center gap-2 shrink-0">
              {isDirectVideo && (
                <div className="flex items-center gap-1">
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
              <button
                type="button"
                onClick={toggleInlineFullscreen}
                aria-label={isInlineFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
              >
                {isInlineFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">
                  {isInlineFullscreen ? 'Exit' : 'Fullscreen'}
                </span>
              </button>
            </div>
          </div>
        </section>
      ) : null}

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
          <div className="w-36 sm:w-48 md:w-56 shrink-0 aspect-[2/3] rounded-xl overflow-hidden bg-[var(--bg-surface-2)] border border-[var(--border-strong)] mx-auto md:mx-0">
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

          <div className="flex-1 min-w-0 space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[var(--text-muted)] tabular-nums mb-2">
                <span>{(item?.type || card.type) === 'tvshows' ? 'TV Series' : 'Movie'}</span>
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
                {item.servers.length > 0 && (
                  <button
                    type="button"
                    onClick={openPlayerOverlay}
                    className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Fullscreen Player
                  </button>
                )}

                {item.links.length > 0 && (
                  <a
                    href="#downloads-section"
                    className={`inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                      item.servers.length === 0
                        ? 'bg-[#00b7ba] text-[#04171a] hover:bg-[#19c8cb]'
                        : 'bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
                    }`}
                  >
                    <Download className="w-4 h-4" />
                    Download ({item.links.length})
                  </a>
                )}

                {item.servers.length === 0 && item.links.length === 0 && (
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

      {/* Download Links (Quality grouped for TV series, Season grouped otherwise) */}
      {item && groupedLinks.length > 0 && (
        <section id="downloads-section" className="space-y-4">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">Download Links</h2>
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
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-surface-2)] transition-colors"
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
                        className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs sm:text-sm font-semibold hover:bg-[#19c8cb] active:scale-[0.98] transition-all cursor-pointer shrink-0"
                      >
                        <Download className="w-4 h-4" />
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
                className="aspect-video rounded-xl overflow-hidden bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] hover:border-[#00b7ba] transition-colors cursor-pointer"
              >
                <img
                  src={shot}
                  alt={`Screenshot ${idx + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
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
                    className="w-28 shrink-0 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] p-2.5 text-center space-y-2"
                  >
                    <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-[var(--bg-surface-3)] flex items-center justify-center">
                      {person.photo ? (
                        <img
                          src={person.photo}
                          alt={person.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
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
                    className="w-28 shrink-0 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] p-2.5 text-center space-y-2"
                  >
                    <div className="w-16 h-16 mx-auto rounded-full overflow-hidden bg-[var(--bg-surface-3)] flex items-center justify-center">
                      {person.photo ? (
                        <img
                          src={person.photo}
                          alt={person.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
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
          initialServer={activeServer?.name || preferredServer}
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
    </div>
  );
};
