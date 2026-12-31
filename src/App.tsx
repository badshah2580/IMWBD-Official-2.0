import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Bookmark,
  Download,
  Film,
  Home,
  LayoutGrid,
  Mail,
  MessageSquarePlus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { AppAdGateModal } from './components/AppAdGateModal.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { BrowseView } from './components/BrowseView.tsx';
import { ControlCenterView } from './components/ControlCenterView.tsx';
import { DetailsView } from './components/DetailsView.tsx';
import { DownloadsView } from './components/DownloadsView.tsx';
import { HeroSlider } from './components/HeroSlider.tsx';
import { HorizontalRow } from './components/HorizontalRow.tsx';
import { InAppDownloadModal } from './components/InAppDownloadModal.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { CardLoadingContext, getCardKey, PosterCardSkeleton } from './components/PosterCard.tsx';
import { RequestView } from './components/RequestView.tsx';
import { SearchView } from './components/SearchView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TvSidebar } from './components/TvSidebar.tsx';
import { getConfig, getHome, getItemDetail, getTaxonomies } from './lib/api.ts';
import { initTvNavigation, isTvModeEnabled, subscribeTvMode } from './lib/tvNav.ts';
import { logoutAccount, type AuthSession } from './lib/auth.ts';
import {
  closeInAppViewer,
  getDownloadsSnapshot,
  initDownloadsBridge,
  recordWebDownloadEntry,
  subscribeDownloads,
  type DesktopDownloadsBridge,
} from './lib/downloads.ts';
import { applyTheme, getHistory, getSettings } from './lib/storage.ts';
import { fetchAppAds, getCachedAppAds, hasActiveAppAds, subscribeAppAds } from './lib/appAds.ts';
import type { AppAdsConfig } from './types/appAds.ts';
import type { CcSection } from './types/controlCenter.ts';
import type {
  AppSettings,
  CardItem,
  ConfigResponse,
  HistoryEntry,
  HomeResponse,
  ItemDetail,
  TaxonomiesResponse,
} from './types/imwbd.ts';

const LiveTvView = React.lazy(() =>
  import('./components/LiveTvView.tsx').then((m) => ({ default: m.LiveTvView })),
);

declare global {
  interface Window {
    __imwbdHandleBack?: () => boolean;
    imwbdDesktop?: DesktopDownloadsBridge;
  }
}

