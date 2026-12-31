import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  Minimize2,
  Radio,
  RefreshCw,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import {
  buildVideoFilterCss,
  DEFAULT_VIDEO_FILTERS,
  loadVideoFilters,
  nextVideoScaleMode,
  normalizeVideoFilters,
  VideoFilterButton,
  VideoScaleButton,
  type VideoFilterState,
  type VideoScaleMode,
} from './VideoFilterControl.tsx';
import {
  closeNativeLiveTv,
  getLiveTvChannels,
  getLiveTvFavorites,
  getLiveTvRecent,
  isNativeLiveTvAvailable,
  openNativeLiveTv,
  recordLiveTvRecent,
  subscribeNativeLiveTv,
  toggleLiveTvFavorite,
} from '../lib/livetv.ts';
import { createCapacitorWebFetchLoader } from '../lib/hlsCapacitorLoader.ts';
import type { ConfigResponse, LiveTvChannel } from '../types/imwbd.ts';

interface LiveTvViewProps {
  tvMode?: boolean;
  playerPicture?: ConfigResponse['player_picture'];
  onRegisterOverlayBack?: (handler: (() => boolean) | null) => void;
}

const PAGE_STEP = 60;
const PRIORITY_GROUPS = [
  'Bangladesh',
  'Sports',
  'Indian Bangla',
  'Indian Entertainment',
  'Indian Movies',
  'Indian Music',
  'Kids',
  'Documentary & Wildlife',
  'International',
  'United States',
];

const SPECIAL_FAV = '__favorites__';
const SPECIAL_RECENT = '__recent__';

function isHlsStream(url: string): boolean {
  return /\.m3u8(\?|$)/i.test(url) || !/\.(mp4|webm|ts|mkv|mov)(\?|$)/i.test(url);
}

function resolveStreamUrl(rawUrl: string): { src: string; upgraded: boolean } {
  const shouldUpgrade =
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    /^http:/i.test(rawUrl);
  return {
    src: shouldUpgrade ? rawUrl.replace(/^http:/i, 'https:') : rawUrl,
    upgraded: shouldUpgrade,
  };
}

interface ChannelLogoProps {
  channel: LiveTvChannel;
  size?: 'sm' | 'md';
}

const ChannelLogo: React.FC<ChannelLogoProps> = ({ channel, size = 'md' }) => {
  const [failed, setFailed] = useState(false);
  const initial = (channel.name || '?').trim().charAt(0).toUpperCase() || 'T';
  const dim = size === 'sm' ? 'w-10 h-10 text-sm' : 'w-12 h-12 sm:w-14 sm:h-14 text-base';

  if (!channel.logo || failed) {
    return (
      <div
        className={`${dim} rounded-xl bg-gradient-to-br from-[#00b7ba]/25 to-[#0b2a33] border border-[#00b7ba]/25 flex items-center justify-center font-bold text-[#5ef2f5] shrink-0 select-none`}
      >
        {initial}
      </div>
    );
  }

  return (
    <div
      className={`${dim} rounded-xl bg-white/95 border border-white/10 flex items-center justify-center p-1.5 overflow-hidden shrink-0`}
    >
      <img
        src={channel.logo}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
      />
    </div>
  );
};

