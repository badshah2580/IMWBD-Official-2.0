import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, Loader2, X } from 'lucide-react';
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

interface AdStep {
  key: string;
  label: string;
  heading: string;
  seconds: number;
  code: string;
  link: string;
}

function buildAdDocument(rawCode: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    min-height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: #e9edf0;
    font-family: system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  img, iframe, video {
    max-width: 100%;
    max-height: 100%;
    height: auto;
    border: 0;
  }
</style>
</head>
<body>${rawCode}</body>
</html>`;
}

function resolveFirstAd(cfg: AppAdsConfig): { code: string; link: string } {
  const candidates: Array<[string, string]> = [
    [cfg.interstitialCode, cfg.interstitialLink],
    [cfg.step1Code, cfg.step1Link],
    [cfg.step2Code, cfg.step2Link],
    [cfg.step3Code, cfg.step3Link],
  ];
  for (const [code, link] of candidates) {
    if (code.trim()) return { code: code.trim(), link: link.trim() };
  }
  return { code: '', link: '' };
}

function buildSteps(mode: 'content' | 'download', cfg: AppAdsConfig): AdStep[] {
  const fallback = resolveFirstAd(cfg);
  const introCode = cfg.interstitialCode.trim() || fallback.code;
  const introLink = cfg.interstitialCode.trim() ? cfg.interstitialLink : fallback.link;

  if (mode === 'content') {
    return [
      {
        key: 'content-intro',
        label: 'Sponsored',
        heading: 'Opening content in a moment',
        seconds: 8,
        code: introCode,
        link: introLink,
      },
    ];
  }

  return [
    {
      key: 'dl-intro',
      label: 'Sponsored',
      heading: 'Preparing your download',
      seconds: 8,
      code: introCode,
      link: introLink,
    },
    {
      key: 'dl-step-1',
      label: 'Step 1 of 3',
      heading: 'Generating download link',
      seconds: 10,
      code: cfg.step1Code.trim() || introCode,
      link: cfg.step1Code.trim() ? cfg.step1Link : introLink,
    },
    {
      key: 'dl-step-2',
      label: 'Step 2 of 3',
      heading: 'Verifying download mirror',
      seconds: 10,
      code: cfg.step2Code.trim() || introCode,
      link: cfg.step2Code.trim() ? cfg.step2Link : introLink,
    },
    {
      key: 'dl-step-3',
      label: 'Step 3 of 3',
      heading: 'Almost ready to download',
      seconds: 10,
      code: cfg.step3Code.trim() || introCode,
      link: cfg.step3Code.trim() ? cfg.step3Link : introLink,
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

  const step = steps[stepIndex] || steps[0];
  const isLastStep = stepIndex >= steps.length - 1;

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

    // Download mode: auto-advance smoothly to the next step / direct download link
    const advanceTimer = window.setTimeout(() => {
      if (isLastStep) {
        if (!finishedRef.current) {
          finishedRef.current = true;
          onComplete();
        }
      } else {
        setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
      }
    }, 350);

    return () => window.clearTimeout(advanceTimer);
  }, [remaining, mode, contentReady, isLastStep, steps.length, onComplete]);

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
  const isImage = isPlainImageUrl(step.code);
  const adSrcDoc = useMemo(() => (isImage ? '' : buildAdDocument(step.code)), [isImage, step.code]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 imwbd-view-in"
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

        {/* Step dots for download flow */}
        {steps.length > 1 && (
          <div className="px-4 pt-3.5 flex items-center gap-2">
            {steps.map((s, idx) => {
              const done = idx < stepIndex;
              const current = idx === stepIndex;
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
        )}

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
                    : isLastStep
                      ? mode === 'download'
                        ? 'Redirecting to download…'
                        : 'Opening content…'
                      : 'Moving to next step…'}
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
          <div className="w-full min-h-[220px] sm:min-h-[260px] rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center">
            {isImage ? (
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
                    className="max-w-full max-h-[340px] object-contain"
                  />
                </a>
              ) : (
                <img
                  src={step.code}
                  alt="Sponsored"
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[340px] object-contain"
                />
              )
            ) : (
              <iframe
                key={step.key}
                title={step.label}
                srcDoc={adSrcDoc}
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
                referrerPolicy="no-referrer"
                className="w-full h-[260px] sm:h-[300px] border-0 bg-transparent"
              />
            )}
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
            {remaining > 0 ? (
              <span className="tabular-nums">Wait {remaining}s…</span>
            ) : isLastStep ? (
              mode === 'download' ? (
                <>
                  <Download className="w-4 h-4" />
                  Go to Download
                </>
              ) : (
                <>
                  <ArrowRight className="w-4 h-4" />
                  Open Content
                </>
              )
            ) : (
              <>
                Next ({stepIndex + 2}/{steps.length})
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
