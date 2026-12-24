import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Maximize,
  Minimize,
  Play,
} from 'lucide-react';
import type { ItemDetail, ServerSource } from '../types/imwbd.ts';
import { sanitizeIframeReferrer, sanitizeIframeSandbox } from '../lib/detailNormalize.ts';
import { isMobileDevice, setMobileFullscreenOrientation } from '../lib/downloads.ts';
import { getHistory, recordHistory } from '../lib/storage.ts';

interface PlayerOverlayProps {
  item: ItemDetail;
  servers?: ServerSource[];
  initialServer?: string;
  initialServerUrl?: string;
  autoLandscapeOnMobile?: boolean;
  onClose: () => void;
}

export const PlayerOverlay: React.FC<PlayerOverlayProps> = ({
  item,
  servers: serversProp,
  initialServer,
  initialServerUrl,
  autoLandscapeOnMobile = false,
  onClose,
}) => {
  const servers: ServerSource[] =
    serversProp && serversProp.length > 0 ? serversProp : item.servers;
  const savedHistory = getHistory().find((h) => h.id === item.id);

  const defaultServer =
    (initialServerUrl
      ? servers.find((s) => s.url === initialServerUrl)
      : undefined) ||
    servers.find((s) => s.name === (initialServer || savedHistory?.lastServer)) ||
    servers[0];

  const [activeServer, setActiveServer] = useState<ServerSource | undefined>(defaultServer);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const playerSandbox = sanitizeIframeSandbox(item.player?.sandbox);
  const playerReferrer = sanitizeIframeReferrer(item.player?.referrer);

  const isDirectVideo = Boolean(
    activeServer?.url &&
      !/[?&]imwbd_play=/i.test(activeServer.url) &&
      /\.(mp4|m3u8|webm)(\?.*)?$/i.test(activeServer.url),
  );

  useEffect(() => {
    if (activeServer) {
      recordHistory(item, { lastServer: activeServer.name });
    }
  }, [activeServer, item]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (autoLandscapeOnMobile && isMobileDevice()) {
      setMobileFullscreenOrientation(true).catch(() => {});
    }
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!autoLandscapeOnMobile) {
        setMobileFullscreenOrientation(fs).catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      setMobileFullscreenOrientation(false).catch(() => {});
    };
  }, [autoLandscapeOnMobile]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        if (isMobileDevice()) {
          await setMobileFullscreenOrientation(true);
        }
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
        if (!autoLandscapeOnMobile && isMobileDevice()) {
          await setMobileFullscreenOrientation(false);
        }
      }
    } catch {
      // ignore if fullscreen denied
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-[var(--bg-canvas)] flex flex-col overflow-hidden"
    >
      <header className="flex items-center justify-between gap-4 px-4 sm:px-6 h-14 bg-[var(--bg-surface-1)] border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit player"
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{item.title}</p>
            {activeServer && (
              <p className="text-[11px] text-[#00b7ba] truncate">{activeServer.name}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <div className="flex-1 bg-black flex items-center justify-center relative min-h-0">
        {!activeServer ? (
          <div className="text-center p-6 space-y-3">
            <Play className="w-10 h-10 text-[#00b7ba] mx-auto" />
            <p className="text-sm text-[#e9edf0]">No streaming server available for this title.</p>
          </div>
        ) : isDirectVideo ? (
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
            className="w-full h-full max-h-full object-contain"
          />
        ) : (
          <iframe
            key={activeServer.url}
            src={activeServer.url}
            title={`${item.title} — ${activeServer.name}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            sandbox={playerSandbox}
            referrerPolicy={playerReferrer}
            className="w-full h-full border-0"
          />
        )}
      </div>

      {(servers.length > 0 || isDirectVideo) && (
        <div className="px-4 sm:px-6 py-3 bg-[var(--bg-surface-1)] border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-xs font-medium text-[var(--text-muted)] shrink-0 mr-1">Servers:</span>
            {servers.map((srv) => {
              const selected = activeServer?.url === srv.url;
              return (
                <button
                  key={`${srv.name}-${srv.url}`}
                  type="button"
                  onClick={() => setActiveServer(srv)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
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
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[var(--text-muted)]">Speed:</span>
              {[1, 1.25, 1.5, 2].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setPlaybackRate(rate)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium tabular-nums cursor-pointer ${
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
    </div>
  );
};
