import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CardItem } from '../types/imwbd.ts';
import { PosterCard } from './PosterCard.tsx';

interface HorizontalRowProps {
  title: string;
  items: CardItem[];
  onSelect: (item: CardItem) => void;
  onViewAll?: () => void;
}

export const HorizontalRow: React.FC<HorizontalRowProps> = ({
  title,
  items,
  onSelect,
  onViewAll,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);

  if (items.length === 0) return null;

  const scrollBy = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(300, el.clientWidth * 0.75);
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section className="space-y-3 imwbd-up-in">
      <div className="flex items-center justify-between gap-4">
        <h2 className="imwbd-section-head text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
          {title}
        </h2>
        <div className="flex items-center gap-2 shrink-0">
          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className="group text-xs sm:text-sm font-medium text-[#00b7ba] hover:text-[#33d4d7] px-2 py-1 min-h-[40px] flex items-center gap-0.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <span>View all</span>
              <ChevronRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
          )}
          <div className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              aria-label={`Scroll ${title} left`}
              onClick={() => scrollBy(-1)}
              className="w-9 h-9 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] active:scale-[0.95] flex items-center justify-center transition-all cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label={`Scroll ${title} right`}
              onClick={() => scrollBy(1)}
              className="w-9 h-9 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] active:scale-[0.95] flex items-center justify-center transition-all cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pt-3 -mt-3 pb-5 px-2 -mx-2"
      >
        {items.map((item, idx) => (
          <div
            key={`${item.id}-${item.title}-${idx}`}
            className="w-[140px] sm:w-[165px] lg:w-[180px] xl:w-[196px] 2xl:w-[216px] shrink-0 snap-start"
          >
            <PosterCard item={item} onSelect={onSelect} compact />
          </div>
        ))}
      </div>
    </section>
  );
};