const isElectronDesktop =
  typeof window !== 'undefined' &&
  Boolean(window.imwbdDesktop?.isElectron || /\bElectron\//i.test(navigator.userAgent));

type NavTab =
  | 'home'
  | 'all'
  | 'movies'
  | 'tvshows'
  | 'livetv'
  | 'anime'
  | 'search'
  | 'request'
  | 'library'
  | 'downloads'
  | 'settings'
  | 'control-center';

interface NavHistoryState {
  imwbd: true;
  activeTab: NavTab;
  cardStack: CardItem[];
  genreFilter: string;
  collectionFilter: string;
  letterFilter: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [cardStack, setCardStack] = useState<CardItem[]>([]);
  const selectedCard = cardStack.length > 0 ? cardStack[cardStack.length - 1] : null;
  const [genreFilter, setGenreFilter] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [letterFilter, setLetterFilter] = useState('');

  // Auth session stored strictly in React memory (never localStorage/sessionStorage)
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [ccInitialSection, setCcInitialSection] = useState<CcSection>('dash');

  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [homeData, setHomeData] = useState<HomeResponse | null>(null);
  const [taxonomies, setTaxonomies] = useState<TaxonomiesResponse | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  const [history, setHistory] = useState<HistoryEntry[]>(() => getHistory());
  const [settings, setSettings] = useState<AppSettings>(() => getSettings());
  const [tvMode, setTvMode] = useState<boolean>(() => isTvModeEnabled());
  const [downloadsSnap, setDownloadsSnap] = useState(() => getDownloadsSnapshot());
  const [scrolled, setScrolled] = useState(false);
  const [loadingCardKey, setLoadingCardKey] = useState<string | null>(null);
  const [appAds, setAppAds] = useState<AppAdsConfig>(() => getCachedAppAds());
  const [contentAdGate, setContentAdGate] = useState<{
    card: CardItem;
    reqId: number;
    ready: boolean;
  } | null>(null);
  const preloadedDetailsRef = useRef<Map<string, ItemDetail>>(new Map());
  const pendingSelectReqRef = useRef(0);

  useEffect(() => {
    let lastFetchAt = Date.now();
    const refresh = () => {
      const now = Date.now();
      if (now - lastFetchAt < 15_000) return;
      lastFetchAt = now;
      fetchAppAds().then(setAppAds).catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    fetchAppAds().then(setAppAds).catch(() => {});
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    const unsub = subscribeAppAds(setAppAds);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
      unsub();
    };
  }, []);

  useEffect(() => {
    applyTheme(settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    const cleanup = initTvNavigation();
    const unsub = subscribeTvMode(setTvMode);
    setTvMode(isTvModeEnabled());
    return () => {
      cleanup();
      unsub();
    };
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 10);
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const p = Math.min(1, Math.max(0, y / max));
      document.documentElement.style.setProperty('--scroll-p', p.toFixed(3));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest?.('button, a.imwbd-shine') as HTMLElement | null;
      if (!btn || btn.classList.contains('imwbd-card')) return;
      if (btn.closest('header') && btn.querySelector('span.rounded-full')) return;
      const rect = btn.getBoundingClientRect();
      if (rect.width < 28 || rect.height < 24) return;
      const computed = window.getComputedStyle(btn);
      if (computed.position === 'static') {
        btn.style.position = 'relative';
      }
      if (computed.overflow !== 'hidden') {
        btn.style.overflow = 'hidden';
      }
      const size = Math.max(rect.width, rect.height);
      const rip = document.createElement('span');
      rip.className = 'imwbd-rip';
      rip.style.width = `${size}px`;
      rip.style.height = `${size}px`;
      rip.style.left = `${e.clientX - rect.left - size / 2}px`;
      rip.style.top = `${e.clientY - rect.top - size / 2}px`;
      btn.appendChild(rip);
      window.setTimeout(() => rip.remove(), 620);
    };
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    const unsubStore = subscribeDownloads(() => {
      setDownloadsSnap(getDownloadsSnapshot());
    });
    const unsubBridge = initDownloadsBridge(() => {
      setCardStack([]);
      setActiveTab('downloads');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    return () => {
      unsubStore();
      unsubBridge();
    };
  }, []);

  const overlayBackHandlerRef = useRef<(() => boolean) | null>(null);
  const navStateRef = useRef({
    activeTab,
    cardStack,
    genreFilter,
    collectionFilter,
    letterFilter,
    showAuthModal,
    contentAdGate,
  });
  navStateRef.current = {
    activeTab,
    cardStack,
    genreFilter,
    collectionFilter,
    letterFilter,
    showAuthModal,
    contentAdGate,
  };

  const pushNavHistory = useCallback((next: Omit<NavHistoryState, 'imwbd'>) => {
    try {
      window.history.pushState({ imwbd: true, ...next } satisfies NavHistoryState, '');
    } catch {
      // ignore if history API restricted
    }
  }, []);

  useEffect(() => {
    try {
      if (!window.history.state?.imwbd) {
        window.history.replaceState(
          {
            imwbd: true,
            activeTab: 'home',
            cardStack: [],
            genreFilter: '',
            collectionFilter: '',
            letterFilter: '',
          } satisfies NavHistoryState,
          '',
        );
      }
    } catch {
      // ignore
    }

    const onPopState = (event: PopStateEvent) => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      if (navStateRef.current.showAuthModal) {
        setShowAuthModal(false);
      }
      if (getDownloadsSnapshot().viewer) {
        closeInAppViewer();
      }
      if (overlayBackHandlerRef.current && overlayBackHandlerRef.current()) {
        return;
      }
      const st = event.state as NavHistoryState | null;
      if (st?.imwbd) {
        setActiveTab(st.activeTab || 'home');
        setCardStack(Array.isArray(st.cardStack) ? st.cardStack : []);
        setGenreFilter(st.genreFilter || '');
        setCollectionFilter(st.collectionFilter || '');
        setLetterFilter(st.letterFilter || '');
        setHistory(getHistory());
      } else {
        setCardStack([]);
        setActiveTab('home');
        setGenreFilter('');
        setCollectionFilter('');
        setLetterFilter('');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    window.__imwbdHandleBack = () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
        return true;
      }
      if (navStateRef.current.contentAdGate) {
        pendingSelectReqRef.current += 1;
        setContentAdGate(null);
        setLoadingCardKey(null);
        return true;
      }
      if (navStateRef.current.showAuthModal) {
        setShowAuthModal(false);
        return true;
      }
      if (getDownloadsSnapshot().viewer) {
        closeInAppViewer();
        return true;
      }
      if (overlayBackHandlerRef.current && overlayBackHandlerRef.current()) {
        return true;
      }
      if (navStateRef.current.cardStack.length > 0) {
        setCardStack((prev) => prev.slice(0, -1));
        setHistory(getHistory());
        return true;
      }
      if (navStateRef.current.activeTab !== 'home') {
        setActiveTab('home');
        setGenreFilter('');
        setCollectionFilter('');
        setLetterFilter('');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return true;
      }
      return false;
    };

    return () => {
      delete window.__imwbdHandleBack;
    };
  }, []);

  const loadInitial = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setHomeLoading(true);
    setHomeError('');

    try {
      const [cfg, home, tax] = await Promise.all([
        getConfig().catch(() => null),
        getHome(forceRefresh),
        getTaxonomies().catch(() => null),
      ]);
      if (cfg) setConfig(cfg);
      if (tax) setTaxonomies(tax);
      setHomeData(home);
    } catch (err) {
      setHomeError(err instanceof Error ? err.message : 'Unable to connect to IMWBD.');
    } finally {
      setHomeLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadInitial(false);
  }, [loadInitial]);

  const refreshHistoryState = () => {
    setHistory(getHistory());
  };

  const pushSelectedCard = useCallback(
    (item: CardItem) => {
      const cur = navStateRef.current;
      const nextStack = [...cur.cardStack, item];
      setCardStack(nextStack);
      pushNavHistory({
        activeTab: cur.activeTab,
        cardStack: nextStack,
        genreFilter: cur.genreFilter,
        collectionFilter: cur.collectionFilter,
        letterFilter: cur.letterFilter,
      });
    },
    [pushNavHistory],
  );

  const handleSelectCard = async (item: CardItem) => {
    const key = getCardKey(item);
    // Ignore duplicate tap on the card already loading
    if (loadingCardKey === key) return;

    const reqId = ++pendingSelectReqRef.current;
    setLoadingCardKey(key);

    if (hasActiveAppAds(appAds)) {
      setContentAdGate({ card: item, reqId, ready: false });
      try {
        const loadedDetail = await getItemDetail(item.id, item.type, item.web_url);
        preloadedDetailsRef.current.set(key, loadedDetail);
      } catch {
        // Fall through cleanly so DetailsView shows its normal error/retry UI
      }
      if (reqId !== pendingSelectReqRef.current) return;
      setLoadingCardKey(null);
      setContentAdGate((prev) => (prev && prev.reqId === reqId ? { ...prev, ready: true } : prev));
      return;
    }

    // Keep the card animation visible briefly even when data is cached/ultra-fast
    const minAnimationMs = 420;
    const startTime = Date.now();

    try {
      const loadedDetail = await getItemDetail(item.id, item.type, item.web_url);
      preloadedDetailsRef.current.set(key, loadedDetail);
    } catch {
      // Fall through cleanly so DetailsView can display its normal error/retry UI
    }

    const elapsed = Date.now() - startTime;
    if (elapsed < minAnimationMs) {
      await new Promise((resolve) => window.setTimeout(resolve, minAnimationMs - elapsed));
    }

    // If user tapped another card in the meantime, discard this stale navigation
    if (reqId !== pendingSelectReqRef.current) return;

    setLoadingCardKey(null);
    pushSelectedCard(item);
  };

  const cancelPendingCardLoad = () => {
    pendingSelectReqRef.current += 1;
    setLoadingCardKey(null);
    setContentAdGate(null);
  };

  const handleCompleteContentAd = useCallback(() => {
    const pending = navStateRef.current.contentAdGate;
    setContentAdGate(null);
    setLoadingCardKey(null);
    if (pending && pending.reqId === pendingSelectReqRef.current) {
      pushSelectedCard(pending.card);
    }
  }, [pushSelectedCard]);

  const handleCancelContentAd = useCallback(() => {
    pendingSelectReqRef.current += 1;
    setContentAdGate(null);
    setLoadingCardKey(null);
  }, []);

  const handleBackFromCard = () => {
    cancelPendingCardLoad();
    if (!Capacitor.isNativePlatform() && window.history.state?.imwbd && (window.history.state?.cardStack?.length || 0) > 0) {
      window.history.back();
      return;
    }
    setCardStack((prev) => prev.slice(0, -1));
    refreshHistoryState();
  };

  const handleTabChange = (tab: NavTab) => {
    cancelPendingCardLoad();
    let nextGenre = genreFilter;
    let nextCol = collectionFilter;
    let nextLetter = letterFilter;
    if (tab !== 'all' && tab !== 'movies') {
      nextGenre = '';
      nextCol = '';
      nextLetter = '';
    } else if (tab === 'movies') {
      nextCol = '';
      nextLetter = '';
    }
    if (tab !== activeTab || cardStack.length > 0 || nextGenre !== genreFilter || nextCol !== collectionFilter) {
      pushNavHistory({
        activeTab: tab,
        cardStack: [],
        genreFilter: nextGenre,
        collectionFilter: nextCol,
        letterFilter: nextLetter,
      });
    }
    setCardStack([]);
    setGenreFilter(nextGenre);
    setCollectionFilter(nextCol);
    setLetterFilter(nextLetter);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBrowseGenre = (slug: string) => {
    cancelPendingCardLoad();
    pushNavHistory({
      activeTab: 'all',
      cardStack: [],
      genreFilter: slug,
      collectionFilter: '',
      letterFilter: '',
    });
    setCardStack([]);
    setCollectionFilter('');
    setLetterFilter('');
    setGenreFilter(slug);
    setActiveTab('all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBrowseCollection = (slug: string) => {
    pushNavHistory({
      activeTab: 'all',
      cardStack: [],
      genreFilter: '',
      collectionFilter: slug,
      letterFilter: '',
    });
    setCardStack([]);
    setGenreFilter('');
    setLetterFilter('');
    setCollectionFilter(slug);
    setActiveTab('all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    await logoutAccount(authSession?.token || null);
    setAuthSession(null);
  };

  const hasAnime = !homeData || homeData.anime.length > 0;

  const historyAsCards: CardItem[] = history.slice(0, 12).map((h) => ({
    id: h.id,
    type: h.type,
    anime: false,
    title: h.title,
    poster: h.poster,
    year: h.year,
    rating: h.rating,
    quality: h.quality,
    language: '',
    soon: false,
    date: '',
    web_url: h.web_url,
  }));

  const mobileTabs: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'movies', label: 'Movies', icon: <Film className="w-5 h-5" /> },
    { id: 'tvshows', label: 'Series', icon: <Tv className="w-5 h-5" /> },
    ...(hasAnime
      ? [{ id: 'anime' as NavTab, label: 'Anime', icon: <Sparkles className="w-5 h-5" /> }]
      : []),
    { id: 'search', label: 'Search', icon: <Search className="w-5 h-5" /> },
  ];

  const featuredCollections = (taxonomies?.categories || []).slice(0, 14);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col transition-colors duration-200">
      <div className="imwbd-scroll-bar" aria-hidden="true" />
      {/* Dedicated Simple Left-Sidebar Rail for Android TV / TV Mode */}
      {tvMode && (
        <TvSidebar
          activeTab={activeTab}
          hasCardOpen={Boolean(selectedCard)}
          hasAnime={hasAnime}
          animeTitle={config?.anime.title}
          onSelect={(tab) => handleTabChange(tab)}
        />
      )}

      {/* Desktop Top Navigation (Centered Logo) — hidden in TV Mode */}
      {!tvMode && (
      <header
        className={`imwbd-header ${scrolled ? 'is-scrolled' : ''} hidden md:block sticky top-0 z-40 bg-[var(--bg-header)] backdrop-blur-md border-b border-[var(--border-subtle)]`}
      >
        <div
          className={`${
            isElectronDesktop ? 'w-full px-5 lg:px-8' : 'imwbd-tv-container max-w-7xl mx-auto px-4 lg:px-6'
          } h-16 flex items-center justify-between lg:grid lg:grid-cols-[1fr_auto_1fr] gap-3 lg:gap-4`}
        >
          {/* Left: Primary navigation links */}
          <nav className="flex items-center gap-2.5 lg:gap-4 xl:gap-5 text-xs lg:text-sm font-medium min-w-0 justify-self-start overflow-x-auto no-scrollbar">
            {(
              [
                ['home', 'Home'],
                ['movies', 'Movies'],
                ['tvshows', 'Series'],
                ['livetv', 'Live TV'],
                ...(hasAnime ? [['anime', config?.anime.title || 'Anime']] : []),
                ['all', 'A–Z'],
                ['request', 'Request'],
              ] as Array<[NavTab, string]>
            ).map(([tabId, label]) => {
              const isActive = !selectedCard && activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => handleTabChange(tabId)}
                  className={`imwbd-nav-link ${isActive ? 'is-active' : ''} py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#00b7ba]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tabId === 'all' ? (
                    <>
                      <span className="xl:hidden">{label}</span>
                      <span className="hidden xl:inline">A–Z</span>
                    </>
                  ) : tabId === 'livetv' ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      {label}
                    </span>
                  ) : (
                    label
                  )}
                </button>
              );
            })}
          </nav>

          {/* Center: Brand Logo */}
          <button
            type="button"
            onClick={() => handleTabChange('home')}
            className="flex items-center justify-center shrink-0 cursor-pointer focus:outline-none justify-self-center"
            aria-label="IMWBD Official"
          >
            <img
              src="/logo.svg"
              alt="IMWBD Official"
              className="h-8 lg:h-9 w-auto object-contain select-none"
              draggable={false}
            />
          </button>

          {/* Right: My List, Settings, Search + Account */}
          <div className="flex items-center gap-2 shrink-0 justify-self-end">
            <button
              type="button"
              onClick={() => handleTabChange('library')}
              aria-label="My List"
              title="My List"
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-2.5 xl:px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !selectedCard && activeTab === 'library'
                  ? 'bg-[#00b7ba]/15 border-[#00b7ba]/50 text-[#00b7ba]'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
              }`}
            >
              <Bookmark className="w-4 h-4 text-[#00b7ba]" />
              <span className="hidden xl:inline">My List</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('downloads')}
              aria-label="Downloads"
              title="Downloads"
              className={`relative inline-flex items-center gap-1.5 min-h-[40px] px-2.5 xl:px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !selectedCard && activeTab === 'downloads'
                  ? 'bg-[#00b7ba]/15 border-[#00b7ba]/50 text-[#00b7ba]'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
              }`}
            >
              <Download className="w-4 h-4 text-[#00b7ba]" />
              <span className="hidden xl:inline">Downloads</span>
              {downloadsSnap.activeCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#00b7ba] text-[#04171a] text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {downloadsSnap.activeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('settings')}
              aria-label="Settings"
              title="Settings"
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-2.5 xl:px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !selectedCard && activeTab === 'settings'
                  ? 'bg-[#00b7ba]/15 border-[#00b7ba]/50 text-[#00b7ba]'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
              }`}
            >
              <Settings className="w-4 h-4 text-[#00b7ba]" />
              <span className="hidden xl:inline">Settings</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('search')}
              aria-label="Search"
              title="Search"
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-2.5 lg:px-3.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !selectedCard && activeTab === 'search'
                  ? 'bg-[#00b7ba]/15 border-[#00b7ba]/50 text-[#00b7ba]'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]/60'
              }`}
            >
              <Search className="w-4 h-4 text-[#00b7ba]" />
              <span className="hidden lg:inline">Search</span>
            </button>

            {authSession && (
              <button
                type="button"
                onClick={() => handleTabChange('settings')}
                className="inline-flex items-center gap-2 min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[#00b7ba]/40 text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="w-5 h-5 rounded-full bg-[#00b7ba] text-[#04171a] flex items-center justify-center text-[10px] font-bold">
                  {authSession.user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden lg:inline max-w-[88px] truncate">
                  {authSession.user.name}
                </span>
                <span className="text-[#00b7ba]">
                  {authSession.user.role === 'admin' ? 'Admin' : 'User'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Mobile Compact Header (Centered Logo) — hidden in TV Mode */}
      {!tvMode && (
      <header
        className={`imwbd-header ${scrolled ? 'is-scrolled' : ''} md:hidden sticky top-0 z-40 h-14 bg-[var(--bg-mobile-header)] backdrop-blur-md border-b border-[var(--border-subtle)] px-2 grid grid-cols-[1fr_auto_1fr] items-center`}
      >
        {/* Left Controls */}
        <div className="flex items-center gap-0.5 justify-self-start">
          <button
            type="button"
            aria-label="A–Z & Genres"
            onClick={() => handleTabChange('all')}
            className={`min-h-[44px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'all' && !selectedCard ? 'text-[#00b7ba]' : 'text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="My List"
            onClick={() => handleTabChange('library')}
            className={`min-h-[44px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'library' && !selectedCard ? 'text-[#00b7ba]' : 'text-[var(--text-primary)]'
            }`}
          >
            <Bookmark className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="Downloads"
            onClick={() => handleTabChange('downloads')}
            className={`relative min-h-[44px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'downloads' && !selectedCard ? 'text-[#00b7ba]' : 'text-[var(--text-primary)]'
            }`}
          >
            <Download className="w-5 h-5" />
            {downloadsSnap.activeCount > 0 && (
              <span className="absolute top-1.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#00b7ba] text-[#04171a] text-[9px] font-bold flex items-center justify-center tabular-nums">
                {downloadsSnap.activeCount}
              </span>
            )}
          </button>
        </div>

        {/* Center Logo */}
        <button
          type="button"
          onClick={() => handleTabChange('home')}
          className="flex items-center justify-center px-1 shrink-0 cursor-pointer focus:outline-none justify-self-center"
          aria-label="IMWBD Official"
        >
          <img
            src="/logo.svg"
            alt="IMWBD Official"
            className="h-7 sm:h-8 w-auto object-contain select-none"
            draggable={false}
          />
        </button>

        {/* Right Controls */}
        <div className="flex items-center gap-1 justify-self-end">
          {authSession && (
            <button
              type="button"
              aria-label="Account"
              onClick={() => handleTabChange('settings')}
              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[#00b7ba]/40 text-[11px] font-semibold text-[#00b7ba] flex items-center gap-1 cursor-pointer"
            >
              <span>{authSession.user.role === 'admin' ? 'Admin' : 'User'}</span>
            </button>
          )}
          <button
            type="button"
            aria-label="Live TV"
            title="Live TV"
            onClick={() => handleTabChange('livetv')}
            className={`relative min-h-[44px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'livetv' && !selectedCard ? 'text-[#00b7ba]' : 'text-[var(--text-primary)]'
            }`}
          >
            <Radio className="w-5 h-5" />
            <span className="absolute top-2.5 right-1.5 w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
          </button>
          <button
            type="button"
            aria-label="Request"
            title="Request"
            onClick={() => handleTabChange('request')}
            className={`min-h-[44px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'request' && !selectedCard ? 'text-[#00b7ba]' : 'text-[var(--text-primary)]'
            }`}
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="Settings"
            onClick={() => handleTabChange('settings')}
            className={`min-h-[44px] min-w-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'settings' && !selectedCard ? 'text-[#00b7ba]' : 'text-[var(--text-primary)]'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>
      )}

      {/* Main Content */}
      <main
        className={`flex-1 w-full ${
          tvMode
            ? 'pl-[88px] lg:pl-[96px] pr-6 lg:pr-10 py-6 pb-10'
            : isElectronDesktop
              ? 'px-4 sm:px-6 lg:px-8 pb-8 py-5 sm:py-7'
              : 'imwbd-tv-container max-w-7xl mx-auto px-4 sm:px-6 pb-24 md:pb-10 py-5 sm:py-7'
        }`}
      >
        {config?.notice?.text && !noticeDismissed && (
          <div className="mb-5 p-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[#00b7ba]/30 flex items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-[var(--text-primary)]">{config.notice.text}</p>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setNoticeDismissed(true)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <CardLoadingContext.Provider value={loadingCardKey}>
        {selectedCard ? (
          <DetailsView
            card={selectedCard}
            preloadedDetail={preloadedDetailsRef.current.get(getCardKey(selectedCard)) || null}
            preferredServer={settings.preferredServer}
            authUser={authSession?.user || null}
            authToken={authSession?.token || null}
            appAds={appAds}
            playerPicture={config?.player_picture}
            onBack={handleBackFromCard}
            onSelectCard={handleSelectCard}
            onBrowseGenre={handleBrowseGenre}
            onBrowseCollection={handleBrowseCollection}
            onWatchlistChange={refreshHistoryState}
            onRegisterOverlayBack={(handler) => {
              overlayBackHandlerRef.current = handler;
            }}
          />
        ) : activeTab === 'home' ? (
          <div className="space-y-8 imwbd-view-in">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                Dual Audio, Hindi Dubbed Movies, Series &amp; Anime
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadInitial(true)}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[#00b7ba]/50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#00b7ba]' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            {homeLoading ? (
              <div className="space-y-8">
                <div className="w-full aspect-[16/10] sm:aspect-[16/8] lg:aspect-[21/8] rounded-2xl bg-[var(--bg-surface-1)] animate-pulse" />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <PosterCardSkeleton key={i} />
                  ))}
                </div>
              </div>
            ) : homeError ? (
              <div className="p-10 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-4">
                <p className="text-base font-semibold text-[var(--text-primary)]">
                  Could not load the catalog
                </p>
                <p className="text-sm text-[var(--text-muted)]">{homeError}</p>
                <button
                  type="button"
                  onClick={() => loadInitial(true)}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : homeData ? (
              <>
                <HeroSlider items={homeData.slider} onSelect={handleSelectCard} />

                {/* Quick Live TV / IPTV Access Strip */}
                <button
                  type="button"
                  onClick={() => handleTabChange('livetv')}
                  className="w-full p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-[#0e2a33] via-[#102029] to-[#151a1e] border border-[#00b7ba]/35 hover:border-[#00b7ba] flex items-center justify-between gap-3 text-left transition-all cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#00b7ba]/20 border border-[#00b7ba]/40 flex items-center justify-center text-[#00b7ba] shrink-0">
                      <Radio className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-white">
                          Live TV &amp; IPTV
                        </span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/35 text-[9px] font-bold uppercase text-red-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                          Live
                        </span>
                      </div>
                      <p className="text-xs text-white/65 truncate">
                        Sports, Bangla, Indian, Kids &amp; International channels — watch free on Phone, PC &amp; TV
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 min-h-[36px] px-3.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-bold inline-flex items-center group-hover:brightness-110">
                    Watch Now
                  </span>
                </button>

                {/* Quick Categories & Special Collections Strip (hidden in TV Mode to keep remote UI simple) */}
                {!tvMode && featuredCollections.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[var(--text-muted)]">
                        Browse Categories &amp; Collections
                      </h2>
                      <button
                        type="button"
                        onClick={() => handleTabChange('all')}
                        className="text-xs font-semibold text-[#00b7ba] hover:underline cursor-pointer"
                      >
                        A–Z Index
                      </button>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                      {featuredCollections.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleBrowseCollection(cat.slug)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[#00b7ba] hover:text-[#00b7ba] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                        >
                          {cat.name}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {historyAsCards.length > 0 && (
                  <HorizontalRow
                    title="Continue Watching"
                    items={historyAsCards}
                    onSelect={handleSelectCard}
                    onViewAll={() => handleTabChange('library')}
                  />
                )}

                <HorizontalRow
                  title="Featured"
                  items={homeData.featured}
                  onSelect={handleSelectCard}
                />

                <HorizontalRow
                  title="Latest Movies"
                  items={homeData.movies}
                  onSelect={handleSelectCard}
                  onViewAll={() => handleTabChange('movies')}
                />

                <HorizontalRow
                  title="TV & Web Series"
                  items={homeData.series}
                  onSelect={handleSelectCard}
                  onViewAll={() => handleTabChange('tvshows')}
                />

                {homeData.anime.length > 0 && (
                  <HorizontalRow
                    title="Latest Anime"
                    items={homeData.anime}
                    onSelect={handleSelectCard}
                    onViewAll={() => handleTabChange('anime')}
                  />
                )}

                {/* Latest Updates compact grid (Sidebar parity; hidden in TV Mode for cleaner rows) */}
                {!tvMode && homeData.updates && homeData.updates.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
                        Latest Updates
                      </h2>
                      <button
                        type="button"
                        onClick={() => handleTabChange('all')}
                        className="text-xs font-semibold text-[#00b7ba] hover:underline cursor-pointer"
                      >
                        Browse All
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {homeData.updates.map((upd, idx) => (
                        <button
                          key={`${upd.id}-${upd.web_url || idx}`}
                          type="button"
                          onClick={() => handleSelectCard(upd)}
                          className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] hover:border-[#00b7ba]/60 text-left transition-colors cursor-pointer"
                        >
                          <div className="w-12 h-16 rounded-lg overflow-hidden bg-[var(--bg-surface-2)] shrink-0">
                            {upd.poster ? (
                              <img
                                src={upd.poster}
                                alt={upd.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[#00b7ba]">
                                <Film className="w-4 h-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] line-clamp-2">
                              {upd.title}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                              <span>{upd.type === 'tvshows' ? 'Series' : 'Movie'}</span>
                              {upd.rating && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 text-[var(--gold)] font-semibold">
                                    <Star className="w-3 h-3 fill-current" />
                                    {upd.rating}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Compact App Footer (hidden in TV Mode for clean TV home screen) */}
                {!tvMode && (
                <footer className="pt-6 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
                  <div className="space-y-2 max-w-xl">
                    <img
                      src="/logo.svg"
                      alt="IMWBD Official"
                      className="h-7 w-auto object-contain select-none"
                      draggable={false}
                    />
                    <p className="font-semibold text-[var(--text-primary)]">
                      © {new Date().getFullYear()} IMWBD Official
                    </p>
                    {config?.footer_notice && (
                      <p className="leading-relaxed">{config.footer_notice}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    {config?.footer_email && (
                      <a
                        href={`mailto:${config.footer_email}`}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]"
                      >
                        <Mail className="w-3.5 h-3.5 text-[#00b7ba]" />
                        Contact / Report
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleTabChange('settings')}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
                    >
                      Settings
                    </button>
                  </div>
                </footer>
                )}
              </>
            ) : null}
          </div>
        ) : activeTab === 'all' ||
          activeTab === 'movies' ||
          activeTab === 'tvshows' ||
          activeTab === 'anime' ? (
          <BrowseView
            mediaType={activeTab}
            initialGenre={activeTab === 'all' || activeTab === 'movies' ? genreFilter : ''}
            initialCollection={activeTab === 'all' ? collectionFilter : ''}
            initialLetter={activeTab === 'all' ? letterFilter : ''}
            menuSections={config?.menu_sections}
            onSelect={handleSelectCard}
          />
        ) : activeTab === 'livetv' ? (
          <React.Suspense
            fallback={
              <div className="p-10 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center text-sm text-[var(--text-muted)]">
                Loading Live TV...
              </div>
            }
          >
            <LiveTvView
              tvMode={tvMode}
              playerPicture={config?.player_picture}
              onRegisterOverlayBack={(handler) => {
                overlayBackHandlerRef.current = handler;
              }}
            />
          </React.Suspense>
        ) : activeTab === 'search' ? (
          <SearchView onSelect={handleSelectCard} />
        ) : activeTab === 'request' ? (
          <RequestView config={config} onSelect={handleSelectCard} />
        ) : activeTab === 'library' ? (
          <LibraryView onSelect={handleSelectCard} />
        ) : activeTab === 'downloads' ? (
          <DownloadsView items={downloadsSnap.items} />
        ) : activeTab === 'control-center' && authSession?.user?.role === 'admin' ? (
          <ControlCenterView
            authUser={authSession.user}
            authToken={authSession.token}
            initialSection={ccInitialSection}
            onExit={() => handleTabChange('settings')}
            onOpenAuth={() => setShowAuthModal(true)}
            onOpenItem={handleSelectCard}
          />
        ) : (
          <SettingsView
            config={config}
            authUser={authSession?.user || null}
            authToken={authSession?.token || null}
            onOpenAuth={() => setShowAuthModal(true)}
            onLogout={handleLogout}
            onDataCleared={refreshHistoryState}
            onSettingsChanged={setSettings}
            onOpenControlCenter={(sec) => {
              setCcInitialSection(sec);
              handleTabChange('control-center');
            }}
          />
        )}
        </CardLoadingContext.Provider>
      </main>

      {/* Mobile Bottom Navigation Bar — hidden in TV Mode (left sidebar replaces it) */}
      {!tvMode && (
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-nav-bottom)] backdrop-blur-md border-t border-[var(--border-subtle)] pb-safe"
      >
        <div
          className={`grid h-16 items-center ${
            mobileTabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          {mobileTabs.map((tab) => {
            const isActive = !selectedCard && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabChange(tab.id)}
                className={`flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
                  isActive ? 'text-[#00b7ba]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.icon}
                <span className="text-[10px] font-medium tracking-tight mt-1 whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onAuthenticated={(session) => setAuthSession(session)}
        />
      )}

      {downloadsSnap.viewer && (
        <InAppDownloadModal
          viewer={downloadsSnap.viewer}
          onClose={closeInAppViewer}
          onContinueExternal={() => {
            if (downloadsSnap.viewer) {
              recordWebDownloadEntry(downloadsSnap.viewer.url, downloadsSnap.viewer.title);
            }
          }}
        />
      )}

      {contentAdGate && (
        <AppAdGateModal
          mode="content"
          title={contentAdGate.card.title}
          config={appAds}
          contentReady={contentAdGate.ready}
          onComplete={handleCompleteContentAd}
          onCancel={handleCancelContentAd}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
