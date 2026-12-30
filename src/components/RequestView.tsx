import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Loader2,
  Mail,
  Play,
} from 'lucide-react';
import { openInAppViewer } from '../lib/downloads.ts';
import {
  checkMovieRequestStatus,
  resolveRequestUrlToCard,
  submitMovieRequest,
  type RequestMediaKind,
} from '../lib/request.ts';
import type { CardItem, ConfigResponse } from '../types/imwbd.ts';

interface RequestFormCardProps {
  compact?: boolean;
  initialQuery?: string;
  onOpenCard: (item: CardItem) => void;
}

type RequestState =
  | { phase: 'idle' }
  | { phase: 'submitting' }
  | { phase: 'polling'; message: string }
  | { phase: 'exists'; title: string; url: string; kind: RequestMediaKind }
  | { phase: 'done'; title: string; url: string; kind: RequestMediaKind }
  | { phase: 'failed'; message: string }
  | { phase: 'timeout'; message: string };

export const RequestFormCard: React.FC<RequestFormCardProps> = ({
  compact = false,
  initialQuery = '',
  onOpenCard,
}) => {
  const [title, setTitle] = useState(initialQuery);
  const [kind, setKind] = useState<RequestMediaKind>('movies');
  const [state, setState] = useState<RequestState>({ phase: 'idle' });
  const [openingResult, setOpeningResult] = useState(false);

  const mountedAtRef = useRef<number>(Date.now());
  const pollTimerRef = useRef<number | null>(null);
  const triesRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);

  useEffect(() => {
    if (compact && initialQuery) {
      setTitle(initialQuery);
    }
  }, [compact, initialQuery]);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const clearPollTimer = () => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const pollStatus = (id: number, token: string, requestedTitle: string, requestedKind: RequestMediaKind) => {
    clearPollTimer();
    const delay = triesRef.current === 0 ? 4000 : 15000;
    pollTimerRef.current = window.setTimeout(async () => {
      if (cancelledRef.current) return;
      triesRef.current += 1;
      try {
        const res = await checkMovieRequestStatus({ id, token });
        if (cancelledRef.current) return;

        if (res.state === 'done' && res.url) {
          setState({ phase: 'done', title: requestedTitle, url: res.url, kind: requestedKind });
          return;
        }
        if (res.state === 'failed') {
          setState({
            phase: 'failed',
            message: res.msg || 'Sorry, we could not find this one.',
          });
          return;
        }
        if (triesRef.current > 80) {
          setState({
            phase: 'timeout',
            message: 'Still working on it. Please check back in a few minutes.',
          });
          return;
        }
        setState({
          phase: 'polling',
          message: res.msg || 'Working on it… this usually takes a few minutes.',
        });
        pollStatus(id, token, requestedTitle, requestedKind);
      } catch {
        if (cancelledRef.current) return;
        if (triesRef.current > 80) {
          setState({
            phase: 'timeout',
            message: 'Still working on it. Please check back in a few minutes.',
          });
          return;
        }
        pollStatus(id, token, requestedTitle, requestedKind);
      }
    }, delay);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setState({ phase: 'failed', message: 'Please type the name of the movie or series.' });
      return;
    }

    clearPollTimer();
    triesRef.current = 0;
    setState({ phase: 'submitting' });

    // Respect the theme's 1.5s anti-bot submission timing check
    const elapsed = Date.now() - mountedAtRef.current;
    if (elapsed < 1600) {
      await new Promise((r) => window.setTimeout(r, 1600 - elapsed));
    }
    if (cancelledRef.current) return;

    try {
      const res = await submitMovieRequest({
        title: cleanTitle,
        kind,
        ts: mountedAtRef.current,
      });
      if (cancelledRef.current) return;

      if (res.state === 'exists' && res.url) {
        setState({
          phase: 'exists',
          title: res.title || cleanTitle,
          url: res.url,
          kind,
        });
        return;
      }

      if (res.id && res.t) {
        setState({
          phase: 'polling',
          message: res.msg || 'Request received! We are adding it now — usually within 5 minutes.',
        });
        pollStatus(res.id, res.t, cleanTitle, kind);
        return;
      }

      setState({
        phase: 'failed',
        message: res.msg || 'Error, please try again.',
      });
    } catch (err) {
      if (cancelledRef.current) return;
      setState({
        phase: 'failed',
        message: err instanceof Error ? err.message : 'Network error, please try again.',
      });
    }
  };

  const handleOpenReady = async (url: string, itemTitle: string, itemKind: RequestMediaKind) => {
    setOpeningResult(true);
    try {
      const card = await resolveRequestUrlToCard(url, itemTitle, itemKind);
      if (card) {
        onOpenCard(card);
        return;
      }
      await openInAppViewer(url, itemTitle);
    } catch {
      await openInAppViewer(url, itemTitle);
    } finally {
      if (!cancelledRef.current) {
        setOpeningResult(false);
      }
    }
  };

  const isBusy = state.phase === 'submitting' || state.phase === 'polling';

  return (
    <form
      onSubmit={handleSubmit}
      className={`relative overflow-hidden rounded-3xl border border-[#00b7ba]/25 bg-gradient-to-b from-[#0b2a2f]/80 via-[var(--bg-surface-1)] to-[var(--bg-surface-1)] shadow-xl ${
        compact ? 'p-5 sm:p-6 max-w-2xl mx-auto' : 'p-6 sm:p-9 max-w-xl mx-auto'
      }`}
    >
      {/* Subtle top teal glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-72 h-40 rounded-full bg-[#00b7ba]/20 blur-3xl"
      />

      <div className="relative flex flex-col items-center text-center space-y-3">
        <div
          className={`rounded-full bg-[#00b7ba]/15 border border-[#00b7ba]/35 flex items-center justify-center text-[#00b7ba] shadow-inner ${
            compact ? 'w-12 h-12' : 'w-16 h-16'
          }`}
        >
          <Clapperboard className={compact ? 'w-5 h-5' : 'w-7 h-7'} />
        </div>

        <div className="space-y-1">
          <h2
            className={`font-bold text-[var(--text-primary)] tracking-tight ${
              compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-[26px]'
            }`}
          >
            {compact ? 'Not found? Request it' : 'Request a movie or series'}
          </h2>
          <p className="text-sm font-semibold text-[#00b7ba]">
            পছন্দের মুভি বা সিরিজ রিকুয়েস্ট করুন
          </p>
        </div>

        <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md leading-relaxed">
          We will add it for you, usually within 5 minutes. Stay on this page to see when it is ready.
        </p>

        <div className="w-full pt-2 space-y-3">
          <input
            type="text"
            value={title}
            maxLength={120}
            required
            disabled={state.phase === 'submitting'}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Name (and year) or IMDb link — e.g. Inception 2010"
            className="w-full min-h-[48px] px-4 rounded-2xl bg-[var(--bg-canvas)]/90 border border-[var(--border-strong)] text-sm sm:text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba] transition-colors disabled:opacity-60"
          />

          <div className="grid grid-cols-2 gap-3">
            <select
              value={kind}
              disabled={state.phase === 'submitting'}
              onChange={(e) => setKind(e.target.value === 'tvshows' ? 'tvshows' : 'movies')}
              aria-label="Content type"
              className="w-full min-h-[48px] px-3.5 rounded-2xl bg-[var(--bg-canvas)]/90 border border-[var(--border-strong)] text-sm font-medium text-[var(--text-primary)] focus:outline-none focus:border-[#00b7ba] transition-colors disabled:opacity-60 cursor-pointer"
            >
              <option value="movies">Movie</option>
              <option value="tvshows">Series / Anime</option>
            </select>

            <button
              type="submit"
              disabled={isBusy || title.trim().length < 2}
              className="w-full min-h-[48px] px-5 rounded-2xl bg-[#00b7ba] hover:bg-[#14cbd0] text-[#04171a] text-sm sm:text-base font-bold transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 shadow-lg shadow-[#00b7ba]/20"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Working…</span>
                </>
              ) : (
                <span>Request</span>
              )}
            </button>
          </div>
        </div>

        {/* Live status area */}
        {state.phase !== 'idle' && (
          <div
            aria-live="polite"
            className="w-full pt-2"
          >
            {state.phase === 'submitting' && (
              <div className="p-3.5 rounded-2xl bg-[var(--bg-canvas)]/80 border border-[var(--border-subtle)] flex items-center justify-center gap-2.5 text-xs sm:text-sm text-[var(--text-primary)]">
                <Loader2 className="w-4 h-4 text-[#00b7ba] animate-spin shrink-0" />
                <span>Sending request…</span>
              </div>
            )}

            {state.phase === 'polling' && (
              <div className="p-4 rounded-2xl bg-[#00b7ba]/10 border border-[#00b7ba]/30 flex items-center justify-center gap-2.5 text-xs sm:text-sm text-[var(--text-primary)]">
                <Loader2 className="w-4 h-4 text-[#00b7ba] animate-spin shrink-0" />
                <span>{state.message}</span>
              </div>
            )}

            {state.phase === 'timeout' && (
              <div className="p-4 rounded-2xl bg-[var(--bg-canvas)]/80 border border-[var(--border-strong)] text-xs sm:text-sm text-[var(--text-muted)]">
                {state.message}
              </div>
            )}

            {state.phase === 'failed' && (
              <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center gap-2 text-xs sm:text-sm text-red-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{state.message}</span>
              </div>
            )}

            {(state.phase === 'exists' || state.phase === 'done') && (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-center gap-2 text-xs sm:text-sm font-medium text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {state.phase === 'exists'
                      ? `Already on the site: ${state.title}`
                      : `Ready: ${state.title}`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={openingResult}
                  onClick={() => handleOpenReady(state.url, state.title, state.kind)}
                  className="w-full min-h-[44px] px-5 rounded-xl bg-[#00b7ba] hover:bg-[#14cbd0] text-[#04171a] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {openingResult ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  <span>{state.phase === 'exists' ? 'Open it now' : 'Ready! Open it now'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </form>
  );
};

interface RequestViewProps {
  config: ConfigResponse | null;
  onSelect: (item: CardItem) => void;
}

export const RequestView: React.FC<RequestViewProps> = ({ config, onSelect }) => {
  const contactHref = `mailto:${(config?.footer_email || 'contact.us@imwbd.xyz').trim()}`;

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-2.5">
        <span className="w-1 h-7 rounded-full bg-[#00b7ba]" aria-hidden="true" />
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
          Request
        </h1>
      </div>

      <RequestFormCard onOpenCard={onSelect} />

      {contactHref && (
        <a
          href={contactHref}
          target={contactHref.startsWith('http') ? '_blank' : undefined}
          rel={contactHref.startsWith('http') ? 'noopener noreferrer' : undefined}
          className="w-full max-w-xl mx-auto min-h-[50px] px-6 rounded-2xl bg-[#00b7ba] hover:bg-[#14cbd0] text-[#04171a] text-sm sm:text-base font-bold flex items-center justify-center gap-2.5 shadow-lg shadow-[#00b7ba]/15 transition-colors"
        >
          <Mail className="w-5 h-5" />
          <span>Contact or Report Us</span>
        </a>
      )}
    </div>
  );
};