export const LiveTvView: React.FC<LiveTvViewProps> = ({
  tvMode = false,
  playerPicture,
  onRegisterOverlayBack,
}) => {
  const [channels, setChannels] = useState<LiveTvChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [activeGroup, setActiveGroup] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [shownCount, setShownCount] = useState(PAGE_STEP);

  const [favorites, setFavorites] = useState<string[]>(() => getLiveTvFavorites());
  const [recents, setRecents] = useState<string[]>(() => getLiveTvRecent());

  const [current, setCurrent] = useState<LiveTvChannel | null>(null);
  const [playerStatus, setPlayerStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [playerMsg, setPlayerMsg] = useState('');
  const [playerErrorCode, setPlayerErrorCode] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [tvPlayerOpen, setTvPlayerOpen] = useState(false);

  const defaultFilters = useMemo<VideoFilterState>(
    () => (playerPicture?.enabled ? normalizeVideoFilters(playerPicture) : DEFAULT_VIDEO_FILTERS),
    [playerPicture],
  );
  const [videoFilters, setVideoFilters] = useState<VideoFilterState>(() =>
    loadVideoFilters(defaultFilters),
  );
  const [scaleMode, setScaleMode] = useState<VideoScaleMode>('fit');

  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const playerShellRef = useRef<HTMLDivElement>(null);
  const upgradedRef = useRef(false);
  const filteredRef = useRef<LiveTvChannel[]>([]);
  const channelsRef = useRef<LiveTvChannel[]>([]);
  const tvPlayerOpenRef = useRef(false);
  tvPlayerOpenRef.current = tvPlayerOpen;

  const loadChannels = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const list = await getLiveTvChannels(force);
      setChannels(list);
      setCurrent((prev) => {
        if (prev && list.some((c) => c.url === prev.url)) return prev;
        return null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Live TV channels.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadChannels(false);
  }, [loadChannels]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const stopPlayback = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }, []);

  const closeTvPlayer = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    stopPlayback();
    setTvPlayerOpen(false);
  }, [stopPlayback]);

  useEffect(() => {
    if (!onRegisterOverlayBack) return;
    onRegisterOverlayBack(() => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
        return true;
      }
      if (tvPlayerOpen) {
        closeTvPlayer();
        return true;
      }
      return false;
    });
    return () => onRegisterOverlayBack(null);
  }, [onRegisterOverlayBack, tvPlayerOpen, closeTvPlayer]);

  useEffect(() => {
    const unsub = subscribeNativeLiveTv({
      onChannelChanged: (data) => {
        if (!data?.url) return;
        const matched =
          channelsRef.current.find((c) => c.url === data.url) || {
            name: data.name || 'Live TV',
            group: data.group || '',
            logo: '',
            url: data.url,
          };
        setCurrent(matched);
        setPlayerErrorCode('');
        setPlayerMsg('');
        setPlayerStatus('playing');
        setRecents(recordLiveTvRecent(matched.url));
      },
      onPlayerError: (data) => {
        setPlayerStatus('error');
        setPlayerErrorCode(data.code || 'EXOPLAYER_ERROR');
        setPlayerMsg(data.message || 'Unable to play this stream.');
      },
    });
    return () => {
      unsub();
      closeNativeLiveTv().catch(() => {});
    };
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const startWebPlayback = useCallback(
    (channel: LiveTvChannel, rawHttpOverride = false) => {
      const video = videoRef.current;
      if (!video) return;

      const resolved = rawHttpOverride
        ? { src: channel.url, upgraded: false }
        : resolveStreamUrl(channel.url);
      upgradedRef.current = resolved.upgraded;

      const tryPlay = () => {
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // Autoplay blocked or interrupted; keep controls visible for manual play
          });
        }
      };

      const failStream = (code: string, detail: string) => {
        setPlayerStatus('error');
        setPlayerErrorCode(code);
        setPlayerMsg(detail);
      };

      if (isHlsStream(channel.url) && Hls.isSupported()) {
        let mediaRecoverTries = 0;
        let triedUnupgradedHttp = rawHttpOverride;
        const capLoader = createCapacitorWebFetchLoader();
        const hls = new Hls({
          enableWorker: !capLoader,
          lowLatencyMode: false,
          backBufferLength: 30,
          ...(capLoader ? { loader: capLoader } : {}),
          xhrSetup: (xhr) => {
            xhr.withCredentials = false;
          },
        });
        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          tryPlay();
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoverTries++ < 2) {
            hls.recoverMediaError();
            return;
          }
          if (
            data.type === Hls.ErrorTypes.NETWORK_ERROR &&
            upgradedRef.current &&
            !triedUnupgradedHttp
          ) {
            triedUnupgradedHttp = true;
            if (hlsRef.current === hls) {
              hls.destroy();
              hlsRef.current = null;
            }
            startWebPlayback(channel, true);
            return;
          }
          if (hlsRef.current === hls) {
            hls.destroy();
            hlsRef.current = null;
          }
          const httpStatus = data.response?.code;
          const statusSuffix =
            typeof httpStatus === 'number' && httpStatus > 0 ? ` (HTTP ${httpStatus})` : '';
          const code = `${data.type} / ${data.details}${statusSuffix}`;
          let detail = data.reason || '';
          if (!detail) {
            if (httpStatus === 0 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              detail = upgradedRef.current
                ? 'Stream server unreachable, offline, or blocked by CORS/HTTPS restriction.'
                : 'Stream server is offline (404/down) or blocked by browser CORS policy.';
            } else if (typeof httpStatus === 'number' && httpStatus >= 400) {
              detail = `Stream server responded with HTTP ${httpStatus}.`;
            } else {
              detail = 'This channel could not be played. Try retrying or switch channel.';
            }
          }
          failStream(code, detail);
        });

        hls.loadSource(resolved.src);
        hls.attachMedia(video);
      } else {
        video.src = resolved.src;
        tryPlay();
      }
    },
    [],
  );

  const playChannel = useCallback(
    (channel: LiveTvChannel, shouldScroll = true) => {
      stopPlayback();
      setCurrent(channel);
      setPlayerStatus('loading');
      setPlayerErrorCode('');
      setPlayerMsg('Connecting to live stream...');
      setRecents(recordLiveTvRecent(channel.url));

      const wasOpen = tvPlayerOpenRef.current;
      setTvPlayerOpen(true);
      startWebPlayback(channel, false);
      if (shouldScroll && !tvMode && !wasOpen) {
        requestAnimationFrame(() => {
          playerShellRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    },
    [stopPlayback, startWebPlayback, tvMode],
  );

  const openInNativeFallback = useCallback(
    (channel: LiveTvChannel) => {
      if (!isNativeLiveTvAvailable()) return;
      stopPlayback();
      const pool = filteredRef.current.length > 0 ? filteredRef.current : channelsRef.current;
      openNativeLiveTv(channel, pool)
        .then(() => {
          setPlayerStatus('playing');
          setPlayerMsg('');
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Native player unavailable.';
          setPlayerStatus('error');
          setPlayerErrorCode('NATIVE_PLAYER_ERROR');
          setPlayerMsg(msg);
        });
    },
    [stopPlayback],
  );

  const toggleFullscreen = useCallback(async () => {
    const shell = playerShellRef.current;
    if (!shell) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (shell.requestFullscreen) {
        await shell.requestFullscreen();
      } else if (videoRef.current && 'webkitEnterFullscreen' in videoRef.current) {
        (videoRef.current as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen();
      }
    } catch {
      // ignore fullscreen permission errors
    }
  }, []);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of channels) {
      counts.set(ch.group, (counts.get(ch.group) || 0) + 1);
    }
    const allNames = Array.from(counts.keys());
    const prioritized = PRIORITY_GROUPS.filter((g) => counts.has(g));
    const rest = allNames
      .filter((g) => !PRIORITY_GROUPS.includes(g))
      .sort((a, b) => a.localeCompare(b));
    return [...prioritized, ...rest].map((name) => ({
      name,
      count: counts.get(name) || 0,
    }));
  }, [channels]);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const favSet = new Set(favorites);
    const recentOrder = new Map(recents.map((u, idx) => [u, idx]));

    let base = channels;
    if (activeGroup === SPECIAL_FAV) {
      base = channels.filter((c) => favSet.has(c.url));
    } else if (activeGroup === SPECIAL_RECENT) {
      base = channels
        .filter((c) => recentOrder.has(c.url))
        .sort((a, b) => (recentOrder.get(a.url) ?? 999) - (recentOrder.get(b.url) ?? 999));
    } else if (activeGroup) {
      base = channels.filter((c) => c.group === activeGroup);
    }

    if (!q) return base;
    return base.filter(
      (c) => c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q),
    );
  }, [channels, activeGroup, searchQuery, favorites, recents]);

  useEffect(() => {
    setShownCount(PAGE_STEP);
  }, [activeGroup, searchQuery]);

  filteredRef.current = filteredChannels;
  channelsRef.current = channels;

  const currentIdxInFiltered = useMemo(() => {
    if (!current) return -1;
    return filteredChannels.findIndex((c) => c.url === current.url);
  }, [current, filteredChannels]);

  const switchRelativeChannel = useCallback(
    (delta: number) => {
      const pool = filteredChannels.length > 0 ? filteredChannels : channels;
      if (pool.length === 0) return;
      const idx = current ? pool.findIndex((c) => c.url === current.url) : -1;
      const nextIdx =
        idx === -1 ? (delta > 0 ? 0 : pool.length - 1) : (idx + delta + pool.length) % pool.length;
      playChannel(pool[nextIdx], false);
    },
    [filteredChannels, channels, current, playChannel],
  );

  // TV remote / keyboard channel zapping, close & fullscreen shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'Escape' && tvMode && tvPlayerOpen) {
        e.preventDefault();
        closeTvPlayer();
        return;
      }
      if (e.key === 'PageUp' || e.key === '[') {
        if (tvMode && !tvPlayerOpen && !current) return;
        e.preventDefault();
        switchRelativeChannel(-1);
      } else if (e.key === 'PageDown' || e.key === ']') {
        if (tvMode && !tvPlayerOpen && !current) return;
        e.preventDefault();
        switchRelativeChannel(1);
      } else if (e.key.toLowerCase() === 'f' && current && (!tvMode || tvPlayerOpen)) {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, switchRelativeChannel, toggleFullscreen, tvMode, tvPlayerOpen, closeTvPlayer]);

  const handleToggleFavorite = (url: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setFavorites(toggleLiveTvFavorite(url));
  };

  const visibleChannels = filteredChannels.slice(0, shownCount);
  const hasMore = shownCount < filteredChannels.length;
  const videoFilterCss = buildVideoFilterCss(videoFilters);
  const videoObjectFitClass =
    scaleMode === 'fill'
      ? 'object-cover'
      : scaleMode === 'stretch'
        ? 'object-fill'
        : 'object-contain';

  const isCurrentFav = current ? favorites.includes(current.url) : false;

  return (
    <div className="space-y-6 imwbd-view-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#00b7ba]/15 border border-[#00b7ba]/35 flex items-center justify-center text-[#00b7ba] shrink-0">
            <Radio className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                Live TV
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/35 text-[10px] font-bold uppercase tracking-wider text-red-400">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                IPTV
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] tabular-nums">
              {loading
                ? 'Loading live channels...'
                : `${channels.length.toLocaleString()} live channels across ${groups.length} categories`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadChannels(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 text-[#00b7ba] ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Compact last-error hint when player is closed */}
      {!tvPlayerOpen && current && playerStatus === 'error' && (
        <div className="p-3.5 rounded-xl bg-[#0e151b] border border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-white truncate">
              {current.name}: Stream Unavailable
            </span>
            {playerErrorCode && (
              <span className="px-2 py-0.5 rounded bg-[#13282c] border border-[#00b7ba]/60 text-[11px] font-mono text-[#5ef2f5] shrink-0">
                {playerErrorCode}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => playChannel(current, false)}
            className="min-h-[36px] px-3.5 rounded-lg bg-[#00b7ba] text-[#04171a] text-xs font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Live Video Player Shell (hidden by default; sticky below header while scrolling on Mobile/PC) */}
      <div
        className={
          !tvPlayerOpen
            ? 'hidden'
            : tvMode || isFullscreen
              ? ''
              : 'sticky top-14 md:top-16 z-30 -mx-2 px-2 pt-1.5 pb-2 bg-[var(--bg-canvas)]'
        }
      >
        <div
          ref={playerShellRef}
          role={tvMode && tvPlayerOpen ? 'dialog' : undefined}
          aria-modal={tvMode && tvPlayerOpen ? true : undefined}
          aria-label={tvMode && tvPlayerOpen ? current?.name || 'Live TV Player' : undefined}
          className={
            !tvPlayerOpen
              ? 'hidden'
              : tvMode
                ? 'fixed inset-0 z-50 bg-black flex flex-col justify-center w-screen h-screen rounded-none border-0'
                : `rounded-2xl overflow-hidden bg-black border border-[var(--border-strong)] shadow-[0_14px_34px_rgba(0,0,0,0.55)] ${
                    isFullscreen ? 'rounded-none border-0 flex flex-col justify-center h-screen w-screen' : ''
                  }`
          }
        >
          <div
            className={`relative w-full bg-black ${
              isFullscreen || (tvMode && tvPlayerOpen)
                ? 'flex-1 min-h-0'
                : 'aspect-video max-h-[38vh] sm:max-h-[50vh]'
            }`}
          >
          <video
            ref={videoRef}
            controls
            playsInline
            autoPlay
            style={videoFilterCss ? { filter: videoFilterCss } : undefined}
            onPlaying={() => {
              setPlayerStatus('playing');
              setPlayerMsg('');
            }}
            onWaiting={() => {
              if (current) {
                setPlayerStatus('loading');
                setPlayerMsg('Buffering...');
              }
            }}
            onError={() => {
              const video = videoRef.current;
              if (!hlsRef.current && video?.getAttribute('src')) {
                const mediaErr = video.error;
                const codeMap: Record<number, string> = {
                  1: 'MEDIA_ERR_ABORTED',
                  2: 'MEDIA_ERR_NETWORK',
                  3: 'MEDIA_ERR_DECODE',
                  4: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
                };
                const errCode = mediaErr
                  ? `${codeMap[mediaErr.code] || 'MEDIA_ERR'} (${mediaErr.code})`
                  : 'VIDEO_ERROR';
                setPlayerStatus('error');
                setPlayerErrorCode(errCode);
                setPlayerMsg(
                  mediaErr?.message ||
                    'Browser video player could not decode or load this stream.',
                );
              }
            }}
            className={`w-full h-full bg-black ${videoObjectFitClass}`}
          />

          {/* Compact player picture & screen scale controls (matches movie player) */}
          <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5">
            <VideoFilterButton
              filters={videoFilters}
              onChange={setVideoFilters}
              defaults={defaultFilters}
              openUpward={false}
              align="left"
              compact
            />
            <VideoScaleButton
              mode={scaleMode}
              onCycle={() => setScaleMode((m) => nextVideoScaleMode(m))}
              compact
            />
          </div>

          {/* Empty state / Loading / Error overlay */}
          {!current && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#0b151c] via-[#091016] to-[#060a0e]">
              <div className="w-16 h-16 rounded-2xl bg-[#00b7ba]/15 border border-[#00b7ba]/30 flex items-center justify-center text-[#00b7ba] mb-4">
                <Tv className="w-8 h-8" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white mb-1">
                Select a channel to start watching
              </h2>
              <p className="text-xs sm:text-sm text-white/65 max-w-md mb-5">
                Pick any channel below or use Page Up / Page Down on your TV remote to switch live streams.
              </p>
              {channels.length > 0 && (
                <button
                  type="button"
                  onClick={() => playChannel(filteredChannels[0] || channels[0], false)}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-bold hover:brightness-110 transition cursor-pointer"
                >
                  <Radio className="w-4 h-4" />
                  Play {(filteredChannels[0] || channels[0]).name}
                </button>
              )}
            </div>
          )}

          {current && (playerStatus === 'loading' || playerStatus === 'error') && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center p-4 bg-black/55 text-center">
              {playerStatus === 'loading' ? (
                <>
                  <Loader2 className="w-9 h-9 text-[#00b7ba] animate-spin mb-2" />
                  <p className="text-xs sm:text-sm font-medium text-white/90">{playerMsg}</p>
                </>
              ) : (
                <div className="pointer-events-auto max-w-sm rounded-xl bg-[#0e151b]/95 border border-white/15 p-4 space-y-3">
                  <div className="flex items-center justify-center gap-2 text-amber-400">
                    <AlertCircle className="w-5 h-5" />
                    <span className="text-sm font-semibold">Stream Unavailable</span>
                  </div>
                  {playerErrorCode && (
                    <p className="inline-block max-w-full break-all px-2.5 py-1 rounded-lg bg-[#13282c] border border-[#00b7ba]/60 text-[11px] font-mono font-semibold text-[#5ef2f5]">
                      {playerErrorCode}
                    </p>
                  )}
                  <p className="text-xs text-white/75 leading-relaxed">{playerMsg}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => playChannel(current, false)}
                      className="min-h-[38px] px-4 rounded-lg bg-[#00b7ba] text-[#04171a] text-xs font-bold cursor-pointer"
                    >
                      Retry
                    </button>
                    {isNativeLiveTvAvailable() && (
                      <button
                        type="button"
                        onClick={() => openInNativeFallback(current)}
                        className="min-h-[38px] px-4 rounded-lg bg-white/15 border border-white/20 text-white text-xs font-semibold hover:bg-white/25 cursor-pointer"
                      >
                        Native Player
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => switchRelativeChannel(1)}
                      className="min-h-[38px] px-4 rounded-lg bg-white/10 text-white text-xs font-semibold hover:bg-white/20 cursor-pointer"
                    >
                      Next Channel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Now Playing Toolbar */}
        <div className="px-3.5 sm:px-5 py-3 bg-[var(--bg-surface-1)] border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 sm:flex-1">
            {current ? (
              <>
                <ChannelLogo channel={current} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate">
                      {current.name}
                    </p>
                    {playerStatus === 'playing' && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 text-[10px] font-bold uppercase shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                        Live
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {current.group}
                    {currentIdxInFiltered >= 0
                      ? ` · ${currentIdxInFiltered + 1} / ${filteredChannels.length}`
                      : ''}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                Ready to stream live channels on phone, PC, and Android TV
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            {current && (
              <button
                type="button"
                onClick={(e) => handleToggleFavorite(current.url, e)}
                aria-label={isCurrentFav ? 'Remove from favorites' : 'Add to favorites'}
                title={isCurrentFav ? 'Remove favorite' : 'Favorite channel'}
                className={`inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border transition-colors cursor-pointer ${
                  isCurrentFav
                    ? 'bg-[#f5b50a]/15 border-[#f5b50a]/50 text-[#f5b50a]'
                    : 'bg-[var(--bg-surface-2)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
                }`}
              >
                <Star className={`w-4 h-4 ${isCurrentFav ? 'fill-current' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={() => switchRelativeChannel(-1)}
              disabled={channels.length === 0}
              aria-label="Previous channel"
              title="Previous channel"
              className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Prev</span>
            </button>
            <button
              type="button"
              onClick={() => switchRelativeChannel(1)}
              disabled={channels.length === 0}
              aria-label="Next channel"
              title="Next channel"
              className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] disabled:opacity-40 cursor-pointer"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            {tvPlayerOpen && (
              <button
                type="button"
                onClick={closeTvPlayer}
                aria-label="Close live player"
                title="Close player"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-red-500/20 border border-red-500/50 text-xs font-bold text-red-300 hover:bg-red-500/30 cursor-pointer"
              >
                <X className="w-4 h-4" />
                {tvMode ? 'Back' : 'Close'}
              </button>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Search & Category Controls */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search channels or country (e.g. Sports, Bangla)..."
              aria-label="Search live TV channels"
              className="w-full min-h-[44px] pl-10 pr-9 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] tabular-nums sm:ml-auto">
            Showing {Math.min(visibleChannels.length, filteredChannels.length).toLocaleString()} of{' '}
            {filteredChannels.length.toLocaleString()} channels
          </p>
        </div>

        {/* Horizontal Category Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-2 px-1.5 -mx-1.5">
          <button
            type="button"
            onClick={() => setActiveGroup('')}
            className={`min-h-[40px] px-4 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeGroup === ''
                ? 'bg-[#00b7ba] border-[#00b7ba] text-[#04171a]'
                : 'bg-[var(--bg-surface-1)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
            }`}
          >
            All ({channels.length})
          </button>

          {favorites.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveGroup(SPECIAL_FAV)}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeGroup === SPECIAL_FAV
                  ? 'bg-[#f5b50a] border-[#f5b50a] text-[#1a1302]'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#f5b50a]/60'
              }`}
            >
              <Star className="w-3.5 h-3.5 fill-current" />
              Favorites ({favorites.length})
            </button>
          )}

          {recents.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveGroup(SPECIAL_RECENT)}
              className={`min-h-[40px] px-4 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeGroup === SPECIAL_RECENT
                  ? 'bg-[#00b7ba] border-[#00b7ba] text-[#04171a]'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
              }`}
            >
              Recent ({recents.length})
            </button>
          )}

          {groups.map((g) => (
            <button
              key={g.name}
              type="button"
              onClick={() => setActiveGroup(g.name)}
              className={`min-h-[40px] px-4 rounded-xl border text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeGroup === g.name
                  ? 'bg-[#00b7ba] border-[#00b7ba] text-[#04171a] font-semibold'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
              }`}
            >
              {g.name} <span className="opacity-70 text-[11px] tabular-nums">({g.count})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Channel Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="h-[118px] rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="p-10 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-4">
          <p className="text-base font-semibold text-[var(--text-primary)]">
            Could not load Live TV channels
          </p>
          <p className="text-sm text-[var(--text-muted)]">{error}</p>
          <button
            type="button"
            onClick={() => loadChannels(true)}
            className="min-h-[44px] px-6 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredChannels.length === 0 ? (
        <div className="p-10 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-2">
          <p className="text-base font-semibold text-[var(--text-primary)]">No matching channels</p>
          <p className="text-sm text-[var(--text-muted)]">
            Try a different category or clear your search filter.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
            {visibleChannels.map((ch) => {
              const isPlaying = current?.url === ch.url;
              const isFav = favorites.includes(ch.url);
              return (
                <div
                  key={ch.url}
                  className="relative group"
                >
                  <button
                    type="button"
                    onClick={() => playChannel(ch)}
                    className={`w-full h-full min-h-[122px] p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2.5 text-center transition-all cursor-pointer ${
                      isPlaying
                        ? 'bg-[#00b7ba]/15 border-[#00b7ba] shadow-[0_0_24px_rgba(0,183,186,0.22)]'
                        : 'bg-[var(--bg-surface-1)] border-[var(--border-subtle)] hover:border-[#00b7ba]/70 hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    {isPlaying && (
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500 text-white text-[9px] font-bold uppercase">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                        On Air
                      </span>
                    )}
                    <ChannelLogo channel={ch} />
                    <div className="min-w-0 w-full space-y-0.5">
                      <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] line-clamp-2 leading-snug">
                        {ch.name}
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)] truncate">
                        {ch.group}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleToggleFavorite(ch.url, e)}
                    aria-label={isFav ? `Remove ${ch.name} from favorites` : `Favorite ${ch.name}`}
                    className={`absolute top-2 right-2 p-1.5 rounded-lg transition-opacity cursor-pointer ${
                      isFav
                        ? 'text-[#f5b50a] opacity-100'
                        : 'imwbd-tv-reveal text-[var(--text-muted)] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[#f5b50a]'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setShownCount((n) => n + PAGE_STEP)}
                className="min-h-[46px] px-8 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-sm font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] hover:text-[#00b7ba] transition-colors cursor-pointer"
              >
                Show more ({(filteredChannels.length - shownCount).toLocaleString()} left)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
