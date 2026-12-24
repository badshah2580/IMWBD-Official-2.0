import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eye,
  Film,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ccAction, ccUploadPoster, CcApiError } from '../../lib/controlCenter.ts';
import type {
  CcConfig,
  CcContentType,
  CcItemDetail,
  CcLinkRow,
  CcPersonRow,
  CcServerRow,
  CcTerms,
} from '../../types/controlCenter.ts';

interface CcEditorViewProps {
  token: string | null;
  config: CcConfig;
  itemId: number;
  initialType: CcContentType;
  initialAnime?: boolean;
  onBack: (targetType: CcContentType) => void;
  onOpenId: (id: number) => void;
  onPreviewItem: (id: number, type: CcContentType, title: string, poster: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onSessionExpired: (msg: string) => void;
}

interface TagEditorProps {
  id: string;
  label: string;
  values: string[];
  suggestions: string[];
  onChange: (next: string[]) => void;
}

const TagEditor: React.FC<TagEditorProps> = ({ id, label, values, suggestions, onChange }) => {
  const [input, setInput] = useState('');

  const addValue = (raw: string) => {
    const clean = raw.trim().replace(/,$/, '');
    if (!clean) return;
    if (!values.some((v) => v.toLowerCase() === clean.toLowerCase())) {
      onChange([...values, clean]);
    }
    setInput('');
  };

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold text-[var(--text-muted)]">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 min-h-[42px] p-1.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] focus-within:border-[#00b7ba]">
        {values.map((val) => (
          <span
            key={val}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00b7ba]/15 text-[#00b7ba] text-xs font-semibold"
          >
            {val}
            <button
              type="button"
              aria-label={`Remove ${val}`}
              onClick={() => onChange(values.filter((v) => v !== val))}
              className="hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          list={`dl-${id}`}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addValue(input);
            } else if (e.key === 'Backspace' && !input && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (input.trim()) addValue(input);
          }}
          placeholder="Type and press Enter"
          className="flex-1 min-w-[120px] h-7 px-1.5 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
      </div>
      <datalist id={`dl-${id}`}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
};

export const CcEditorView: React.FC<CcEditorViewProps> = ({
  token,
  config,
  itemId,
  initialType,
  initialAnime = false,
  onBack,
  onOpenId,
  onPreviewItem,
  onToast,
  onSessionExpired,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [terms, setTerms] = useState<CcTerms>({ genres: [], collections: [] });
  const [draft, setDraft] = useState<CcItemDetail | null>(null);
  const [thumbIdPatch, setThumbIdPatch] = useState<number | null>(null);
  const [posterUrlPatch, setPosterUrlPatch] = useState('');
  const [posterPreview, setPosterPreview] = useState('');
  const [dirty, setDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fetchRef, setFetchRef] = useState('');
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [fetchLinksBusy, setFetchLinksBusy] = useState(false);
  const [fetchLinksStatus, setFetchLinksStatus] = useState('');
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [existingMatch, setExistingMatch] = useState<{ id: number; title: string } | null>(null);

  const handleErr = (err: unknown) => {
    const msg = err instanceof Error ? err.message : 'Operation failed.';
    if (err instanceof Error && err.name === 'CcSessionExpiredError') {
      onSessionExpired(msg);
      return;
    }
    onToast(msg, true);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setDirty(false);
    setThumbIdPatch(null);
    setPosterUrlPatch('');
    setConfirmTrash(false);
    setExistingMatch(null);
    setFetchLinksStatus('');

    const loadTerms = ccAction<CcTerms>(token, 'terms').catch(() => ({
      genres: [],
      collections: [],
    }));
    const loadItem =
      itemId > 0
        ? ccAction<CcItemDetail>(token, 'get', { id: itemId })
        : Promise.resolve<CcItemDetail>({
            id: 0,
            type: initialType,
            status: 'draft',
            link: '',
            title: '',
            content: '',
            thumb: '',
            thumb_id: 0,
            meta: {},
            slider: false,
            featured: false,
            pinned: false,
            servers: [],
            links: [],
            people: [],
            genres: initialAnime ? ['Anime'] : [],
            cats: [],
          });

    Promise.all([loadItem, loadTerms])
      .then(([item, tr]) => {
        if (!active) return;
        setDraft(item);
        setTerms(tr);
        setPosterPreview(item.thumb || '');
        setFetchRef(item.meta?.imdb_id || item.meta?.tmdb_id || '');
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Failed to load item.';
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
  }, [token, itemId, initialType, initialAnime]);

  const updateDraft = (patch: Partial<CcItemDetail>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  };

  const updateMeta = (key: string, value: string) => {
    setDraft((prev) => (prev ? { ...prev, meta: { ...prev.meta, [key]: value } } : prev));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!draft) return;
    if (!draft.title.trim()) {
      onToast('Title is required.', true);
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        id: draft.id,
        type: draft.type,
        title: draft.title.trim(),
        content: draft.content,
        status: draft.status,
        slider: draft.slider,
        featured: draft.featured,
        pinned: Boolean(draft.pinned),
        meta: draft.meta,
        genres: draft.genres,
        cats: draft.cats,
        servers: draft.servers,
        links: draft.links,
        people: draft.people,
      };
      if (thumbIdPatch !== null) payload.thumb_id = thumbIdPatch;
      if (posterUrlPatch) payload.poster_url = posterUrlPatch;

      const res = await ccAction<{ id: number; warn?: string }>(token, 'save', payload);
      setDirty(false);
      onToast(res.warn ? `Saved, poster warning: ${res.warn}` : 'Saved successfully');
      if (draft.id === 0 && res.id) {
        onOpenId(res.id);
      } else {
        setThumbIdPatch(null);
        setPosterUrlPatch('');
      }
    } catch (err) {
      handleErr(err);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleUploadPoster = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const r = await ccUploadPoster(token, file);
      setThumbIdPatch(r.id);
      setPosterUrlPatch('');
      setPosterPreview(r.url);
      setDirty(true);
      onToast('Poster uploaded — press Save to apply');
    } catch (err) {
      handleErr(err);
    } finally {
      setUploading(false);
    }
  };

  const handleFetchMeta = async () => {
    if (!draft) return;
    const ref = fetchRef.trim();
    if (!ref) {
      onToast('Enter an IMDb ID, TMDB ID/URL, or title.', true);
      return;
    }
    if (!config.hasKey) {
      onToast('Add your TMDB API key in Control Center Settings first.', true);
      return;
    }
    setFetchingMeta(true);
    setExistingMatch(null);
    try {
      if (draft.id > 0) {
        await ccAction(token, 'fetch', { id: draft.id, ref });
        onToast('Updated details from TMDB');
        onOpenId(draft.id);
      } else {
        const created = await ccAction<{ id: number }>(token, 'import', {
          ref,
          type: draft.type,
          status: 'draft',
        });
        onToast('Fetched from TMDB');
        onOpenId(created.id);
      }
    } catch (err) {
      if (err instanceof CcApiError && err.data?.existing) {
        setExistingMatch(err.data.existing);
      } else {
        handleErr(err);
      }
    } finally {
      setFetchingMeta(false);
    }
  };

  const handleFetchLinks = async () => {
    if (!draft || draft.id === 0) {
      onToast('Save this item first, then fetch links.', true);
      return;
    }
    setFetchLinksBusy(true);
    setFetchLinksStatus('Searching source site for download links…');
    try {
      const r = await ccAction<{ count: number; episodes: number }>(token, 'fetch_links', {
        id: draft.id,
      });
      if (r.episodes > 0) {
        setFetchLinksStatus(`Series detected: ${r.episodes} episodes found, fetching…`);
        let done = false;
        while (!done) {
          const step = await ccAction<{ i: number; total: number; miss: number; done: boolean }>(
            token,
            'fetch_links_step',
            { id: draft.id },
          );
          setFetchLinksStatus(
            `Episodes ${step.i} / ${step.total}${step.miss ? ` (${step.miss} without links)` : ''}`,
          );
          done = step.done;
        }
        onToast('Episode links fetched');
      } else {
        onToast(`${r.count} links fetched`);
        setFetchLinksStatus(`${r.count} links added.`);
      }
      const refreshed = await ccAction<CcItemDetail>(token, 'get', { id: draft.id });
      setDraft(refreshed);
      setDirty(false);
    } catch (err) {
      setFetchLinksStatus(err instanceof Error ? err.message : 'Could not fetch links.');
      handleErr(err);
    } finally {
      setFetchLinksBusy(false);
    }
  };

  const handleTrash = async () => {
    if (!draft || !draft.id) return;
    try {
      await ccAction(token, 'trash', { id: draft.id });
      onToast('Moved to trash');
      onBack(draft.type);
    } catch (err) {
      handleErr(err);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-[var(--text-muted)]">
        <Loader2 className="w-6 h-6 animate-spin text-[#00b7ba]" />
      </div>
    );
  }

  if (error || !draft) {
    return (
      <div className="p-6 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-3">
        <p className="text-sm text-[var(--gold)]">{error || 'Item not found.'}</p>
        <button
          type="button"
          onClick={() => onBack(initialType)}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to list
        </button>
      </div>
    );
  }

  const isAnime = [...draft.genres, ...draft.cats].some((x) => x.toLowerCase() === 'anime');
  const typeLabel = draft.type === 'tvshows' ? 'series' : 'movie';

  const setLinkRow = (idx: number, field: keyof CcLinkRow, val: string) => {
    const next = [...draft.links];
    next[idx] = { ...next[idx], [field]: val };
    updateDraft({ links: next });
  };

  const setServerRow = (idx: number, field: keyof CcServerRow, val: string) => {
    const next = [...draft.servers];
    next[idx] = { ...next[idx], [field]: val };
    updateDraft({ servers: next });
  };

  const setPersonRow = (idx: number, field: keyof CcPersonRow, val: string) => {
    const next = [...draft.people];
    next[idx] = { ...next[idx], [field]: val };
    updateDraft({ people: next });
  };

  return (
    <div className="space-y-5 pb-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {draft.id ? `Edit ${typeLabel}` : `New ${typeLabel}`}
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-[var(--text-muted)]">
            {draft.id ? (
              <>
                <span
                  className={`font-semibold ${
                    draft.status === 'publish' ? 'text-[#5be0a8]' : 'text-[#f3c35c]'
                  }`}
                >
                  {draft.status === 'publish' ? 'Published' : 'Draft'}
                </span>
                <button
                  type="button"
                  onClick={() => onPreviewItem(draft.id, draft.type, draft.title, posterPreview)}
                  className="inline-flex items-center gap-1 text-[#00b7ba] hover:underline cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Open in app
                </button>
              </>
            ) : (
              <span>Fill details manually or fetch everything from TMDB first.</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onBack(draft.type)}
          className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-transparent text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to list
        </button>
      </div>

      {/* TMDB / IMDb quick fetch */}
      <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#00b7ba]" />
            Fetch from TMDB / IMDb
          </h3>
          <span className="text-xs text-[var(--text-muted)]">
            Fills metadata, poster, cast, trailer &amp; screenshots — servers and links stay intact
          </span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={fetchRef}
            onChange={(e) => setFetchRef(e.target.value)}
            placeholder="tt1375666, TMDB ID / URL, or title"
            className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
          />
          <button
            type="button"
            disabled={fetchingMeta}
            onClick={handleFetchMeta}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer shrink-0"
          >
            {fetchingMeta ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Fetch and fill
          </button>
        </div>
        {existingMatch && (
          <div className="p-3 rounded-xl bg-[#f5b50a]/10 border border-[#f5b50a]/30 flex flex-wrap items-center justify-between gap-2 text-xs text-[#f3d48a]">
            <span>Already imported as &ldquo;{existingMatch.title}&rdquo;.</span>
            <button
              type="button"
              onClick={() => onOpenId(existingMatch.id)}
              className="px-3 py-1.5 rounded-lg bg-[#00b7ba] text-[#04171a] font-semibold cursor-pointer"
            >
              Open existing
            </button>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
        {/* Left Poster Column */}
        <aside className="lg:sticky lg:top-20 grid grid-cols-[130px_1fr] lg:grid-cols-1 gap-3 items-start">
          <div className="aspect-[2/3] rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center text-[var(--text-muted)]">
            {uploading ? (
              <Loader2 className="w-6 h-6 animate-spin text-[#00b7ba]" />
            ) : posterPreview ? (
              <img src={posterPreview} alt="Poster preview" className="w-full h-full object-cover" />
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-xs">
                <Film className="w-6 h-6" />
                <span>No poster</span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {config.canUp && (
              <label className="inline-flex items-center justify-center gap-2 min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload poster
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => void handleUploadPoster(e.target.files?.[0])}
                />
              </label>
            )}
            <input
              type="url"
              value={posterUrlPatch}
              onChange={(e) => {
                const u = e.target.value;
                setPosterUrlPatch(u);
                if (/^https?:\/\//i.test(u.trim())) {
                  setThumbIdPatch(null);
                  setPosterPreview(u.trim());
                  setDirty(true);
                }
              }}
              placeholder="or paste poster URL"
              className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
            />
            {posterPreview && (
              <button
                type="button"
                onClick={() => {
                  setThumbIdPatch(-1);
                  setPosterUrlPatch('');
                  setPosterPreview('');
                  setDirty(true);
                }}
                className="min-h-[34px] px-3 rounded-xl border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)] hover:text-[#ff6b6b] cursor-pointer"
              >
                Remove poster
              </button>
            )}
          </div>
        </aside>

        {/* Main Editor Cards */}
        <div className="space-y-4 min-w-0">
          {/* Basics */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Basics</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block sm:col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Title</span>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => updateDraft({ title: e.target.value })}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#00b7ba]"
                />
              </label>

              <label className="block sm:col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Description</span>
                <textarea
                  rows={4}
                  value={draft.content}
                  onChange={(e) => updateDraft({ content: e.target.value })}
                  className="w-full p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#00b7ba]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Status</span>
                <select
                  value={draft.status === 'publish' ? 'publish' : 'draft'}
                  onChange={(e) => updateDraft({ status: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#00b7ba]"
                >
                  {config.canPub && (
                    <option value="publish" className="bg-[var(--bg-surface-1)]">
                      Published
                    </option>
                  )}
                  <option value="draft" className="bg-[var(--bg-surface-1)]">
                    Draft
                  </option>
                </select>
              </label>

              <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.slider}
                    onChange={(e) => updateDraft({ slider: e.target.checked })}
                    className="w-4 h-4 accent-[#00b7ba]"
                  />
                  In slider
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.featured}
                    onChange={(e) => updateDraft({ featured: e.target.checked })}
                    className="w-4 h-4 accent-[#00b7ba]"
                  />
                  Featured
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.pinned)}
                    onChange={(e) => updateDraft({ pinned: e.target.checked })}
                    className="w-4 h-4 accent-[#00b7ba]"
                  />
                  Pinned
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isAnime}
                    onChange={(e) => {
                      if (e.target.checked) {
                        if (!draft.genres.some((g) => g.toLowerCase() === 'anime')) {
                          updateDraft({ genres: [...draft.genres, 'Anime'] });
                        }
                      } else {
                        updateDraft({
                          genres: draft.genres.filter((g) => g.toLowerCase() !== 'anime'),
                          cats: draft.cats.filter((c) => c.toLowerCase() !== 'anime'),
                        });
                      }
                    }}
                    className="w-4 h-4 accent-[#00b7ba]"
                  />
                  Anime
                </label>
              </div>
            </div>
          </section>

          {/* Details */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {(
                [
                  ['quality', 'Quality badge', 'Dual Audio ORG'],
                  ['rating', 'Rating', '7.8'],
                  ['year', 'Year', '2026'],
                  ['runtime', 'Runtime (min)', '148'],
                  ['language', 'Language', 'Hindi, English'],
                  ['original', 'Original title', ''],
                  ['director', draft.type === 'tvshows' ? 'Creator' : 'Director', ''],
                  ['imdb_id', 'IMDb ID', 'tt1375666'],
                  ['tmdb_id', 'TMDB ID', ''],
                ] as const
              ).map(([key, label, ph]) => (
                <label key={key} className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">{label}</span>
                  <input
                    type="text"
                    value={draft.meta[key] || ''}
                    onChange={(e) => updateMeta(key, e.target.value)}
                    placeholder={ph}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2 xl:col-span-3 space-y-1.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  Cast (names, comma separated)
                </span>
                <input
                  type="text"
                  value={draft.meta.cast || ''}
                  onChange={(e) => updateMeta('cast', e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[#00b7ba]"
                />
              </label>
            </div>
          </section>

          {/* Genres & Categories */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Genres and categories</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TagEditor
                id="cc-genres"
                label="Genres"
                values={draft.genres}
                suggestions={terms.genres}
                onChange={(genres) => updateDraft({ genres })}
              />
              <TagEditor
                id="cc-cats"
                label="Categories"
                values={draft.cats}
                suggestions={terms.collections}
                onChange={(cats) => updateDraft({ cats })}
              />
            </div>
          </section>

          {/* Download Links */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Download links</h3>
              <button
                type="button"
                disabled={fetchLinksBusy}
                onClick={handleFetchLinks}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
              >
                {fetchLinksBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Fetch links from source
              </button>
            </div>
            {fetchLinksStatus && (
              <p className="text-xs text-[#f3d48a] bg-[#f5b50a]/10 border border-[#f5b50a]/30 rounded-xl px-3 py-2">
                {fetchLinksStatus}
              </p>
            )}
            <div className="space-y-2">
              {draft.links.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_0.7fr_0.7fr_0.6fr_34px] gap-2 p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] items-center"
                >
                  <input
                    value={row.label || ''}
                    onChange={(e) => setLinkRow(idx, 'label', e.target.value)}
                    placeholder="Link name"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.url || ''}
                    onChange={(e) => setLinkRow(idx, 'url', e.target.value)}
                    placeholder="https://..."
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.quality || ''}
                    onChange={(e) => setLinkRow(idx, 'quality', e.target.value)}
                    placeholder="Quality"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.lang || ''}
                    onChange={(e) => setLinkRow(idx, 'lang', e.target.value)}
                    placeholder="Language"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.size || ''}
                    onChange={(e) => setLinkRow(idx, 'size', e.target.value)}
                    placeholder="Size"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <button
                    type="button"
                    aria-label="Remove link row"
                    onClick={() => updateDraft({ links: draft.links.filter((_, i) => i !== idx) })}
                    className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[#ff6b6b] cursor-pointer justify-self-end"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                updateDraft({
                  links: [...draft.links, { label: '', url: '', quality: '', lang: '', size: '' }],
                })
              }
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add link row
            </button>
          </section>

          {/* Player Servers */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Player servers</h3>
            <div className="space-y-2">
              {draft.servers.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-[0.8fr_2fr_34px] gap-2 p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] items-center"
                >
                  <input
                    value={row.name || ''}
                    onChange={(e) => setServerRow(idx, 'name', e.target.value)}
                    placeholder="Server name"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.url || ''}
                    onChange={(e) => setServerRow(idx, 'url', e.target.value)}
                    placeholder="Embed URL (https://...)"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <button
                    type="button"
                    aria-label="Remove server row"
                    onClick={() => updateDraft({ servers: draft.servers.filter((_, i) => i !== idx) })}
                    className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[#ff6b6b] cursor-pointer justify-self-end"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => updateDraft({ servers: [...draft.servers, { name: '', url: '' }] })}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add server row
            </button>
          </section>

          {/* Media */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3.5">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Media</h3>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                Trailer (YouTube link)
              </span>
              <input
                type="url"
                value={draft.meta.trailer || ''}
                onChange={(e) => updateMeta('trailer', e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                Backdrop image URL
              </span>
              <input
                type="url"
                value={draft.meta.backdrop || ''}
                onChange={(e) => updateMeta('backdrop', e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                Screenshots (one URL per line)
              </span>
              <textarea
                rows={4}
                value={draft.meta.shots || ''}
                onChange={(e) => updateMeta('shots', e.target.value)}
                className="w-full p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
              />
            </label>
          </section>

          {/* People */}
          <section className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] space-y-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Cast and director with photos
            </h3>
            <div className="space-y-2">
              {draft.people.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1.4fr_0.8fr_34px] gap-2 p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] items-center"
                >
                  <input
                    value={row.name || ''}
                    onChange={(e) => setPersonRow(idx, 'name', e.target.value)}
                    placeholder="Name"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.role || ''}
                    onChange={(e) => setPersonRow(idx, 'role', e.target.value)}
                    placeholder="Character / job"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.url || ''}
                    onChange={(e) => setPersonRow(idx, 'url', e.target.value)}
                    placeholder="Photo URL"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <input
                    value={row.grp || ''}
                    onChange={(e) => setPersonRow(idx, 'grp', e.target.value)}
                    placeholder="Director or Cast"
                    className="h-9 px-2.5 rounded-lg bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[#00b7ba]"
                  />
                  <button
                    type="button"
                    aria-label="Remove person row"
                    onClick={() => updateDraft({ people: draft.people.filter((_, i) => i !== idx) })}
                    className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[#ff6b6b] cursor-pointer justify-self-end"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                updateDraft({
                  people: [...draft.people, { name: '', role: '', url: '', grp: 'Cast' }],
                })
              }
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold hover:border-[#00b7ba] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add person row
            </button>
          </section>
        </div>
      </div>

      {/* Sticky Save Bar */}
      <div className="sticky bottom-2 z-20 p-3 rounded-2xl bg-[var(--bg-surface-1)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-[var(--text-muted)] pl-1">
          {dirty ? 'Unsaved changes' : draft.id ? 'All changes saved' : 'Not saved yet'}
        </span>
        <div className="flex items-center gap-2">
          {draft.id > 0 &&
            (confirmTrash ? (
              <>
                <button
                  type="button"
                  onClick={handleTrash}
                  className="h-10 px-3.5 rounded-xl bg-[#ff5a5a] text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Trash
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmTrash(false)}
                  className="h-10 px-3 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-muted)] cursor-pointer"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-label="Move to trash"
                onClick={() => setConfirmTrash(true)}
                className="h-10 px-3 rounded-xl border border-[#ff6b6b]/40 text-[#ff6b6b] hover:bg-[#ff6b6b]/10 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ))}

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
};
