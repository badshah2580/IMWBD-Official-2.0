import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Scaling, SlidersHorizontal } from 'lucide-react';

export interface VideoFilterState {
  brightness: number; // -80 to +100
  contrast: number; // -80 to +100
  hue: number; // -180 to +180
  saturation: number; // -100 to +100
}

export type VideoScaleMode = 'fit' | 'fill' | 'stretch';

export const DEFAULT_VIDEO_FILTERS: VideoFilterState = {
  brightness: 0,
  contrast: 0,
  hue: 0,
  saturation: 0,
};

const STORAGE_KEY = 'imwbd-video-filters';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function normalizeVideoFilters(
  input?: Partial<VideoFilterState> | null,
): VideoFilterState {
  if (!input) return DEFAULT_VIDEO_FILTERS;
  return {
    brightness: clamp(Number(input.brightness ?? 0), -80, 100),
    contrast: clamp(Number(input.contrast ?? 0), -80, 100),
    hue: clamp(Number(input.hue ?? 0), -180, 180),
    saturation: clamp(Number(input.saturation ?? 0), -100, 100),
  };
}

export function loadVideoFilters(fallback?: Partial<VideoFilterState> | null): VideoFilterState {
  const base = normalizeVideoFilters(fallback);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<VideoFilterState>;
    return normalizeVideoFilters(parsed);
  } catch {
    return base;
  }
}

export function saveVideoFilters(filters: VideoFilterState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // ignore storage errors
  }
}

export function isDefaultVideoFilters(
  filters: VideoFilterState,
  defaults: VideoFilterState = DEFAULT_VIDEO_FILTERS,
): boolean {
  return (
    filters.brightness === defaults.brightness &&
    filters.contrast === defaults.contrast &&
    filters.hue === defaults.hue &&
    filters.saturation === defaults.saturation
  );
}

export function buildVideoFilterCss(filters: VideoFilterState): string | undefined {
  if (isDefaultVideoFilters(filters)) return undefined;
  const b = Math.max(0.2, 1 + filters.brightness / 100).toFixed(2);
  const c = Math.max(0.2, 1 + filters.contrast / 100).toFixed(2);
  const h = `${filters.hue}deg`;
  const s = Math.max(0, 1 + filters.saturation / 100).toFixed(2);
  return `brightness(${b}) contrast(${c}) hue-rotate(${h}) saturate(${s})`;
}

export function nextVideoScaleMode(mode: VideoScaleMode): VideoScaleMode {
  if (mode === 'fit') return 'fill';
  if (mode === 'fill') return 'stretch';
  return 'fit';
}

export function videoScaleLabel(mode: VideoScaleMode): string {
  if (mode === 'fill') return 'Fill';
  if (mode === 'stretch') return 'Stretch';
  return 'Fit';
}

/**
 * Computes CSS transform for embedded iframes so Fill/Stretch reliably fills all four sides
 * even when the embedded video inside a cross-origin iframe is letterboxed (e.g. 2.39:1 or 16:9).
 */
export function computeIframeScaleStyle(
  mode: VideoScaleMode,
  containerWidth: number,
  containerHeight: number,
): React.CSSProperties {
  if (mode === 'fit' || containerWidth <= 0 || containerHeight <= 0) {
    return {};
  }
  const containerAr = containerWidth / containerHeight;
  const refVideoAr = 16 / 9;

  if (mode === 'fill') {
    const arRatio = Math.max(containerAr / refVideoAr, refVideoAr / containerAr);
    const scale = Math.max(arRatio, 1.33);
    return {
      transform: `scale(${scale.toFixed(3)})`,
      transformOrigin: 'center center',
    };
  }

  // Stretch mode: aggressively cover both horizontal & vertical letterbox bars
  const sx = containerAr > refVideoAr ? containerAr / refVideoAr : 1.15;
  const sy = containerAr > refVideoAr ? 1.34 : (refVideoAr / containerAr) * 1.18;
  return {
    transform: `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
    transformOrigin: 'center center',
  };
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

const FilterSliderRow: React.FC<SliderRowProps> = ({ label, value, min, max, onChange }) => {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="grid grid-cols-[74px_1fr_32px] items-center gap-2.5 text-xs text-white/90 select-none">
      <span className="font-medium truncate">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: `linear-gradient(to right, #00b7ba 0%, #00b7ba ${pct}%, rgba(255,255,255,0.22) ${pct}%, rgba(255,255,255,0.22) 100%)`,
        }}
        className="w-full h-1 rounded-full appearance-none cursor-pointer accent-[#00b7ba]"
      />
      <span className="text-right font-mono tabular-nums text-[11px] text-white/85">
        {value}
      </span>
    </label>
  );
};

