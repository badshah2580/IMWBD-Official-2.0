import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Film,
  LayoutDashboard,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Tv,
  Wrench,
} from 'lucide-react';
import { clearApiCache } from '../lib/api.ts';
import { ccAction, ccGetConfig, CcApiError } from '../lib/controlCenter.ts';
import type {
  CcConfig,
  CcContentType,
  CcItem,
  CcListResponse,
  CcSearchResult,
  CcSection,
  CcSrItem,
  CcStats,
} from '../types/controlCenter.ts';
import type { AuthUser, CardItem } from '../types/imwbd.ts';
import { CcEditorView } from './cc/CcEditorView.tsx';
import { CcItemRow } from './cc/CcItemRow.tsx';
import { CcSettingsView } from './cc/CcSettingsView.tsx';

interface ControlCenterViewProps {
  authUser: AuthUser;
  authToken: string | null;
  initialSection?: CcSection;
  onExit: () => void;
  onOpenAuth: () => void;
  onOpenItem: (card: CardItem) => void;
}

export const ControlCenterView: React.FC<ControlCenterViewProps> = ({
  authUser,
  authToken,
  initialSection = 'dash',
  onExit,
  onOpenAuth,
  onOpenItem,
}) => {
  const [config, setConfig] = useState<CcConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);

  const [section, setSection] = useState<CcSection>(initialSection);
  const [editId, setEditId] = useState(0);
  const [editType, setEditType] = useState<CcContentType>('movies');
  const [editAnime, setEditAnime] = useState(false);

  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Dashboard state
  const [stats, setStats] = useState<CcStats | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [busyRowId, setBusyRowId] = useState<number | null>(null);

  const [recatBusy, setRecatBusy] = useState(false);
  const [recatLog, setRecatLog] = useState('');
  const [fbulkBusy, setFbulkBusy] = useState(false);
  const [fbulkLog, setFbulkLog] = useState('');
  const [srBusy, setSrBusy] = useState(false);
  const [srLog, setSrLog] = useState('');
  const [srAutoInfo, setSrAutoInfo] = useState<{ on: boolean; next: string; last: string } | null>(
    null,
  );
  const [maintBusy, setMaintBusy] = useState('');
  const [maintLog, setMaintLog] = useState('');
  const [noLinksPreview, setNoLinksPreview] = useState<{ count: number; examples: string[] } | null>(
    null,
  );

  // List state
  const [listData, setListData] = useState<CcListResponse | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listPage, setListPage] = useState(1);
  const [listSearch, setListSearch] = useState('');
  const [listStatus, setListStatus] = useState('');
  const [listFlag, setListFlag] = useState('');
  const [listSub, setListSub] = useState('');

  // Import state
  const [impAnime, setImpAnime] = useState(false);
  const [impStatus, setImpStatus] = useState<'publish' | 'draft'>('draft');
  const [impSrc, setImpSrc] = useState<'tmdb' | 'imdb'>('tmdb');
  const [impQuery, setImpQuery] = useState('');
  const [impType, setImpType] = useState<CcContentType>('movies');
  const [impResults, setImpResults] = useState<CcSearchResult[] | null>(null);
  const [impSearching, setImpSearching] = useState(false);
  const [impBusyId, setImpBusyId] = useState<string>('');

  const [bulkText, setBulkText] = useState('');
  const [bulkType, setBulkType] = useState<CcContentType>('movies');
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkPct, setBulkPct] = useState(0);
  const [bulkLogs, setBulkLogs] = useState<
    Array<{ kind: 'ok' | 'er' | 'sk'; text: string; editId?: number; editLabel?: string }>
  >([]);
  const bulkStopRef = useRef(false);

  const showToast = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const handleSessionExpired = useCallback((msg: string) => {
    setSessionExpired(true);
    setConfigError(msg);
  }, []);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError('');
    setSessionExpired(false);
    try {
      const cfg = await ccGetConfig(authToken);
      setConfig(cfg);
      if (cfg.canPub) setImpStatus('publish');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open Control Center.';
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        setSessionExpired(true);
      }
      setConfigError(msg);
    } finally {
      setConfigLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const loadDashboard = useCallback(async () => {
    if (!config) return;
    setDashLoading(true);
    try {
      const data = await ccAction<CcStats>(authToken, 'stats');
      setStats(data);
      setConfig((prev) => (prev ? { ...prev, hasKey: data.hasKey } : prev));
      if (config.canOpts) {
        ccAction<{ on: boolean; next: string; last: string }>(authToken, 'sr_auto')
          .then(setSrAutoInfo)
          .catch(() => {});
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        handleSessionExpired(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to load stats.', true);
      }
    } finally {
      setDashLoading(false);
    }
  }, [authToken, config?.canOpts, Boolean(config), handleSessionExpired, showToast]);

  const loadList = useCallback(
    async (
      targetSection: 'movies' | 'tvshows' | 'anime',
      pageNum: number,
      q: string,
      status: string,
      flag: string,
      sub: string,
    ) => {
      if (!config) return;
      setListLoading(true);
      try {
        const res = await ccAction<CcListResponse>(authToken, 'list', {
          type: targetSection,
          page: pageNum,
          s: q.trim(),
          status,
          flag,
          sub: targetSection === 'anime' ? sub : '',
        });
        setListData(res);
      } catch (err) {
        if (err instanceof Error && err.name === 'CcSessionExpiredError') {
          handleSessionExpired(err.message);
        } else {
          showToast(err instanceof Error ? err.message : 'Failed to load list.', true);
        }
      } finally {
        setListLoading(false);
      }
    },
    [authToken, Boolean(config), handleSessionExpired, showToast],
  );

  useEffect(() => {
    if (!config) return;
    if (section === 'dash') {
      void loadDashboard();
    }
  }, [section, Boolean(config)]);

  useEffect(() => {
    if (!config) return;
    if (section === 'movies' || section === 'tvshows' || section === 'anime') {
      const timer = window.setTimeout(() => {
        void loadList(section, listPage, listSearch, listStatus, listFlag, listSub);
      }, 260);
      return () => window.clearTimeout(timer);
    }
  }, [section, listPage, listSearch, listStatus, listFlag, listSub, Boolean(config)]);

  const openEditor = (id: number, type: CcContentType = 'movies', anime = false) => {
    setEditId(id);
    setEditType(type);
    setEditAnime(anime);
    setSection('edit');
  };

  const handleViewInApp = (item: CcItem) => {
    onOpenItem({
      id: item.id,
      type: item.type,
      anime: false,
      title: item.title,
      poster: item.thumb,
      year: item.year,
      rating: item.rating,
      quality: '',
      language: '',
      soon: false,
      date: item.date,
      web_url: item.link,
    });
  };

  const patchItemInState = (updated: CcItem) => {
    setStats((prev) =>
      prev
        ? {
            ...prev,
            recent: prev.recent.map((r) => (r.id === updated.id ? updated : r)),
          }
        : prev,
    );
    setListData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((r) => (r.id === updated.id ? updated : r)),
          }
        : prev,
    );
  };

  const removeItemFromState = (id: number) => {
    setStats((prev) =>
      prev ? { ...prev, recent: prev.recent.filter((r) => r.id !== id) } : prev,
    );
    setListData((prev) =>
      prev
        ? {
            ...prev,
            total: Math.max(0, prev.total - 1),
            items: prev.items.filter((r) => r.id !== id),
          }
        : prev,
    );
  };

  const handleToggleFlag = async (item: CcItem, key: 'slider' | 'featured' | 'pinned') => {
    setBusyRowId(item.id);
    try {
      const updated = await ccAction<CcItem>(authToken, 'flag', {
        id: item.id,
        key,
        val: !item[key],
      });
      patchItemInState(updated);
      clearApiCache();
      showToast(
        key === 'slider'
          ? updated.slider
            ? 'Added to slider'
            : 'Removed from slider'
          : key === 'featured'
            ? updated.featured
              ? 'Marked featured'
              : 'Removed from featured'
            : updated.pinned
              ? 'Pinned to top'
              : 'Unpinned',
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        handleSessionExpired(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Action failed.', true);
      }
    } finally {
      setBusyRowId(null);
    }
  };

  const handleToggleStatus = async (item: CcItem) => {
    const nextStatus = item.status === 'publish' ? 'draft' : 'publish';
    setBusyRowId(item.id);
    try {
      const updated = await ccAction<CcItem>(authToken, 'status', {
        id: item.id,
        status: nextStatus,
      });
      patchItemInState(updated);
      clearApiCache();
      showToast(nextStatus === 'publish' ? 'Published' : 'Moved to drafts');
    } catch (err) {
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        handleSessionExpired(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Action failed.', true);
      }
    } finally {
      setBusyRowId(null);
    }
  };

  const handleTrash = async (item: CcItem) => {
    setBusyRowId(item.id);
    try {
      await ccAction(authToken, 'trash', { id: item.id });
      removeItemFromState(item.id);
      clearApiCache();
      showToast('Moved to trash');
    } catch (err) {
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        handleSessionExpired(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Could not delete.', true);
      }
    } finally {
      setBusyRowId(null);
    }
  };

  // Automation runners
  const runAutoCategorize = async () => {
    setRecatBusy(true);
    setRecatLog('Working…');
    try {
      let offset = 0;
      let done = false;
      while (!done) {
        const r = await ccAction<{ next: number; done: boolean; counts?: Record<string, number> }>(
          authToken,
          'recat_bulk',
          { offset },
        );
        offset = r.next;
        done = r.done;
        if (done && r.counts) {
          setRecatLog(
            `${r.next} items checked · Dual Audio: ${r.counts['Dual Audio'] ?? 0}, Hindi Dubbed: ${r.counts['Hindi Dubbed'] ?? 0}, HEVC: ${r.counts['HEVC Collection'] ?? 0}, Top 250: ${r.counts['IMDb Top 250 Movies'] ?? 0}`,
          );
        } else {
          setRecatLog(`${r.next} items checked…`);
        }
      }
      showToast('Auto-categorize completed');
    } catch (err) {
      setRecatLog(err instanceof Error ? err.message : 'Failed');
      showToast(err instanceof Error ? err.message : 'Failed', true);
    } finally {
      setRecatBusy(false);
    }
  };

  const runFetchMissingLinks = async () => {
    setFbulkBusy(true);
    setFbulkLog('Working…');
    const doneIds: number[] = [];
    let ok = 0;
    let bad = 0;
    let lastErr = '';
    try {
      while (true) {
        const r = await ccAction<{
          tried: number[];
          results: Array<{ title: string; ok: boolean; msg: string }>;
          remaining: number;
        }>(authToken, 'fetch_bulk', { done: doneIds });
        r.tried.forEach((id) => doneIds.push(id));
        r.results.forEach((x) => {
          if (x.ok) ok++;
          else {
            bad++;
            lastErr = `${x.title}: ${String(x.msg || '').slice(0, 180)}`;
          }
        });
        setFbulkLog(`${ok} done, ${bad} failed, ${r.remaining} left${lastErr ? ` · Last: ${lastErr}` : ''}`);
        if (!r.tried.length || r.remaining <= 0) break;
      }
      showToast(`Finished: ${ok} done, ${bad} failed`);
      void loadDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed', true);
    } finally {
      setFbulkBusy(false);
    }
  };

  const runSourceRecent = async () => {
    setSrBusy(true);
    setSrLog('Checking source sites for the last 3 days…');
    let ok = 0;
    let dr = 0;
    let ex = 0;
    let bad = 0;
    const notes: string[] = [];
    try {
      const r = await ccAction<{ items: CcSrItem[]; notes?: string[] }>(authToken, 'sr_list');
      const items = r.items || [];
      if (!items.length) {
        setSrLog(`Nothing new found. ${(r.notes || []).join(' | ')}`);
        showToast('Nothing new found');
        return;
      }
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        setSrLog(
          `${i + 1}/${items.length} ${it.type === 'tvshows' ? '[Series] ' : ''}${it.anime ? '[Anime] ' : ''}${it.ref} · ${ok} uploaded, ${dr} drafts, ${ex} had, ${bad} failed`,
        );
        try {
          const x = await ccAction<{ state: string; title?: string; msg?: string; id?: number }>(
            authToken,
            'sr_import',
            {
              ref: it.ref,
              type: it.type,
              anime: it.anime ? 1 : 0,
              src: it.src,
              url: it.url || '',
            },
          );
          if (x.state === 'ok') ok++;
          else if (x.state === 'draft') {
            dr++;
            notes.push(`Draft: ${x.title} (#${x.id})`);
          } else if (x.state === 'exists') ex++;
          else {
            bad++;
            notes.push(`Fail: ${it.ref} — ${x.msg || 'failed'}`);
          }
        } catch (err) {
          bad++;
          notes.push(`Fail: ${it.ref} — ${err instanceof Error ? err.message : 'failed'}`);
        }
      }
      setSrLog(
        `Done: ${ok} uploaded, ${dr} saved as draft, ${ex} already had, ${bad} failed${
          notes.length ? `\n\n${notes.join('\n')}` : ''
        }`,
      );
      showToast(`Done: ${ok} uploaded`);
      void loadDashboard();
    } catch (err) {
      setSrLog(err instanceof Error ? err.message : 'Check failed');
      showToast(err instanceof Error ? err.message : 'Check failed', true);
    } finally {
      setSrBusy(false);
    }
  };

  const toggleSrAuto = async () => {
    if (!srAutoInfo) return;
    try {
      const next = await ccAction<{ on: boolean; next: string; last: string }>(
        authToken,
        'sr_auto',
        { set: srAutoInfo.on ? 0 : 1 },
      );
      setSrAutoInfo(next);
      showToast(next.on ? 'Daily auto-check enabled' : 'Daily auto-check paused');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update schedule.', true);
    }
  };

  const runOscarBulk = async () => {
    setMaintBusy('oscar');
    setMaintLog('Checking Oscar winners…');
    try {
      let off = 0;
      let won = 0;
      let done = false;
      while (!done) {
        const r = await ccAction<{ next: number; won: number; done: boolean }>(
          authToken,
          'oscar_bulk',
          { offset: off },
        );
        off = r.next;
        won += Number(r.won || 0);
        done = r.done;
        setMaintLog(`${off} items checked · ${won} Oscar winners matched`);
      }
      showToast('Oscar check complete');
    } catch (err) {
      setMaintLog(err instanceof Error ? err.message : 'Oscar check failed');
    } finally {
      setMaintBusy('');
    }
  };

  const checkNoLinks = async () => {
    setMaintBusy('nolinks');
    try {
      const r = await ccAction<{ count: number; examples: string[] }>(authToken, 'nolinks_count');
      setNoLinksPreview(r);
      setMaintLog(`${r.count} items have no download links.`);
    } catch (err) {
      setMaintLog(err instanceof Error ? err.message : 'Failed to scan.');
    } finally {
      setMaintBusy('');
    }
  };

  const deleteNoLinks = async () => {
    setMaintBusy('nolinks_del');
    try {
      let remaining = 1;
      let totalDel = 0;
      while (remaining > 0) {
        const r = await ccAction<{ deleted: number; remaining: number }>(
          authToken,
          'nolinks_delete',
        );
        totalDel += r.deleted;
        remaining = r.remaining;
        setMaintLog(`Deleted ${totalDel} items · ${remaining} remaining…`);
      }
      setNoLinksPreview(null);
      showToast(`Deleted ${totalDel} items without links`);
      void loadDashboard();
    } catch (err) {
      setMaintLog(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setMaintBusy('');
    }
  };

  // Import handlers
  const handleImpSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impQuery.trim()) return;
    setImpSearching(true);
    setImpResults(null);
    try {
      const rows = await ccAction<CcSearchResult[]>(authToken, 'tmdb_search', {
        q: impQuery.trim(),
        type: impType,
        src: impSrc,
      });
      setImpResults(rows || []);
    } catch (err) {
      if (err instanceof Error && err.name === 'CcSessionExpiredError') {
        handleSessionExpired(err.message);
      } else {
        showToast(err instanceof Error ? err.message : 'Search failed.', true);
      }
    } finally {
      setImpSearching(false);
    }
  };

  const handleImportOne = async (ref: string | number) => {
    const key = String(ref);
    setImpBusyId(key);
    try {
      const it = await ccAction<CcItem>(authToken, 'import', {
        ref: key,
        type: impType,
        status: impStatus,
        anime: impAnime ? 1 : 0,
      });
      setImpResults((prev) =>
        prev ? prev.map((r) => (String(r.tmdb) === key ? { ...r, have: it.id } : r)) : prev,
      );
      clearApiCache();
      showToast(`Imported: ${it.title}`);
    } catch (err) {
      if (err instanceof CcApiError && err.data?.existing) {
        const ex = err.data.existing;
        setImpResults((prev) =>
          prev ? prev.map((r) => (String(r.tmdb) === key ? { ...r, have: ex.id } : r)) : prev,
        );
        showToast(`Already imported: ${ex.title}`);
      } else {
        showToast(err instanceof Error ? err.message : 'Import failed.', true);
      }
    } finally {
      setImpBusyId('');
    }
  };

  const runBulkImport = async () => {
    const lines = bulkText
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return;
    bulkStopRef.current = false;
    setBulkRunning(true);
    setBulkPct(0);
    setBulkLogs([]);
    let ok = 0;
    for (let i = 0; i < lines.length; i++) {
      if (bulkStopRef.current) break;
      const ref = lines[i];
      setBulkPct(Math.round(((i + 1) / lines.length) * 100));
      try {
        const it = await ccAction<CcItem>(authToken, 'import', {
          ref,
          type: bulkType,
          status: impStatus,
          anime: impAnime ? 1 : 0,
        });
        ok++;
        setBulkLogs((prev) => [
          { kind: 'ok', text: it.title, editId: it.id, editLabel: 'Edit' },
          ...prev,
        ]);
      } catch (err) {
        if (err instanceof CcApiError && err.data?.existing) {
          const ex = err.data.existing;
          setBulkLogs((prev) => [
            {
              kind: 'sk',
              text: `${ref}: ${err.message}`,
              editId: ex.id,
              editLabel: ex.title,
            },
            ...prev,
          ]);
        } else {
          setBulkLogs((prev) => [
            { kind: 'er', text: `${ref}: ${err instanceof Error ? err.message : 'Failed'}` },
            ...prev,
          ]);
        }
      }
    }
    setBulkRunning(false);
    clearApiCache();
    showToast(`${bulkStopRef.current ? 'Stopped' : 'Finished'}: ${ok} imported`);
  };

  const navItems: Array<{
    id: CcSection;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'dash', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'import', label: 'Import', icon: Download },
    { id: 'movies', label: 'Movies', icon: Film },
    { id: 'tvshows', label: 'Series', icon: Tv },
    { id: 'anime', label: 'Anime', icon: Sparkles },
  ];
  if (config?.canOpts) {
    navItems.push({ id: 'settings', label: 'Settings', icon: Settings });
  }

  const switchSection = (next: CcSection) => {
    setSection(next);
    if (next === 'movies' || next === 'tvshows' || next === 'anime') {
      setListPage(1);
    }
  };

  if (configLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
        <Loader2 className="w-7 h-7 animate-spin text-[#00b7ba]" />
        <p className="text-sm font-medium">Connecting to Control Center…</p>
      </div>
    );
  }

  if (configError || !config) {
    return (
      <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#f5b50a]/15 text-[var(--gold)] flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Control Center unavailable
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
            {configError || 'Could not establish a Control Center session.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {sessionExpired && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[42px] px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] cursor-pointer"
            >
              Sign In Again
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="min-h-[42px] px-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={onExit}
            className="min-h-[42px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-muted)] cursor-pointer"
          >
            Back to App
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[232px_1fr] gap-5 items-start pb-10">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:flex flex-col sticky top-20 p-3.5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] gap-1">
        <div className="flex items-center gap-2.5 px-2.5 pt-1 pb-4 mb-1 border-b border-[var(--border-subtle)]">
          <div className="w-9 h-9 rounded-xl bg-[#00b7ba] text-[#04171a] flex items-center justify-center shrink-0">
            <Settings className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[var(--text-primary)] leading-tight">
              Control Center
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">{config.site}</div>
          </div>
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            section === item.id ||
            (section === 'edit' && item.id === (editType === 'tvshows' ? 'tvshows' : 'movies'));
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchSection(item.id)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors text-left cursor-pointer ${
                active
                  ? 'bg-[#00b7ba]/15 text-[#00b7ba]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}

        <div className="h-px bg-[var(--border-subtle)] my-2" />

        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] text-left cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back to App</span>
        </button>

        <div className="mt-3 p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
          <div className="text-[11px] text-[var(--text-muted)]">Logged in as</div>
          <div className="text-xs font-bold text-[var(--text-primary)] truncate mt-0.5">
            {config.user || authUser.name}
          </div>
        </div>
      </aside>

      {/* Mobile Horizontal Tabs */}
      <div className="lg:hidden flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)] shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            section === item.id ||
            (section === 'edit' && item.id === (editType === 'tvshows' ? 'tvshows' : 'movies'));
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchSection(item.id)}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border text-xs font-semibold shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#00b7ba] text-[#04171a] border-transparent'
                  : 'bg-[var(--bg-surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main Content */}
      <div className="min-w-0 space-y-5">
        {!config.hasKey && section !== 'settings' && (
          <div className="p-3.5 rounded-xl bg-[#f5b50a]/10 border border-[#f5b50a]/30 text-xs text-[#f3d48a] flex flex-wrap items-center justify-between gap-2">
            <span>TMDB API key is missing, so auto-import will not work yet.</span>
            {config.canOpts && (
              <button
                type="button"
                onClick={() => switchSection('settings')}
                className="underline font-semibold cursor-pointer"
              >
                Add it in Settings
              </button>
            )}
          </div>
        )}

        {/* DASHBOARD */}
        {section === 'dash' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  Hi, {config.user || authUser.name}
                </h1>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
                  Everything about your IMWBD catalog in one place.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadDashboard()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${dashLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {dashLoading && !stats ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="w-6 h-6 animate-spin text-[#00b7ba]" />
              </div>
            ) : (
              stats && (
                <>
                  {/* 5 Stat Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
                    {[
                      { val: stats.counts.movies.publish, label: 'Movies live' },
                      { val: stats.counts.tvshows.publish, label: 'Series live' },
                      { val: stats.counts.anime?.publish ?? 0, label: 'Anime live' },
                      {
                        val: stats.counts.movies.draft + stats.counts.tvshows.draft,
                        label: 'Drafts waiting',
                      },
                      { val: stats.nolinks, label: 'Live without links' },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="p-4 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] relative overflow-hidden"
                      >
                        <div className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                          {s.val}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5">{s.label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => switchSection('import')}
                      className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs sm:text-sm font-semibold hover:bg-[#19c8cb] cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Import from TMDB / IMDb
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(0, 'movies', false)}
                      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add movie
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(0, 'tvshows', false)}
                      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add series
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(0, 'tvshows', true)}
                      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add anime series
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(0, 'movies', true)}
                      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add anime movie
                    </button>
                  </div>

                  {/* Automation Cards */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Auto categories
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Sort every movie and series into Dual Audio, Hindi Dubbed, HEVC, Top 250.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={recatBusy}
                        onClick={() => void runAutoCategorize()}
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
                      >
                        {recatBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Auto-categorize all
                      </button>
                      {recatLog && (
                        <p className="text-xs text-[#f3d48a] bg-[#f5b50a]/10 border border-[#f5b50a]/30 rounded-xl px-3 py-2">
                          {recatLog}
                        </p>
                      )}
                    </section>

                    <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Auto download links
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Fetch links from the source site for every item missing links.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={fbulkBusy}
                        onClick={() => void runFetchMissingLinks()}
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
                      >
                        {fbulkBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Fetch links for all without links
                      </button>
                      {fbulkLog && (
                        <p className="text-xs text-[#f3d48a] bg-[#f5b50a]/10 border border-[#f5b50a]/30 rounded-xl px-3 py-2">
                          {fbulkLog}
                        </p>
                      )}
                    </section>
                  </div>

                  {/* Source Sites: Last 3 Days */}
                  <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Source sites: new uploads
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Check the last 3 days across movies, series &amp; anime and auto-upload missing titles.
                        </p>
                      </div>
                      {srAutoInfo && (
                        <button
                          type="button"
                          onClick={() => void toggleSrAuto()}
                          className={`h-9 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                            srAutoInfo.on
                              ? 'bg-[#00b7ba]/15 border-[#00b7ba]/50 text-[#00b7ba]'
                              : 'bg-[var(--bg-surface-2)] border-[var(--border-strong)] text-[var(--text-muted)]'
                          }`}
                        >
                          Daily Auto: {srAutoInfo.on ? 'ON' : 'OFF'}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={srBusy}
                        onClick={() => void runSourceRecent()}
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
                      >
                        {srBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Check last 3 days &amp; auto upload
                      </button>
                      {srAutoInfo?.next && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          Next run: {srAutoInfo.next}
                        </span>
                      )}
                    </div>
                    {srAutoInfo?.last && (
                      <p className="text-[11px] text-[var(--text-muted)]">Last: {srAutoInfo.last}</p>
                    )}
                    {srLog && (
                      <pre className="text-xs whitespace-pre-wrap text-[#f3d48a] bg-[#f5b50a]/10 border border-[#f5b50a]/30 rounded-xl px-3 py-2 max-h-60 overflow-auto">
                        {srLog}
                      </pre>
                    )}
                  </section>

                  {/* Maintenance Tools */}
                  <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
                    <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-[#00b7ba]" />
                      Maintenance
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={Boolean(maintBusy)}
                        onClick={() => void runOscarBulk()}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] disabled:opacity-50 cursor-pointer"
                      >
                        {maintBusy === 'oscar' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Check Oscar winners
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(maintBusy)}
                        onClick={() => void checkNoLinks()}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] disabled:opacity-50 cursor-pointer"
                      >
                        {maintBusy === 'nolinks' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Scan items without links
                      </button>
                      {noLinksPreview && noLinksPreview.count > 0 && (
                        <button
                          type="button"
                          disabled={Boolean(maintBusy)}
                          onClick={() => void deleteNoLinks()}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#ff5a5a] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {maintBusy === 'nolinks_del' && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          Permanently delete {noLinksPreview.count}
                        </button>
                      )}
                    </div>
                    {maintLog && (
                      <p className="text-xs text-[var(--text-muted)]">{maintLog}</p>
                    )}
                    {noLinksPreview && noLinksPreview.examples.length > 0 && (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Examples: {noLinksPreview.examples.join(', ')}
                      </p>
                    )}
                  </section>

                  {/* Recently Added */}
                  <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-2">
                    <h3 className="text-sm font-bold text-[var(--text-primary)] pb-1">
                      Recently added
                    </h3>
                    {stats.recent.length > 0 ? (
                      stats.recent.map((it) => (
                        <CcItemRow
                          key={it.id}
                          item={it}
                          canPub={config.canPub}
                          busy={busyRowId === it.id}
                          onToggleFlag={handleToggleFlag}
                          onToggleStatus={handleToggleStatus}
                          onEdit={(item) => openEditor(item.id, item.type)}
                          onView={handleViewInApp}
                          onTrash={handleTrash}
                        />
                      ))
                    ) : (
                      <p className="py-10 text-center text-sm text-[var(--text-muted)]">
                        Nothing yet. Start with Import.
                      </p>
                    )}
                  </section>
                </>
              )
            )}
          </div>
        )}

        {/* IMPORT */}
        {section === 'import' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">Import</h1>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
                  Search by title or paste IMDb / TMDB IDs and links.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={impAnime}
                    onChange={(e) => setImpAnime(e.target.checked)}
                    className="w-4 h-4 accent-[#00b7ba]"
                  />
                  Anime
                </label>
                <select
                  value={impStatus}
                  onChange={(e) => setImpStatus(e.target.value as 'publish' | 'draft')}
                  className="h-10 px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold focus:outline-none focus:border-[#00b7ba]"
                >
                  {config.canPub && (
                    <option value="publish" className="bg-[var(--bg-surface-1)]">
                      Publish right away
                    </option>
                  )}
                  <option value="draft" className="bg-[var(--bg-surface-1)]">
                    Save as draft
                  </option>
                </select>
              </div>
            </div>

            {/* Search by title */}
            <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">Search by title</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Add year like &ldquo;Inception (2010)&rdquo; for exact matches
                </p>
              </div>
              <form onSubmit={(e) => void handleImpSearch(e)} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  required
                  value={impQuery}
                  onChange={(e) => setImpQuery(e.target.value)}
                  placeholder="Movie or series name"
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-[#00b7ba]"
                />
                <select
                  value={impSrc}
                  onChange={(e) => setImpSrc(e.target.value as 'tmdb' | 'imdb')}
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-semibold focus:outline-none focus:border-[#00b7ba]"
                >
                  <option value="tmdb" className="bg-[var(--bg-surface-1)]">TMDB</option>
                  <option value="imdb" className="bg-[var(--bg-surface-1)]">IMDb</option>
                </select>
                <select
                  value={impType}
                  onChange={(e) => setImpType(e.target.value as CcContentType)}
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-semibold focus:outline-none focus:border-[#00b7ba]"
                >
                  <option value="movies" className="bg-[var(--bg-surface-1)]">Movie</option>
                  <option value="tvshows" className="bg-[var(--bg-surface-1)]">Series</option>
                </select>
                <button
                  type="submit"
                  disabled={impSearching}
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
                >
                  {impSearching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  Search
                </button>
              </form>

              {impResults && (
                impResults.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--text-muted)]">No results.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
                    {impResults.map((r) => {
                      const key = String(r.tmdb);
                      return (
                        <div
                          key={key}
                          className="rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] overflow-hidden flex flex-col"
                        >
                          <div className="aspect-[2/3] bg-[var(--bg-canvas)] overflow-hidden">
                            {r.poster ? (
                              <img
                                src={r.poster}
                                alt={r.title}
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div className="p-2.5 flex flex-col gap-2 flex-1">
                            <div>
                              <div className="text-xs font-semibold text-[var(--text-primary)] line-clamp-2">
                                {r.title}
                              </div>
                              {r.year && (
                                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                  {r.year}
                                </div>
                              )}
                            </div>
                            {r.have > 0 ? (
                              <button
                                type="button"
                                onClick={() => openEditor(r.have, impType)}
                                className="mt-auto w-full h-8 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
                              >
                                Imported — Edit
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={impBusyId === key}
                                onClick={() => void handleImportOne(r.tmdb)}
                                className="mt-auto w-full h-8 rounded-lg bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
                              >
                                {impBusyId === key ? 'Importing…' : 'Import'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </section>

            {/* Bulk Import */}
            <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">Bulk import</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  One IMDb ID, TMDB ID, or URL per line
                </p>
              </div>
              <textarea
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'tt4154796\nhttps://www.imdb.com/title/tt1375666/\nhttps://www.themoviedb.org/tv/92749\n299534'}
                className="w-full p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-mono focus:outline-none focus:border-[#00b7ba]"
              />
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs text-[var(--text-muted)]">Plain numbers are</span>
                <select
                  value={bulkType}
                  onChange={(e) => setBulkType(e.target.value as CcContentType)}
                  className="h-9 px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <option value="movies" className="bg-[var(--bg-surface-1)]">Movies</option>
                  <option value="tvshows" className="bg-[var(--bg-surface-1)]">Series</option>
                </select>
                <button
                  type="button"
                  disabled={bulkRunning}
                  onClick={() => void runBulkImport()}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Import all
                </button>
                {bulkRunning && (
                  <button
                    type="button"
                    onClick={() => {
                      bulkStopRef.current = true;
                    }}
                    className="h-9 px-3.5 rounded-xl border border-[var(--border-strong)] text-xs font-semibold cursor-pointer"
                  >
                    Stop
                  </button>
                )}
              </div>
              {(bulkRunning || bulkPct > 0) && (
                <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className="h-full bg-[#00b7ba] transition-all duration-300"
                    style={{ width: `${bulkPct}%` }}
                  />
                </div>
              )}
              {bulkLogs.length > 0 && (
                <div className="space-y-1.5 max-h-72 overflow-auto">
                  {bulkLogs.map((l, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-2 rounded-lg bg-[var(--bg-surface-2)] text-xs flex items-center justify-between gap-2 border-l-2 ${
                        l.kind === 'ok'
                          ? 'border-[#1fb57a]'
                          : l.kind === 'sk'
                            ? 'border-[#e0a019]'
                            : 'border-[#ff6b6b]'
                      }`}
                    >
                      <span className="truncate">{l.text}</span>
                      {l.editId && (
                        <button
                          type="button"
                          onClick={() => openEditor(l.editId!, bulkType)}
                          className="text-[#00b7ba] font-semibold shrink-0 hover:underline cursor-pointer"
                        >
                          {l.editLabel || 'Edit'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* LIST (MOVIES / SERIES / ANIME) */}
        {(section === 'movies' || section === 'tvshows' || section === 'anime') && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  {section === 'anime' ? 'Anime' : section === 'tvshows' ? 'Series' : 'Movies'}
                </h1>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
                  {listData ? `${listData.total} total` : 'Loading…'}
                </p>
              </div>
              {section === 'anime' ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openEditor(0, 'tvshows', true)}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add series
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditor(0, 'movies', true)}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add movie
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openEditor(0, section === 'tvshows' ? 'tvshows' : 'movies', false)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add {section === 'tvshows' ? 'series' : 'movie'}
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 flex-wrap">
              <input
                type="search"
                value={listSearch}
                onChange={(e) => {
                  setListSearch(e.target.value);
                  setListPage(1);
                }}
                placeholder="Search titles…"
                className="flex-1 min-w-[180px] min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-[#00b7ba]"
              />
              {section === 'anime' && (
                <select
                  value={listSub}
                  onChange={(e) => {
                    setListSub(e.target.value);
                    setListPage(1);
                  }}
                  className="min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <option value="" className="bg-[var(--bg-surface-1)]">Series + movies</option>
                  <option value="series" className="bg-[var(--bg-surface-1)]">Series only</option>
                  <option value="movies" className="bg-[var(--bg-surface-1)]">Movies only</option>
                </select>
              )}
              <select
                value={listStatus}
                onChange={(e) => {
                  setListStatus(e.target.value);
                  setListPage(1);
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs font-semibold"
              >
                <option value="" className="bg-[var(--bg-surface-1)]">All statuses</option>
                <option value="publish" className="bg-[var(--bg-surface-1)]">Published</option>
                <option value="draft" className="bg-[var(--bg-surface-1)]">Drafts</option>
              </select>
              <select
                value={listFlag}
                onChange={(e) => {
                  setListFlag(e.target.value);
                  setListPage(1);
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs font-semibold"
              >
                <option value="" className="bg-[var(--bg-surface-1)]">Any flag</option>
                <option value="slider" className="bg-[var(--bg-surface-1)]">In slider</option>
                <option value="featured" className="bg-[var(--bg-surface-1)]">Featured</option>
                <option value="pinned" className="bg-[var(--bg-surface-1)]">Pinned</option>
              </select>
            </div>

            <section className="px-4 py-2 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)]">
              {listLoading ? (
                <div className="flex items-center justify-center py-16">
                  <Loader2 className="w-6 h-6 animate-spin text-[#00b7ba]" />
                </div>
              ) : listData && listData.items.length > 0 ? (
                listData.items.map((it) => (
                  <CcItemRow
                    key={it.id}
                    item={it}
                    canPub={config.canPub}
                    busy={busyRowId === it.id}
                    onToggleFlag={handleToggleFlag}
                    onToggleStatus={handleToggleStatus}
                    onEdit={(item) => openEditor(item.id, item.type)}
                    onView={handleViewInApp}
                    onTrash={handleTrash}
                  />
                ))
              ) : (
                <p className="py-12 text-center text-sm text-[var(--text-muted)]">Nothing found.</p>
              )}
            </section>

            {listData && listData.pages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={listPage <= 1}
                  onClick={() => setListPage((p) => Math.max(1, p - 1))}
                  className="h-9 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  Page {listPage} of {listData.pages}
                </span>
                <button
                  type="button"
                  disabled={listPage >= listData.pages}
                  onClick={() => setListPage((p) => p + 1)}
                  className="h-9 px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}

        {/* EDITOR */}
        {section === 'edit' && (
          <CcEditorView
            token={authToken}
            config={config}
            itemId={editId}
            initialType={editType}
            initialAnime={editAnime}
            onBack={(t) => switchSection(t)}
            onOpenId={(id) => {
              setEditId(id);
              setSection('edit');
            }}
            onPreviewItem={(id, type, title, poster) =>
              onOpenItem({
                id,
                type,
                anime: false,
                title,
                poster,
                year: '',
                rating: '',
                quality: '',
                language: '',
                soon: false,
                date: '',
              })
            }
            onToast={showToast}
            onSessionExpired={handleSessionExpired}
          />
        )}

        {/* SETTINGS */}
        {section === 'settings' && config.canOpts && (
          <CcSettingsView
            token={authToken}
            onHasKeyChange={(hasKey) =>
              setConfig((prev) => (prev ? { ...prev, hasKey } : prev))
            }
            onToast={showToast}
            onSessionExpired={handleSessionExpired}
          />
        )}
      </div>

      {toast && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 bottom-20 lg:bottom-8 z-50 px-5 py-2.5 rounded-full text-xs font-semibold shadow-2xl border max-w-[90vw] truncate ${
            toast.err
              ? 'bg-[#2a1517] border-[#ff6b6b] text-[#ffb3b3]'
              : 'bg-[var(--bg-surface-2)] border-[var(--border-strong)] text-[var(--text-primary)]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
};
