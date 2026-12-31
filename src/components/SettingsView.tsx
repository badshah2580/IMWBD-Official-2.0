import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Film,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Tv,
  User,
} from 'lucide-react';
import { clearApiCache, getAppPageInfo, postAppReview } from '../lib/api.ts';
import { clearHistory, clearWatchlist, getSettings, saveSettings } from '../lib/storage.ts';
import { isTvModeEnabled, setTvModeEnabled } from '../lib/tvNav.ts';
import type { CcSection } from '../types/controlCenter.ts';
import type { AppPageInfo, AppSettings, AuthUser, ConfigResponse } from '../types/imwbd.ts';

interface SettingsViewProps {
  config: ConfigResponse | null;
  authUser: AuthUser | null;
  authToken: string | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  onDataCleared: () => void;
  onSettingsChanged: (settings: AppSettings) => void;
  onOpenControlCenter: (section: CcSection) => void;
}

const CONTROL_CENTER_SHORTCUTS: Array<{
  section: CcSection;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { section: 'dash', label: 'Dashboard', desc: 'Stats, auto-fetch & recent', icon: LayoutDashboard },
  { section: 'import', label: 'Import', desc: 'TMDB / IMDb & bulk import', icon: Download },
  { section: 'movies', label: 'Movies', desc: 'Edit, publish & links', icon: Film },
  { section: 'tvshows', label: 'Series', desc: 'Manage TV & web series', icon: Tv },
  { section: 'anime', label: 'Anime', desc: 'Anime series & movies', icon: Sparkles },
  { section: 'settings', label: 'Site Settings', desc: 'TMDB, shortener & layout', icon: Settings2 },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  config,
  authUser,
  authToken,
  onOpenAuth,
  onLogout,
  onDataCleared,
  onSettingsChanged,
  onOpenControlCenter,
}) => {
  const [settings, setSettings] = useState<AppSettings>(() => getSettings());
  const [tvMode, setTvMode] = useState<boolean>(() => isTvModeEnabled());
  const [feedback, setFeedback] = useState('');

  // Community ratings & reviews
  const [appInfo, setAppInfo] = useState<AppPageInfo | null>(null);
  const [reviewSort, setReviewSort] = useState<'new' | 'hi' | 'lo'>('new');
  const [ratingVal, setRatingVal] = useState(5);
  const [revName, setRevName] = useState(authUser?.name || '');
  const [revText, setRevText] = useState('');
  const [revSending, setRevSending] = useState(false);
  const [revMessage, setRevMessage] = useState('');
  const [revError, setRevError] = useState('');

  const isAdmin = authUser?.role === 'admin';

  useEffect(() => {
    if (authUser) setRevName(authUser.name);
  }, [authUser]);

  useEffect(() => {
    getAppPageInfo()
      .then(setAppInfo)
      .catch(() => {});
  }, []);

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(''), 3000);
  };

  const updateSettings = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
    onSettingsChanged(next);
  };

  const handleOpenControlCenter = (section: CcSection) => {
    if (!isAdmin) return;
    onOpenControlCenter(section);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRevError('');
    setRevMessage('');
    setRevSending(true);
    try {
      const res = await postAppReview(
        { rating: ratingVal, name: revName, review: revText },
        authToken,
      );
      setRevMessage(res.message);
      setRevText('');
      const refreshed = await getAppPageInfo().catch(() => appInfo);
      if (refreshed) setAppInfo(refreshed);
    } catch (err) {
      setRevError(err instanceof Error ? err.message : 'Could not send rating.');
    } finally {
      setRevSending(false);
    }
  };

  const sortedReviews = useMemo(() => {
    const list = [...(appInfo?.reviews || [])];
    if (reviewSort === 'hi') return list.sort((a, b) => b.rating - a.rating || b.ts - a.ts);
    if (reviewSort === 'lo') return list.sort((a, b) => a.rating - b.rating || b.ts - a.ts);
    return list.sort((a, b) => b.ts - a.ts);
  }, [appInfo, reviewSort]);

  return (
    <div className="w-full space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
            {isAdmin ? 'Admin & Settings' : 'Account & Settings'}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {isAdmin
              ? 'Full site controls, account management, appearance, playback, and reviews'
              : 'Sign in, appearance, playback preferences, ratings, and app info'}
          </p>
        </div>
        {feedback && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00b7ba]">
            <Check className="w-4 h-4" />
            {feedback}
          </span>
        )}
      </div>

      {/* Responsive PC 2-column layout (single column on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Account, Preferences & Contact */}
        <div className="lg:col-span-5 space-y-6">
          {/* Account Card */}
          <section className="p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)]">
            {authUser ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-[#00b7ba]/15 border border-[#00b7ba]/40 flex items-center justify-center text-[#00b7ba] font-bold text-base shrink-0">
                    {authUser.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-bold text-[var(--text-primary)] truncate">
                        {authUser.name}
                      </p>
                      <span
                        className={`text-xs font-semibold ${
                          isAdmin ? 'text-[#00b7ba]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        · {isAdmin ? 'Admin' : 'User'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] truncate">{authUser.email}</p>
                    {isAdmin && (
                      <p className="text-[11px] text-[#00b7ba]">
                        Administrator access enabled
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--gold)] cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                    <User className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      Sign In / Account
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Sign in with your email or username.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In
                </button>
              </div>
            )}
          </section>

          {/* Appearance, Playback & Cache */}
          <section className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            <div className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Appearance</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Switch between Dark and Light mode
                </p>
              </div>
              <div
                role="group"
                aria-label="Switch light / dark mode"
                className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)]"
              >
                <button
                  type="button"
                  aria-pressed={settings.theme === 'dark'}
                  onClick={() => updateSettings({ theme: 'dark' })}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    settings.theme === 'dark'
                      ? 'bg-[#00b7ba] text-[#04171a]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </button>
                <button
                  type="button"
                  aria-pressed={settings.theme === 'light'}
                  onClick={() => updateSettings({ theme: 'light' })}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    settings.theme === 'light'
                      ? 'bg-[#00b7ba] text-[#04171a]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </button>
              </div>
            </div>

            <div className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">TV Layout Mode</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Large-screen Android TV spacing with glowing remote focus rings
                </p>
              </div>
              <div
                role="group"
                aria-label="Switch TV layout mode"
                className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)]"
              >
                <button
                  type="button"
                  aria-pressed={!tvMode}
                  onClick={() => {
                    setTvMode(false);
                    setTvModeEnabled(false);
                    showToast('Standard layout enabled');
                  }}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    !tvMode
                      ? 'bg-[#00b7ba] text-[#04171a]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  aria-pressed={tvMode}
                  onClick={() => {
                    setTvMode(true);
                    setTvModeEnabled(true);
                    showToast('TV Layout Mode enabled (use arrow keys)');
                  }}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    tvMode
                      ? 'bg-[#00b7ba] text-[#04171a]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Tv className="w-3.5 h-3.5" />
                  TV Mode
                </button>
              </div>
            </div>

            <div className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Preferred Stream Server
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Default server selected first when opening a title
                </p>
              </div>
              <select
                value={settings.preferredServer}
                onChange={(e) => updateSettings({ preferredServer: e.target.value })}
                className="min-h-[42px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#00b7ba]"
              >
                <option value="Server 1" className="bg-[var(--bg-surface-1)] text-[var(--text-primary)]">Server 1</option>
                <option value="Server 2" className="bg-[var(--bg-surface-1)] text-[var(--text-primary)]">Server 2</option>
                <option value="Server 3" className="bg-[var(--bg-surface-1)] text-[var(--text-primary)]">Server 3</option>
              </select>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Clear Watch History &amp; Cache
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Removes recently watched titles and refreshes catalog data
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearHistory();
                    clearApiCache();
                    onDataCleared();
                    showToast('History and cache cleared');
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearWatchlist();
                    onDataCleared();
                    showToast('My List cleared');
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Clear List
                </button>
              </div>
            </div>
          </section>

          {/* Site Links, Contact & Notice */}
          <section className="p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-[var(--text-muted)]">Contact or Report</span>
              {config?.footer_email && (
                <a
                  href={`mailto:${config.footer_email}`}
                  className="inline-flex items-center gap-1.5 text-[#00b7ba] font-medium hover:underline"
                >
                  <Mail className="w-4 h-4" />
                  {config.footer_email}
                </a>
              )}
            </div>

            {(appInfo?.telegram || config?.telegram || appInfo?.facebook || config?.facebook) && (
              <div className="flex flex-wrap gap-3 pt-1">
                {(appInfo?.telegram || config?.telegram) && (
                  <a
                    href={appInfo?.telegram || config?.telegram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] hover:border-[#00b7ba]"
                  >
                    <Send className="w-3.5 h-3.5 text-[#00b7ba]" />
                    Telegram
                  </a>
                )}

                {(appInfo?.facebook || config?.facebook) && (
                  <a
                    href={appInfo?.facebook || config?.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] hover:border-[#00b7ba]"
                  >
                    Facebook
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}

            {config?.footer_notice && (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-2 border-t border-[var(--border-subtle)]">
                {config.footer_notice}
              </p>
            )}
          </section>
        </div>

        {/* Right Column: Full Admin Panel (admin-only) + Community Ratings */}
        <div className="lg:col-span-7 space-y-6">
          {/* Native In-App Control Center — strictly visible only to verified Administrator */}
          {isAdmin && (
            <section className="p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[#00b7ba]/45 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#00b7ba]/15 text-[#00b7ba] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                      Control Center
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Manage movies, series, anime, imports &amp; settings right inside the app
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      clearApiCache();
                      onDataCleared();
                      showToast('Catalog cache refreshed');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#00b7ba]" />
                    Refresh Cache
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenControlCenter('dash')}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] cursor-pointer"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    Open Control Center
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {CONTROL_CENTER_SHORTCUTS.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.section}
                      type="button"
                      onClick={() => handleOpenControlCenter(tool.section)}
                      className="flex flex-col items-start gap-1.5 p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] hover:border-[#00b7ba] text-left transition-colors cursor-pointer group"
                    >
                      <Icon className="w-4 h-4 text-[#00b7ba]" />
                      <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-[#00b7ba] transition-colors">
                        {tool.label}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                        {tool.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Community Ratings & Reviews */}
          <section className="p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Ratings &amp; Feedback
              </h2>
              {appInfo && appInfo.stats.count > 0 && (
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--gold)] tabular-nums">
                  <Star className="w-4 h-4 fill-current" />
                  {appInfo.stats.avg.toFixed(1)}
                  <span className="text-xs text-[var(--text-muted)] font-normal">
                    ({appInfo.stats.count} ratings)
                  </span>
                </div>
              )}
            </div>

            {appInfo && appInfo.stats.count > 0 && (
              <div className="space-y-1.5">
                {[5, 4, 3, 2, 1].map((star) => {
                  const cnt = appInfo.stats.dist[star] || 0;
                  const pct = Math.round((cnt / appInfo.stats.count) * 100);
                  return (
                    <div key={star} className="flex items-center gap-2.5 text-xs tabular-nums">
                      <span className="w-7 text-[var(--text-muted)]">{star} ★</span>
                      <div className="flex-1 h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                        <div
                          className="h-full bg-[#00b7ba] rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-6 text-right text-[var(--text-muted)]">{cnt}</span>
                    </div>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={handleReviewSubmit}
              className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Rate your experience
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-label={`${v} star`}
                      onClick={() => setRatingVal(v)}
                      className="p-1 cursor-pointer"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          v <= ratingVal
                            ? 'text-[var(--gold)] fill-current'
                            : 'text-[var(--text-muted)]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              {!authUser && (
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={revName}
                  onChange={(e) => setRevName(e.target.value)}
                  placeholder="Your name"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
                />
              )}
              <textarea
                rows={2}
                maxLength={600}
                value={revText}
                onChange={(e) => setRevText(e.target.value)}
                placeholder="Share your experience (optional)…"
                className="w-full p-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
              />
              {revError && <p className="text-xs text-[var(--gold)]">{revError}</p>}
              {revMessage && <p className="text-xs text-[#00b7ba]">{revMessage}</p>}
              <button
                type="submit"
                disabled={revSending}
                className="min-h-[40px] px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
              >
                {revSending ? 'Sending…' : 'Submit Rating'}
              </button>
            </form>

            {sortedReviews.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">
                    User Reviews
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ['new', 'Latest'],
                        ['hi', 'Highest'],
                        ['lo', 'Lowest'],
                      ] as const
                    ).map(([s, label]) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setReviewSort(s)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                          reviewSort === s
                            ? 'bg-[#00b7ba] text-[#04171a]'
                            : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {sortedReviews.slice(0, 6).map((rv, idx) => (
                    <div key={`${rv.name}-${idx}`} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {rv.name}
                        </span>
                        <span className="text-[11px] text-[var(--gold)]">
                          {'★'.repeat(rv.rating)}
                          <span className="text-[var(--text-muted)] ml-1.5">{rv.date}</span>
                        </span>
                      </div>
                      {rv.text && (
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                          {rv.text}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
