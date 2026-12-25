import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Download, ExternalLink, Loader2, X } from 'lucide-react';
import { isPlainImageUrl, sanitizeHttpUrl } from '../lib/appAds.ts';
import type { AppAdsConfig } from '../types/appAds.ts';

interface AppAdGateModalProps {
  mode: 'content' | 'download';
  title: string;
  config: AppAdsConfig;
  /** Used in content mode: modal waits for background detail preload before opening page */
  contentReady?: boolean;
  onComplete: () => void;
  onCancel: () => void;
}

type AdFrameSlot = 'interstitial' | 'step1' | 'step2' | 'step3';

const REMOTE_AD_FRAME_BASE = 'https://imwbd.zhlaundry.com/';

interface AdStep {
  key: string;
  label: string;
  heading: string;
  seconds: number;
  code: string;
  link: string;
  frameSlot: AdFrameSlot | null;
}

function normalizeAdCode(rawCode: string): string {
  return rawCode
    .replace(/((?:src|href|data-src|action)\s*=\s*["'])\/\//gi, '$1https://')
    .replace(/(["'])\/\/([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+\/)/g, '$1https://$2');
}

function buildAdDocument(rawCode: string, theme: 'dark' | 'light'): string {
  const safeCode = normalizeAdCode(rawCode);
  const textColor = theme === 'light' ? '#161b20' : '#e9edf0';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="${theme}" />
<meta name="referrer" content="strict-origin-when-cross-origin" />
<base href="https://imwbd.zhlaundry.com/" target="_blank" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    min-height: 100%;
    background: transparent;
    color: ${textColor};
    font-family: system-ui, -apple-system, sans-serif;
    overflow-x: hidden;
    overflow-y: auto;
  }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px;
  }
  .ad-wrap {
    width: 100%;
    max-width: 100%;
    text-align: center;
  }
  .ad-wrap > * {
    margin-left: auto;
    margin-right: auto;
  }
  img, iframe, video {
    max-width: 100%;
    border: 0;
  }
</style>
</head>
<body><div class="ad-wrap">${safeCode}</div></body>
</html>`;
}

interface ResolvedAd {
  code: string;
  link: string;
  frameSlot: AdFrameSlot | null;
}

function resolveFirstAd(cfg: AppAdsConfig): ResolvedAd {
  const candidates: Array<[AdFrameSlot, string, string]> = [
    ['interstitial', cfg.interstitialCode, cfg.interstitialLink],
    ['step1', cfg.step1Code, cfg.step1Link],
    ['step2', cfg.step2Code, cfg.step2Link],
    ['step3', cfg.step3Code, cfg.step3Link],
  ];
  for (const [slot, code, link] of candidates) {
    if (code.trim() || sanitizeHttpUrl(link)) {
      return { code: code.trim(), link: sanitizeHttpUrl(link), frameSlot: code.trim() ? slot : null };
    }
  }
  return { code: '', link: '', frameSlot: null };
}

function resolveStepAd(
  slot: AdFrameSlot,
  codeRaw: string,
  linkRaw: string,
  fallback: ResolvedAd,
): ResolvedAd {
  const code = codeRaw.trim();
  const link = sanitizeHttpUrl(linkRaw);
  if (code) return { code, link, frameSlot: slot };
  if (link) return { code: '', link, frameSlot: null };
  return fallback;
}

function buildSteps(mode: 'content' | 'download', cfg: AppAdsConfig): AdStep[] {
  const fallback = resolveFirstAd(cfg);
  const intro = resolveStepAd('interstitial', cfg.interstitialCode, cfg.interstitialLink, fallback);

  if (mode === 'content') {
    return [
      {
        key: 'content-intro',
        label: 'Sponsored',
        heading: 'Opening content in a moment',
        seconds: 8,
        code: intro.code,
        link: intro.link,
        frameSlot: intro.frameSlot,
      },
    ];
  }

  const s1 = resolveStepAd('step1', cfg.step1Code, cfg.step1Link, intro);
  const s2 = resolveStepAd('step2', cfg.step2Code, cfg.step2Link, intro);
  const s3 = resolveStepAd('step3', cfg.step3Code, cfg.step3Link, intro);

  return [
    {
      key: 'dl-intro',
      label: 'Sponsored',
      heading: 'Preparing your download',
      seconds: 8,
      code: intro.code,
      link: intro.link,
      frameSlot: intro.frameSlot,
    },
    {
      key: 'dl-step-1',
      label: 'Step 1 of 3',
      heading: 'Generating download link',
      seconds: 10,
      code: s1.code,
      link: s1.link,
      frameSlot: s1.frameSlot,
    },
    {
      key: 'dl-step-2',
      label: 'Step 2 of 3',
      heading: 'Verifying download mirror',
      seconds: 10,
      code: s2.code,
      link: s2.link,
      frameSlot: s2.frameSlot,
    },
    {
      key: 'dl-step-3',
      label: 'Step 3 of 3',
      heading: 'Almost ready to download',
      seconds: 10,
      code: s3.code,
      link: s3.link,
      frameSlot: s3.frameSlot,
    },
  ];
}

export const AppAdGateModal: React.FC<AppAdGateModalProps> = ({
  mode,
  title,
  config,
  contentReady = true,
  onComplete,
  onCancel,
}) => {
  const steps = useMemo(() => buildSteps(mode, config), [mode, config]);
  const [stepIndex, setStepIndex] = useState(0);
  const [remaining, setRemaining] = useState(steps[0]?.seconds ?? 8);
  const finishedRef = useRef(false);
  const pageScrollRef = useRef<HTMLDivElement | null>(null);

  const step = steps[stepIndex] || steps[0];
  const isLastStep = stepIndex >= steps.length - 1;
  const isDownloadStepPage = mode === 'download' && step.key !== 'dl-intro';
  const dlPageSteps = useMemo(
    () => steps.filter((s) => s.key !== 'dl-intro'),
    [steps],
  );
  const dlPageIndex = Math.max(
    0,
    dlPageSteps.findIndex((s) => s.key === step.key),
  );

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onCancel]);

  useEffect(() => {
    setRemaining(step.seconds);
    if (pageScrollRef.current) {
      pageScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [stepIndex, step.seconds]);

  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => {
      setRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);

  useEffect(() => {
    if (remaining > 0) return;
    if (mode === 'content') {
      if (!contentReady) return;
      if (!finishedRef.current) {
        finishedRef.current = true;
        onComplete();
      }
      return;
    }

    // Only auto-transition from the 8s intro into Page 1 of 3.
    // The 3 download pages NEVER auto-advance — user must tap Continue / Get Link.
    if (step.key === 'dl-intro') {
      const advanceTimer = window.setTimeout(() => {
        setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
      }, 350);
      return () => window.clearTimeout(advanceTimer);
    }
  }, [remaining, mode, contentReady, step.key, steps.length, onComplete]);

  const handleManualNext = () => {
    if (remaining > 0) return;
    if (isLastStep) {
      if (mode === 'content' && !contentReady) return;
      if (!finishedRef.current) {
        finishedRef.current = true;
        onComplete();
      }
    } else {
      setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
    }
  };

  const progressPct =
    step.seconds > 0 ? Math.min(100, Math.round(((step.seconds - remaining) / step.seconds) * 100)) : 100;
  const ringRadius = 22;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - progressPct / 100);

  const safeBannerLink = sanitizeHttpUrl(step.link);
  const hasCode = Boolean(step.code.trim());
  const isImage = hasCode && isPlainImageUrl(step.code);
  const isLinkOnly = !hasCode && Boolean(safeBannerLink);
  const theme: 'dark' | 'light' =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light'
      ? 'light'
      : 'dark';
  const remoteFrameUrl = useMemo(() => {
    if (!hasCode || isImage || !step.frameSlot || !config.updatedAt) return '';
    return `${REMOTE_AD_FRAME_BASE}?imwbd_ad_frame=${encodeURIComponent(step.frameSlot)}&_t=${config.updatedAt}`;
  }, [hasCode, isImage, step.frameSlot, config.updatedAt]);

  const isCrossOriginRemoteFrame = useMemo(() => {
    if (!remoteFrameUrl || typeof window === 'undefined') return false;
    try {
      return new URL(remoteFrameUrl).origin !== window.location.origin;
    } catch {
      return false;
    }
  }, [remoteFrameUrl]);

  const adSrcDoc = useMemo(
    () => (!hasCode || isImage || remoteFrameUrl ? '' : buildAdDocument(step.code, theme)),
    [hasCode, isImage, remoteFrameUrl, step.code, theme],
  );

  const adMediaNode = isImage ? (
    safeBannerLink ? (
      <a
        href={safeBannerLink}
        target="_blank"
        rel="noopener noreferrer"
        className="block w-full h-full flex items-center justify-center"
      >
        <img
          src={step.code}
          alt="Sponsored"
          referrerPolicy="no-referrer"
          className="max-w-full max-h-[360px] object-contain"
        />
      </a>
    ) : (
      <img
        src={step.code}
        alt="Sponsored"
        referrerPolicy="no-referrer"
        className="max-w-full max-h-[360px] object-contain"
      />
    )
  ) : isLinkOnly ? (
    <a
      href={safeBannerLink}
      target="_blank"
      rel="noopener noreferrer"
      className="w-full h-full min-h-[260px] sm:min-h-[300px] p-6 sm:p-8 flex flex-col items-center justify-center text-center gap-4 bg-gradient-to-b from-[var(--bg-surface-1)] to-[var(--bg-canvas)] hover:from-[var(--bg-surface-2)] transition-colors group"
    >
      <div className="w-14 h-14 rounded-2xl bg-[#00b7ba]/15 border border-[#00b7ba]/30 flex items-center justify-center text-[#00b7ba] group-hover:scale-105 transition-transform">
        <ExternalLink className="w-6 h-6" />
      </div>
      <div className="space-y-1.5 max-w-sm">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#00b7ba]">
          Sponsored Partner
        </p>
        <p className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
          Tap to view our sponsor
        </p>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Opens in a new window while your download gets ready.
        </p>
      </div>
      <span className="inline-flex items-center gap-2 min-h-[42px] px-6 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold group-hover:bg-[#19c8cb] transition-colors">
        Open Sponsor Link
        <ExternalLink className="w-4 h-4" />
      </span>
    </a>
  ) : (
    <div className="w-full h-full flex flex-col">
      <iframe
        key={remoteFrameUrl || step.key}
        title={step.label}
        src={remoteFrameUrl || undefined}
        srcDoc={remoteFrameUrl ? undefined : adSrcDoc}
        sandbox={
          isCrossOriginRemoteFrame
            ? 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms'
            : 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms'
        }
        referrerPolicy="strict-origin-when-cross-origin"
        className="w-full h-[300px] sm:h-[340px] border-0 bg-transparent [color-scheme:light] dark:[color-scheme:dark]"
      />
      {safeBannerLink && (
        <a
          href={safeBannerLink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 min-h-[42px] px-4 bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)] text-xs font-semibold text-[#00b7ba] hover:bg-[var(--bg-surface-3)] transition-colors"
        >
          <span>Visit Sponsor</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      )}
    </div>
  );

  const primaryActionLabel =
    remaining > 0 ? (
      <span className="tabular-nums">Wait {remaining}s…</span>
    ) : isDownloadStepPage ? (
      isLastStep ? (
        <>
          <Download className="w-4 h-4" />
          Get Link
        </>
      ) : (
        <>
          Continue
          <ArrowRight className="w-4 h-4" />
        </>
      )
    ) : isLastStep ? (
      <>
        <ArrowRight className="w-4 h-4" />
        Open Content
      </>
    ) : (
      <>
        Continue
        <ArrowRight className="w-4 h-4" />
      </>
    );

  // Full-screen dedicated short-link-style page for Download Steps 1, 2, and 3
  const stepPageNode = (
    <div
      ref={pageScrollRef}
      key={step.key}
      className="fixed inset-0 z-[9999] bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-y-auto imwbd-view-in"
      role="dialog"
      aria-modal="true"
      aria-label={`${step.label} — ${step.heading}`}
    >
      {/* Top Page Bar */}
      <header className="sticky top-0 z-10 bg-[var(--bg-surface-1)]/95 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#00b7ba]">
              {step.label}
            </p>
            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {title}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel download"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3-page progress bar */}
        <div className="max-w-2xl mx-auto px-4 pb-3 flex items-center gap-2">
          {dlPageSteps.map((s, idx) => {
            const done = idx < dlPageIndex;
            const current = idx === dlPageIndex;
            return (
              <div
                key={s.key}
                className="flex-1 h-1.5 rounded-full overflow-hidden bg-[var(--bg-surface-2)]"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    done ? 'bg-[#00b7ba] w-full' : current ? 'bg-[#00b7ba]' : 'w-0'
                  }`}
                  style={current ? { width: `${progressPct}%` } : undefined}
                />
              </div>
            );
          })}
        </div>
      </header>

      {/* Page Body */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-6 sm:py-8 flex flex-col gap-5">
        {/* Step Heading & Countdown */}
        <section className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] p-5 sm:p-6 flex flex-col items-center text-center gap-4">
          <div className="relative w-16 h-16 flex items-center justify-center">
            <svg className="w-16 h-16 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
              <circle
                cx="28"
                cy="28"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
                className="text-[var(--bg-surface-2)]"
              />
              <circle
                cx="28"
                cy="28"
                r={ringRadius}
                fill="none"
                stroke="#00b7ba"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                className="transition-all duration-500 ease-linear"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-[var(--text-primary)] tabular-nums">
              {remaining > 0 ? remaining : '✓'}
            </span>
          </div>

          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
              {remaining > 0
                ? step.heading
                : isLastStep
                  ? 'Your download link is ready!'
                  : 'Step verified — ready to continue'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] tabular-nums">
              {remaining > 0
                ? `Please wait ${remaining} second${remaining === 1 ? '' : 's'} to unlock ${isLastStep ? 'Get Link' : 'Continue'}`
                : isLastStep
                  ? 'Tap Get Link below to proceed to download.'
                  : 'Tap Continue below to go to the next page.'}
            </p>
          </div>
        </section>

        {/* Ad Slot */}
        <section className="w-full min-h-[300px] sm:min-h-[340px] rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center">
          {adMediaNode}
        </section>

        {/* Manual Continue / Get Link Action */}
        <section className="flex flex-col items-center gap-3 pt-1 pb-6">
          <button
            type="button"
            disabled={remaining > 0}
            onClick={handleManualNext}
            className="w-full sm:w-auto sm:min-w-[240px] inline-flex items-center justify-center gap-2 min-h-[48px] px-8 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm sm:text-base font-bold hover:bg-[#19c8cb] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-lg shadow-[#00b7ba]/20"
          >
            {primaryActionLabel}
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] px-5 rounded-xl text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Cancel and go back
          </button>
        </section>
      </main>
    </div>
  );

  // Compact centered modal for 8s content interstitial and 8s download intro
  const modalNode = (
    <div
      className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 imwbd-view-in"
      role="dialog"
      aria-modal="true"
      aria-label={step.heading}
    >
      <div className="w-full max-w-xl rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#00b7ba]">
              {step.label}
            </p>
            <p className="text-sm font-bold text-[var(--text-primary)] truncate">{title}</p>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Countdown Banner */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
              <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                <circle
                  cx="28"
                  cy="28"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                  className="text-[var(--bg-surface-2)]"
                />
                <circle
                  cx="28"
                  cy="28"
                  r={ringRadius}
                  fill="none"
                  stroke="#00b7ba"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-500 ease-linear"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-base font-bold text-[var(--text-primary)] tabular-nums">
                {remaining > 0 ? remaining : !contentReady && mode === 'content' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#00b7ba]" />
                ) : (
                  '0'
                )}
              </span>
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {remaining > 0
                  ? step.heading
                  : mode === 'content' && !contentReady
                    ? 'Finishing load…'
                    : mode === 'download'
                      ? 'Opening Step 1 of 3…'
                      : 'Opening content…'}
              </p>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                {remaining > 0
                  ? `Please wait ${remaining} second${remaining === 1 ? '' : 's'}`
                  : mode === 'content' && !contentReady
                    ? 'Almost ready'
                    : 'Ready to continue'}
              </p>
              <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                <div
                  className="h-full bg-[#00b7ba] rounded-full transition-all duration-500 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Isolated Ad Container */}
          <div className="w-full min-h-[260px] sm:min-h-[300px] rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center">
            {adMediaNode}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[var(--bg-surface-2)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] px-4 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={remaining > 0 || (mode === 'content' && !contentReady)}
            onClick={handleManualNext}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs sm:text-sm font-semibold hover:bg-[#19c8cb] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {primaryActionLabel}
          </button>
        </div>
      </div>
    </div>
  );

  const output = isDownloadStepPage ? stepPageNode : modalNode;
  return typeof document !== 'undefined' ? createPortal(output, document.body) : output;
};
