import React, { useEffect } from 'react';
import { Download, ExternalLink, Smartphone, X } from 'lucide-react';
import type { ViewerState } from '../lib/downloads.ts';

interface InAppDownloadModalProps {
  viewer: ViewerState;
  onClose: () => void;
  onContinueExternal?: () => void;
}

export const InAppDownloadModal: React.FC<InAppDownloadModalProps> = ({
  viewer,
  onClose,
  onContinueExternal,
}) => {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={viewer.title || 'Download'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {viewer.title || 'Download'}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#00b7ba]/15 text-[#00b7ba] flex items-center justify-center">
            <Download className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              Ready to Download
            </h3>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
              This browser preview cannot embed external download pages directly.
            </p>
            <div className="inline-flex items-start gap-2 text-left p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] sm:text-xs text-[var(--text-muted)]">
              <Smartphone className="w-4 h-4 text-[#00b7ba] shrink-0 mt-0.5" />
              <span>
                In the <strong className="text-[var(--text-primary)]">Android APK</strong> and{' '}
                <strong className="text-[var(--text-primary)]">Windows EXE</strong> apps, links open directly inside the app and save to{' '}
                <strong className="text-[#00b7ba]">IMWBD Downloads</strong>.
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <a
              href={viewer.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                onContinueExternal?.();
                onClose();
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#00b7ba] text-[#04171a] text-sm font-semibold hover:bg-[#19c8cb] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              Continue to Download
            </a>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-sm font-medium text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
