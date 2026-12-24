import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Film, Play, Star, Tv } from 'lucide-react';
import type { CardItem } from '../types/imwbd.ts';

export function getCardKey(item: Pick<CardItem, 'id' | 'type' | 'web_url'>): string {
  return `${item.id}:${item.type}:${item.web_url || ''}`;
}

export const CardLoadingContext = createContext<string | null>(null);

interface PosterCardProps {
  item: CardItem;
  onSelect: (item: CardItem) => void;
  compact?: boolean;
  staggerIndex?: number;
}

export const PosterCard: React.FC<PosterCardProps> = ({
  item,
  onSelect,
  compact = false,
  staggerIndex,
}) => {
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const posterRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const loadingKey = useContext(CardLoadingContext);
  const isLoading = Boolean(loadingKey && loadingKey === getCardKey(item));

  useEffect(() => {
    setImgError(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [item.poster]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = posterRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / Math.max(1, r.width);
    const y = (e.clientY - r.top) / Math.max(1, r.height);
    el.style.setProperty('--ry', `${((x - 0.5) * 12).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${((0.5 - y) * 12).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    const el = posterRef.current;
    if (!el) return;
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
  };

  const showFallback = !item.poster || imgError;
  const typeLabel = item.anime ? 'Anime' : item.type === 'tvshows' ? 'Series' : 'Movie';
  const hasStagger = typeof staggerIndex === 'number';
  const staggerStyle = hasStagger
    ? ({ '--i': Math.min(staggerIndex, 10) } as React.CSSProperties)
    : undefined;

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      aria-busy={isLoading}
      style={staggerStyle}
      className={`imwbd-card ${isLoading ? 'is-loading' : ''} ${hasStagger ? 'imwbd-card-stagger' : ''} group text-left flex flex-col w-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00b7ba] active:scale-[0.97] transition-transform duration-150 cursor-pointer`}
    >
      <div
        ref={posterRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="imwbd-card-poster relative w-full aspect-[2/3] rounded-xl overflow-hidden bg-[var(--bg-surface-1)] border border-[var(--border-subtle)]"
      >
        {!showFallback ? (
          <img
            ref={imgRef}
            src={item.poster}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => setImgLoaded(true)}
            onError={() => {
              setImgError(true);
              setImgLoaded(true);
            }}
            className={`imwbd-card-img imwbd-img-fade w-full h-full object-cover ${
              imgLoaded ? 'is-loaded' : ''
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-gradient-to-br from-[var(--bg-surface-2)] via-[var(--bg-surface-1)] to-[var(--bg-canvas)]">
            {item.type === 'tvshows' ? (
              <Tv className="w-8 h-8 text-[#00b7ba]/60 mb-2" />
            ) : (
              <Film className="w-8 h-8 text-[#00b7ba]/60 mb-2" />
            )}
            <span className="text-xs font-medium text-[var(--text-muted)] line-clamp-3">{item.title}</span>
          </div>
        )}

        {/* Centered Play Icon Overlay on Hover / Tap / Preloading */}
        <div
          aria-hidden="true"
          className="imwbd-play-overlay absolute inset-0 z-[2] flex items-center justify-center pointer-events-none"
        >
          <span className="relative flex items-center justify-center">
            {isLoading && <span className="imwbd-play-spinner" />}
            <span className="imwbd-play-ring w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#00b7ba] text-[#04171a] flex items-center justify-center">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </span>
          </span>
        </div>

        <div className="absolute inset-x-0 bottom-0 h-20 z-[1] bg-gradient-to-t from-[#0e1215]/95 via-[#0e1215]/50 to-transparent pointer-events-none" />

        {item.soon && (
          <span className="absolute top-2 right-2 z-[3] px-2 py-0.5 text-[10px] font-semibold tracking-wide bg-[#0e1215]/85 text-[#f5b50a] rounded border border-[#f5b50a]/30">
            Soon
          </span>
        )}

        <div className="absolute inset-x-2.5 bottom-2 z-[3] flex items-center justify-between gap-2 text-[11px] font-medium tabular-nums pointer-events-none">
          <span className="text-[#e9edf0]/90 truncate">{item.quality || 'WEB-DL'}</span>
          {item.rating && (
            <span className="inline-flex items-center gap-1 text-[#f5b50a] shrink-0">
              <Star className="w-3 h-3 fill-[#f5b50a] text-[#f5b50a]" />
              {item.rating}
            </span>
          )}
        </div>
      </div>

      <div className="mt-2 px-0.5">
        <h3
          className={`${
            compact ? 'text-xs' : 'text-[13px]'
          } font-semibold leading-snug line-clamp-2 transition-colors duration-200 ${
            isLoading ? 'text-[#00b7ba]' : 'text-[var(--text-primary)] group-hover:text-[#00b7ba]'
          }`}
        >
          {item.title}
        </h3>
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums truncate">
          {item.year && <span>{item.year}</span>}
          {item.year && <span aria-hidden="true">·</span>}
          <span>{typeLabel}</span>
          {item.language && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{item.language}</span>
            </>
          )}
        </div>
      </div>
    </button>
  );
};

export const PosterCardSkeleton: React.FC = () => (
  <div className="flex flex-col w-full animate-pulse">
    <div className="w-full aspect-[2/3] rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)]" />
    <div className="mt-2 h-3.5 w-4/5 rounded bg-[var(--bg-surface-2)]" />
    <div className="mt-1.5 h-3 w-1/2 rounded bg-[var(--bg-surface-1)]" />
  </div>
);
