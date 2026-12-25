import React, { useEffect, useState } from 'react';
import { Loader2, Megaphone, Save } from 'lucide-react';
import { fetchAppAds, saveAppAds } from '../../lib/appAds.ts';
import { ccAction } from '../../lib/controlCenter.ts';
import { DEFAULT_APP_ADS, type AppAdsConfig } from '../../types/appAds.ts';
import type { CcSettings } from '../../types/controlCenter.ts';

interface CcSettingsViewProps {
  token: string | null;
  onHasKeyChange: (hasKey: boolean) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onSessionExpired: (msg: string) => void;
}

export const CcSettingsView: React.FC<CcSettingsViewProps> = ({
  token,
  onHasKeyChange,
  onToast,
  onSessionExpired,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<CcSettings>({});
  const [appAds, setAppAds] = useState<AppAdsConfig>({ ...DEFAULT_APP_ADS });
  const [adsDirty, setAdsDirty] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      ccAction<CcSettings>(token, 'settings_get'),
      fetchAppAds().catch(() => ({ ...DEFAULT_APP_ADS })),
    ])
      .then(([res, adsCfg]) => {
        if (!active) return;
        setForm(res || {});
        setAppAds(adsCfg || { ...DEFAULT_APP_ADS });
        setDirty(false);
        setAdsDirty(false);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Could not load settings.';
        if (err instanceof Error && err.name === 'CcSessionExpiredError') {
          onSessionExpired(msg);
          return;
        }
        setError(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const setVal = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const setAdVal = <K extends keyof AppAdsConfig>(key: K, value: AppAdsConfig[K]) => {
    setAppAds((prev) => ({ ...prev, [key]: value }));
    setAdsDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: Record<string, string> = {};
      for (const [k, v] of Object.entries(form)) {
        payload[k] = v === undefined ? '' : String(v);
      }
      const [saved, savedAds] = await Promise.all([
        dirty ? ccAction<CcSettings>(token, 'settings_save', payload) : Promise.resolve(form),
        adsDirty ? saveAppAds(token, appAds) : Promise.resolve({ config: appAds, savedToServer: true }),
      ]);
      setForm(saved || form);
      setAppAds(savedAds.config);
      setDirty(false);
      setAdsDirty(false);
      onHasKeyChange(Boolean(String(saved?.tmdb_key || '').trim()));
      onToast(
        adsDirty && !savedAds.savedToServer
          ? 'Settings saved (app ads saved on this device)'
          : 'Site settings saved',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save settings.';
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        onSessionExpired(msg);
        return;
      }
      onToast(msg, true);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-[#00b7ba]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center text-sm text-[var(--gold)]">
        {error}
      </div>
    );
  }

  const inputField = (
    key: string,
    label: string,
    placeholder = '',
    full = false,
    type = 'text',
  ) => (
    <label key={key} className={`block space-y-1.5 ${full ? 'sm:col-span-2' : ''}`}>
      <span className="text-xs font-semibold text-[var(--text-muted)]">{label}</span>
      <input
        type={type}
        value={String(form[key] ?? '')}
        onChange={(e) => setVal(key, e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
      />
    </label>
  );

  const checkField = (key: string, label: string) => (
    <label key={key} className="flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer py-1">
      <input
        type="checkbox"
        checked={String(form[key] ?? '0') === '1'}
        onChange={(e) => setVal(key, e.target.checked ? '1' : '0')}
        className="w-4 h-4 accent-[#00b7ba]"
      />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="space-y-4 pb-28">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">Site Settings</h2>
        <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
          Theme options, TMDB/IMDb import, download sources, shortener, and layout.
        </p>
      </div>

      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">Import (TMDB / IMDb)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {inputField('tmdb_key', 'TMDB API key or Read Access Token', '', true)}
          {inputField('omdb_key', 'OMDb key (optional, for IMDb rating)', '', true)}
          {inputField('tmdb_lang', 'Import language', 'en-US')}
          {inputField('shots_count', 'Screenshots to import', '4', false, 'number')}
          {inputField('suffix_movie', 'Movie title ending', '', true)}
          {inputField('suffix_tv', 'Series title ending', '', true)}
          <div className="sm:col-span-2">{checkField('import_year', 'Add (year) after imported titles')}</div>
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Download links</h3>
          <span className="text-xs text-[var(--text-muted)]">auto fetch &amp; short link</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {inputField('fj_source', 'Link source URL', 'https://fojik.com/', true)}
          {inputField('fj_source_more', 'Backup source sites (comma separated)', '', true)}
          {inputField('fj_search', 'Search URL (use {q} for title)', '?s={q}', true)}
          <div className="sm:col-span-2">
            {checkField('fj_auto', 'Fetch links automatically after import and on publish')}
          </div>
          {inputField(
            'sh_api',
            'Website Shortener API URL ({key} = API key, {url} = long link)',
            'https://yourshortener.com/api?api={key}&url={url}&format=text',
            true,
          )}
          {inputField('sh_key', 'Website Shortener API key', '', true)}
          <div className="sm:col-span-2">
            {checkField('sh_on', 'Use shortener on website download buttons')}
          </div>
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[#00b7ba]/40 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#00b7ba]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">App Ads &amp; Countdown</h3>
          </div>
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            App only (no short links)
          </span>
        </div>

        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          When enabled with ad code or a banner image URL, tapping a title shows an 8-second ad before opening, and tapping Download shows the 8-second ad followed by three 10-second countdown ad pages before going straight to download. When off or empty, no ads or countdown pages are shown.
        </p>

        <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer py-1">
          <input
            type="checkbox"
            checked={appAds.enabled}
            onChange={(e) => setAdVal('enabled', e.target.checked)}
            className="w-4 h-4 accent-[#00b7ba]"
          />
          <span>Enable in-app ad countdowns</span>
        </label>

        <div className="grid grid-cols-1 gap-4">
          <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              8-Second Ad (before Content Page &amp; start of Download)
            </span>
            <textarea
              rows={3}
              value={appAds.interstitialCode}
              onChange={(e) => setAdVal('interstitialCode', e.target.value)}
              placeholder="Paste HTML/JS ad code OR a banner image URL (https://.../banner.jpg)"
              className="w-full p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] placeholder:font-sans focus:outline-none focus:border-[#00b7ba]"
            />
            <input
              type="url"
              value={appAds.interstitialLink}
              onChange={(e) => setAdVal('interstitialLink', e.target.value)}
              placeholder="Optional click URL (used when pasting a banner image URL)"
              className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
            />
          </div>

          {(
            [
              ['step1Code', 'step1Link', 'Countdown Page 1 / 3 (10 seconds)'],
              ['step2Code', 'step2Link', 'Countdown Page 2 / 3 (10 seconds)'],
              ['step3Code', 'step3Link', 'Countdown Page 3 / 3 (10 seconds)'],
            ] as const
          ).map(([codeKey, linkKey, label]) => (
            <div
              key={codeKey}
              className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5"
            >
              <span className="text-xs font-semibold text-[var(--text-primary)]">{label}</span>
              <textarea
                rows={2}
                value={appAds[codeKey]}
                onChange={(e) => setAdVal(codeKey, e.target.value)}
                placeholder="Optional HTML/JS ad code or image URL (reuses 8s ad if empty)"
                className="w-full p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] placeholder:font-sans focus:outline-none focus:border-[#00b7ba]"
              />
              <input
                type="url"
                value={appAds[linkKey]}
                onChange={(e) => setAdVal(linkKey, e.target.value)}
                placeholder="Optional click URL (for banner image URL)"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
              />
            </div>
          ))}

          <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Allowed Shortener / Ad Domains (Download Browser)
            </span>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              Ads stay allowed on these domains (one per line or comma-separated) and are automatically blocked on any final download page opened after them. Built-in: <span className="font-mono text-[var(--text-primary)]">zhlaundry.com, shrinkearn.com, cuty.io, shrinkme.io</span>.
            </p>
            <textarea
              rows={2}
              value={appAds.shortenerDomains}
              onChange={(e) => setAdVal('shortenerDomains', e.target.value)}
              placeholder="example.com, step.myshortener.io"
              className="w-full p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] placeholder:font-sans focus:outline-none focus:border-[#00b7ba]"
            />
          </div>
        </div>
      </section>

      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">Home page</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {inputField('slider_count', 'Slider items', '6', false, 'number')}
          {inputField('featured_count', 'Featured items', '10', false, 'number')}
          <div className="sm:col-span-2 flex flex-wrap gap-x-6">
            {checkField('show_az', 'Show A-Z bar')}
            {checkField('show_sidebar', 'Show sidebar')}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Movies section</h3>
          <div className="grid grid-cols-1 gap-3">
            {inputField('movies_title', 'Section name', 'Latest Movies')}
            {inputField('movies_home_count', 'Items on mobile', '10', false, 'number')}
            {inputField('movies_home_count_d', 'Items on desktop', '10', false, 'number')}
            {checkField('movies_home', 'Show Movies row on home page')}
          </div>
        </section>

        <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Series section</h3>
          <div className="grid grid-cols-1 gap-3">
            {inputField('series_title', 'Section name', 'TV & Web Series')}
            {inputField('series_home_count', 'Items on mobile', '10', false, 'number')}
            {inputField('series_home_count_d', 'Items on desktop', '10', false, 'number')}
            {checkField('series_home', 'Show Series row on home page')}
          </div>
        </section>

        <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Anime section</h3>
          <div className="grid grid-cols-1 gap-3">
            {inputField('anime_title', 'Section name', 'Anime')}
            {inputField('anime_home_count', 'Items on mobile', '10', false, 'number')}
            {inputField('anime_home_count_d', 'Items on desktop', '10', false, 'number')}
            {checkField('anime_menu', 'Show in header menu')}
            {checkField('anime_home', 'Show Anime row on home page')}
            {checkField('anime_split', 'Keep anime out of Movies & Series')}
          </div>
        </section>
      </div>

      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">App download page</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {inputField('app_apk', 'APK link (optional)', 'https://...')}
          {inputField('app_win', 'Windows EXE link (optional)', 'https://...')}
          {inputField('app_title', 'App name')}
          {inputField('app_dev', 'Developer')}
          {inputField('app_ver', 'Version', '1.0.0')}
          {inputField('app_size', 'File size', '1.3 MB')}
          {inputField('app_android', 'Android version', '7.0+')}
          {inputField('app_updated', 'Updated', '12 Dec 2026')}
          {inputField('app_telegram', 'Telegram link', 'https://t.me/')}
          {inputField('app_facebook', 'Facebook link', 'https://facebook.com/')}
          {inputField('app_desc', 'Short description', '', true)}
          <div className="sm:col-span-2 flex flex-wrap gap-x-6">
            {checkField('app_on', 'Enable the app page')}
            {checkField('app_menu', 'Show App link in menu')}
            {checkField('app_footer', 'Show app button in footer')}
            {checkField('app_review_auto', 'Publish ratings automatically')}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Mobile app (PWA)</h3>
          <div className="grid grid-cols-1 gap-3">
            {inputField('pwa_name', 'App name')}
            {inputField('pwa_short', 'Short name')}
            {checkField('pwa_on', 'Enable PWA')}
            {checkField('pwa_banner', 'Show Add to Home Screen banner')}
          </div>
        </section>

        <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Look and feel</h3>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--text-muted)]">Accent colour</span>
            <input
              type="color"
              value={String(form.accent || '#00b7ba')}
              onChange={(e) => setVal('accent', e.target.value)}
              className="w-full h-11 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] cursor-pointer"
            />
          </label>
          {checkField('page_bg', 'Poster faded behind movie pages')}
          {checkField('motion', 'Animations')}
          {checkField('fonts', 'Modern fonts (Sora + Inter)')}
        </section>
      </div>

      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">Footer</h3>
        <div className="grid grid-cols-1 gap-3.5">
          {inputField('footer_email', 'Contact email', '', false, 'email')}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--text-muted)]">Footer notice</span>
            <textarea
              rows={3}
              value={String(form.footer_notice ?? '')}
              onChange={(e) => setVal('footer_notice', e.target.value)}
              className="w-full p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
            />
          </label>
        </div>
      </section>

      <div className="sticky bottom-2 z-20 p-3 rounded-2xl bg-[var(--bg-surface-1)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-[var(--text-muted)] pl-1">
          {dirty || adsDirty ? 'Unsaved changes' : 'All settings saved'}
        </span>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </div>
  );
};
