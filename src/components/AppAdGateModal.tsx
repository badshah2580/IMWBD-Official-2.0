import React, { useEffect, useMemo, useRef, useState } from 'react';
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

interface AdStep {
  key: string;
  label: string;
  heading: string;
  seconds: number;
  code: string;
  link: string;
}

function normalizeAdCode(rawCode: string): string {
  return rawCode
    .replace(/((?:src|href|data-src|action)\s*=\s*["'])\/\//gi, '$1https://')
    .replace(/(["'])\/\/([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+\/)/g, '$1https://$2');
}

function buildAdDocument(rawCode: string): string {
  const safeCode = normalizeAdCode(rawCode);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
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
    color: #e9edf0;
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

function resolveFirstAd(cfg: AppAdsConfig): { code: string; link: string } {
  const candidates: Array<[string, string]> = [
    [cfg.interstitialCode, cfg.interstitialLink],
    [cfg.step1Code, cfg.step1Link],
    [cfg.step2Code, cfg.step2Link],
    [cfg.step3Code, cfg.step3Link],
  ];
  for (const [code, link] of candidates) {
    if (code.trim() || sanitizeHttpUrl(link)) {
      return { code: code.trim(), link: sanitizeHttpUrl(link) };
    }
  }
  return { code: '', link: '' };
}

function resolveStepAd(
  codeRaw: string,
  linkRaw: string,
  fallback: { code: string; link: string },
): { code: string; link: string } {
  const code = codeRaw.trim();
  const link = sanitizeHttpUrl(linkRaw);
  if (code) return { code, link };
  if (link) return { code: '', link };
  return fallback;
}

function buildSteps(mode: 'content' | 'download', cfg: AppAdsConfig): AdStep[] {
  const fallback = resolveFirstAd(cfg);
  const intro = resolveStepAd(cfg.interstitialCode, cfg.interstitialLink, fallback);

  if (mode === 'content') {
    return [
      {
        key: 'content-intro',
        label: 'Sponsored',
        heading: 'Opening content in a moment',
        seconds: 8,
        code: intro.code,
        link: intro.link,
      },
    ];
  }

  const s1 = resolveStepAd(cfg.step1Code, cfg.step1Link, intro);
  const s2 = resolveStepAd(cfg.step2Code, cfg.step2Link, intro);
  const s3 = resolveStepAd(cfg.step3Code, cfg.step3Link, intro);

  return [
    {
      key: 'dl-intro',
      label: 'Sponsored',
      heading: 'Preparing your download',
      seconds: 8,
      code: intro.code,
      link: intro.link,
    },
    {
      key: 'dl-step-1',
      label: 'Step 1 of 3',
      heading: 'Generating download link',
      seconds: 10,
      code: s1.code,
      link: s1.link,
    },
    {
      key: 'dl-step-2',
      label: 'Step 2 of 3',
      heading: 'Verifying download mirror',
      seconds: 10,
      code: s2.code,
      link: s2.link,
    },
    {
      key: 'dl-step-3',
      label: 'Step 3 of 3',
      heading: 'Almost ready to download',
      seconds: 10,
      code: s3.code,
      link: s3.link,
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
  const hasCode = Boolean(step.code.trim());
  const isImage = hasCode && isPlainImageUrl(step.code);
  const isLinkOnly = !hasCode && Boolean(safeBannerLink);
  const adSrcDoc = useMemo(
    () => (!hasCode || isImage ? '' : buildAdDocument(step.code)),
    [hasCode, isImage, step.code],
  );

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
          <div className="w-full min-h-[260px] sm:min-h-[300px] rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center">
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
              <iframe
                key={step.key}
                title={step.label}
                srcDoc={adSrcDoc}
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
                referrerPolicy="strict-origin-when-cross-origin"
                className="w-full h-[280px] sm:h-[320px] border-0 bg-transparent"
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