interface VideoFilterButtonProps {
  filters: VideoFilterState;
  onChange: (next: VideoFilterState) => void;
  defaults?: VideoFilterState;
  openUpward?: boolean;
  align?: 'left' | 'right';
  compact?: boolean;
}

export const VideoFilterButton: React.FC<VideoFilterButtonProps> = ({
  filters,
  onChange,
  defaults = DEFAULT_VIDEO_FILTERS,
  openUpward = true,
  align = 'right',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const active = !isDefaultVideoFilters(filters, defaults);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  const update = (patch: Partial<VideoFilterState>) => {
    const next = { ...filters, ...patch };
    onChange(next);
    saveVideoFilters(next);
  };

  const handleReset = () => {
    onChange(defaults);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div ref={wrapperRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Color & brightness filters"
        aria-expanded={open}
        title="Brightness & color"
        className={`inline-flex items-center justify-center gap-1 rounded-lg border transition-colors cursor-pointer ${
          compact
            ? 'min-h-[30px] min-w-[30px] px-1.5 backdrop-blur-md'
            : 'min-h-[36px] min-w-[36px] px-2.5 rounded-xl'
        } ${
          open || active
            ? 'bg-[#00b7ba]/25 border-[#00b7ba] text-[#5ef2f5]'
            : compact
              ? 'bg-black/50 hover:bg-black/75 border-white/20 text-white/95 hover:border-[#00b7ba]'
              : 'bg-[var(--bg-surface-2)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Video color adjustments"
          className={`absolute z-50 w-64 rounded-xl bg-[#0d1318]/92 backdrop-blur-md border border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.65)] p-3.5 space-y-2.5 ${
            align === 'left' ? 'left-0' : 'right-0'
          } ${openUpward ? 'bottom-full mb-2.5' : 'top-full mt-2'}`}
        >
          <FilterSliderRow
            label="Brightness"
            value={filters.brightness}
            min={-80}
            max={100}
            onChange={(brightness) => update({ brightness })}
          />
          <FilterSliderRow
            label="Contrast"
            value={filters.contrast}
            min={-80}
            max={100}
            onChange={(contrast) => update({ contrast })}
          />
          <FilterSliderRow
            label="Hue"
            value={filters.hue}
            min={-180}
            max={180}
            onChange={(hue) => update({ hue })}
          />
          <FilterSliderRow
            label="Saturation"
            value={filters.saturation}
            min={-100}
            max={100}
            onChange={(saturation) => update({ saturation })}
          />

          <div className="pt-1 flex justify-end border-t border-white/10">
            <button
              type="button"
              onClick={handleReset}
              disabled={!active}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                active
                  ? 'text-white hover:bg-white/10 cursor-pointer'
                  : 'text-white/40 cursor-default'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface VideoScaleButtonProps {
  mode: VideoScaleMode;
  onCycle: () => void;
  compact?: boolean;
}

export const VideoScaleButton: React.FC<VideoScaleButtonProps> = ({
  mode,
  onCycle,
  compact = false,
}) => {
  const active = mode !== 'fit';
  const label = videoScaleLabel(mode);
  return (
    <button
      type="button"
      onClick={onCycle}
      aria-label={`Video scaling: ${label}`}
      title={`Screen mode: ${label}`}
      className={`inline-flex items-center justify-center gap-1 rounded-lg border font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        compact
          ? 'min-h-[30px] px-2 text-[11px] backdrop-blur-md'
          : 'min-h-[36px] px-2.5 rounded-xl text-xs'
      } ${
        active
          ? 'bg-[#00b7ba]/25 border-[#00b7ba] text-[#5ef2f5]'
          : compact
            ? 'bg-black/50 hover:bg-black/75 border-white/20 text-white/95 hover:border-[#00b7ba]'
            : 'bg-[var(--bg-surface-2)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
      }`}
    >
      <Scaling className="w-3.5 h-3.5 shrink-0" />
      <span className={compact ? 'inline' : 'hidden sm:inline'}>{label}</span>
    </button>
  );
};
