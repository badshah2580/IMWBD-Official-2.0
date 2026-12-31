import React from 'react';
import {
  Bookmark,
  Film,
  Home,
  Radio,
  Search,
  Settings,
  Sparkles,
  Tv,
} from 'lucide-react';

export type TvNavId =
  | 'home'
  | 'livetv'
  | 'movies'
  | 'tvshows'
  | 'anime'
  | 'search'
  | 'library'
  | 'settings';

interface TvSidebarProps {
  activeTab: string;
  hasCardOpen: boolean;
  hasAnime: boolean;
  animeTitle?: string;
  onSelect: (tab: TvNavId) => void;
}

export const TvSidebar: React.FC<TvSidebarProps> = ({
  activeTab,
  hasCardOpen,
  hasAnime,
  animeTitle,
  onSelect,
}) => {
  const [expanded, setExpanded] = React.useState(false);
  const asideRef = React.useRef<HTMLElement>(null);

  const mainItems: Array<{
    id: TvNavId;
    label: string;
    icon: React.FC<{ className?: string }>;
    liveDot?: boolean;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'livetv', label: 'Live TV', icon: Radio, liveDot: true },
    { id: 'movies', label: 'Movies', icon: Film },
    { id: 'tvshows', label: 'Series', icon: Tv },
    ...(hasAnime
      ? [{ id: 'anime' as TvNavId, label: animeTitle || 'Anime', icon: Sparkles }]
      : []),
    { id: 'search', label: 'Search', icon: Search },
    { id: 'library', label: 'My List', icon: Bookmark },
  ];

  const handleFocus = () => {
    setExpanded(true);
  };

  const handleBlur = (e: React.FocusEvent<HTMLElement>) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) {
      setExpanded(false);
    }
  };

  const handleMouseLeave = () => {
    const active = document.activeElement;
    if (asideRef.current && active && asideRef.current.contains(active)) {
      return;
    }
    setExpanded(false);
  };

  const renderItem = (item: {
    id: TvNavId;
    label: string;
    icon: React.FC<{ className?: string }>;
    liveDot?: boolean;
  }) => {
    const Icon = item.icon;
    const isActive = !hasCardOpen && activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        aria-label={item.label}
        title={!expanded ? item.label : undefined}
        onClick={() => onSelect(item.id)}
        className={`relative w-full min-h-[48px] rounded-xl flex items-center transition-colors cursor-pointer overflow-hidden ${
          expanded ? 'px-3.5 gap-3.5 justify-start' : 'px-0 justify-center'
        } ${
          isActive
            ? 'bg-[#00b7ba]/20 text-[#5ef2f5] font-bold border border-[#00b7ba]/45'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5 border border-transparent font-medium'
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-[#00e5e9]"
          />
        )}
        <span className="relative shrink-0 flex items-center justify-center w-6 h-6">
          <Icon className={`w-5 h-5 ${isActive ? 'text-[#00e5e9]' : ''}`} />
          {item.liveDot && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          )}
        </span>
        {expanded && (
          <span className="text-sm lg:text-[15px] whitespace-nowrap truncate transition-opacity duration-150">
            {item.label}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      {/* Subtle scrim while sidebar slides out over content */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 z-30 bg-black/45 pointer-events-none transition-opacity duration-200 ${
          expanded ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <aside
        ref={asideRef}
        aria-label="TV Navigation"
        data-expanded={expanded ? 'true' : 'false'}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onMouseEnter={() => setExpanded(true)}
        onMouseLeave={handleMouseLeave}
        className={`fixed top-0 left-0 bottom-0 z-40 bg-[var(--bg-surface-1)] border-r border-[var(--border-subtle)] flex flex-col py-5 gap-5 select-none transition-[width,padding,box-shadow] duration-200 ease-out overflow-hidden ${
          expanded
            ? 'w-[236px] px-2.5 shadow-[12px_0_40px_rgba(0,0,0,0.65)]'
            : 'w-[76px] px-1.5 shadow-none'
        }`}
      >
        {/* Brand */}
        <button
          type="button"
          onClick={() => onSelect('home')}
          aria-label="IMWBD Official"
          className={`mx-1.5 flex items-center rounded-xl text-left cursor-pointer min-h-[44px] overflow-hidden ${
            expanded ? 'gap-2.5 px-2.5 py-1.5 justify-start' : 'justify-center px-0'
          }`}
        >
          {expanded ? (
            <img
              src="/logo.svg"
              alt="IMWBD Official"
              className="h-7 lg:h-8 w-auto object-contain select-none"
              draggable={false}
            />
          ) : (
            <img
              src="/icon.svg"
              alt="IMWBD Official"
              className="w-8 h-8 object-contain rounded-lg select-none"
              draggable={false}
            />
          )}
        </button>

        {/* Primary remote-friendly menu */}
        <nav className="flex-1 flex flex-col gap-1.5 px-1.5 py-1.5 overflow-y-auto overflow-x-hidden no-scrollbar">
          {mainItems.map(renderItem)}
        </nav>

        {/* Pinned bottom Settings */}
        <div className="pt-3 px-1.5 pb-1 border-t border-[var(--border-subtle)]">
          {renderItem({ id: 'settings', label: 'Settings', icon: Settings })}
        </div>
      </aside>
    </>
  );
};
