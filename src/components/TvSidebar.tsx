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
        onClick={() => onSelect(item.id)}
        className={`relative w-full min-h-[48px] px-4 rounded-xl flex items-center gap-3.5 text-left transition-all cursor-pointer ${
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
        <span className="relative shrink-0">
          <Icon className={`w-5 h-5 ${isActive ? 'text-[#00e5e9]' : ''}`} />
          {item.liveDot && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          )}
        </span>
        <span className="text-sm lg:text-[15px] whitespace-nowrap truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <aside
      aria-label="TV Navigation"
      className="fixed top-0 left-0 bottom-0 z-40 w-[196px] lg:w-[228px] bg-[var(--bg-surface-1)] border-r border-[var(--border-subtle)] flex flex-col px-3 py-5 gap-6 select-none"
    >
      {/* Brand */}
      <button
        type="button"
        onClick={() => onSelect('home')}
        aria-label="IMWBD Official"
        className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left cursor-pointer"
      >
        <img
          src="/logo.svg"
          alt="IMWBD Official"
          className="h-7 lg:h-8 w-auto object-contain select-none"
          draggable={false}
        />
      </button>

      {/* Primary remote-friendly menu */}
      <nav className="flex-1 flex flex-col gap-1.5 overflow-y-auto no-scrollbar">
        {mainItems.map(renderItem)}
      </nav>

      {/* Pinned bottom Settings */}
      <div className="pt-3 border-t border-[var(--border-subtle)]">
        {renderItem({ id: 'settings', label: 'Settings', icon: Settings })}
      </div>
    </aside>
  );
};
