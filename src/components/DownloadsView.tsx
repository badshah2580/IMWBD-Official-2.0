import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileDown,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  cancelDownload,
  clearCompletedDownloads,
  formatBytes,
  getDownloadPlatformMode,
  getDownloadsFolderLabel,
  openDownloadedFile,
  openDownloadsFolder,
  pauseDownload,
  removeDownload,
  retryDownload,
  showDownloadedInFolder,
  resumeDownload,
  type DownloadEntry,
} from '../lib/downloads.ts';

interface DownloadsViewProps {
  items: DownloadEntry[];
}

type FilterMode = 'all' | 'active' | 'completed';

export const DownloadsView: React.FC<DownloadsViewProps> = ({ items }) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [notice, setNotice] = useState('');
  const mode = getDownloadPlatformMode();
  const folderLabel = getDownloadsFolderLabel();

  const { activeCount, completedCount, filtered } = useMemo(() => {
    let active = 0;
    let completed = 0;
    for (const item of items) {
      if (item.status === 'downloading' || item.status === 'queued' || item.status === 'paused') {
        active += 1;
      } else if (item.status === 'completed') {
        completed += 1;
      }
    }
    const list = items.filter((item) => {
      if (filter === 'active') {
        return item.status === 'downloading' || item.status === 'queued' || item.status === 'paused';
      }
      if (filter === 'completed') {
        return item.status === 'completed';
      }
      return true;
    });
    return { activeCount: active, completedCount: completed, filtered: list };
  }, [items, filter]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 2600);
  };

  const handleOpenFolder = async () => {
    const ok = await openDownloadsFolder();
    if (!ok) {
      flashNotice(`Files are saved in ${folderLabel}`);
    }
  };

  const handleOpenFile = async (entry: DownloadEntry) => {
    const ok = await openDownloadedFile(entry);
    if (!ok) {
      flashNotice(`File saved in ${entry.savePath || folderLabel}`);
    }
  };

  const handleShowInFolder = async (entry: DownloadEntry) => {
    const ok = await showDownloadedInFolder(entry);
    if (!ok) {
      flashNotice(`Saved in ${folderLabel}`);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">Downloads</h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)]">
            Files save directly inside <span className="text-[#00b7ba] font-semibold">{folderLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'web' && (
            <button
              type="button"
              onClick={handleOpenFolder}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-[#00b7ba]" />
              <span>Open Folder</span>
            </button>
          )}
          {completedCount > 0 && (
            <button
              type="button"
              onClick={() => clearCompletedDownloads()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-red-400/50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Finished</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#00b7ba]/12 border border-[#00b7ba]/35 text-xs font-medium text-[#00b7ba]">
          {notice}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {(
          [
            ['all', `All (${items.length})`],
            ['active', `Active (${activeCount})`],
            ['completed', `Completed (${completedCount})`],
          ] as Array<[FilterMode, string]>
        ).map(([id, label]) => {
          const selected = filter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#00b7ba] text-[#04171a]'
                  : 'bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#00b7ba]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Downloads List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] p-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#00b7ba]/12 text-[#00b7ba] flex items-center justify-center">
            <Download className="w-6 h-6" />
          </div>
          <p className="text-base font-semibold text-[var(--text-primary)]">
            {filter === 'active'
              ? 'No active downloads'
              : filter === 'completed'
                ? 'No completed downloads yet'
                : 'Your downloads will appear here'}
          </p>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Tap any Download button on a movie or episode to pass its link right inside the app and track live progress in{' '}
            <span className="text-[var(--text-primary)] font-medium">IMWBD Downloads</span>.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((entry) => {
            const hasTotal = entry.totalBytes > 0;
            const percent =
              entry.status === 'completed'
                ? 100
                : hasTotal
                  ? Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100))
                  : 0;
            const isActive =
              entry.status === 'downloading' ||
              entry.status === 'queued' ||
              entry.status === 'paused';

            const statusLabel =
              entry.status === 'completed'
                ? 'Completed'
                : entry.status === 'downloading'
                  ? 'Downloading'
                  : entry.status === 'paused'
                    ? 'Paused'
                    : entry.status === 'queued'
                      ? 'Starting…'
                      : entry.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Failed';

            const statusColor =
              entry.status === 'completed'
                ? 'text-emerald-400'
                : entry.status === 'paused'
                  ? 'text-[var(--gold)]'
                  : entry.status === 'failed' || entry.status === 'cancelled'
                    ? 'text-red-400'
                    : 'text-[#00b7ba]';

            const barColor =
              entry.status === 'completed'
                ? 'bg-emerald-400'
                : entry.status === 'paused'
                  ? 'bg-[var(--gold)]'
                  : entry.status === 'failed' || entry.status === 'cancelled'
                    ? 'bg-red-400'
                    : 'bg-[#00b7ba]';

            return (
              <article
                key={entry.id}
                className="rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-2)] flex items-center justify-center shrink-0">
                      {entry.status === 'completed' ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      ) : entry.status === 'failed' || entry.status === 'cancelled' ? (
                        <XCircle className="w-5 h-5 text-red-400" />
                      ) : (
                        <FileDown className="w-5 h-5 text-[#00b7ba]" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {entry.title || entry.filename}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] truncate">{entry.filename}</p>
                    </div>
                  </div>

                  <span className={`text-xs font-bold shrink-0 tabular-nums ${statusColor}`}>
                    {entry.status === 'downloading' && hasTotal ? `${percent}%` : statusLabel}
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor} ${
                        entry.status === 'downloading' && !hasTotal ? 'w-1/3 animate-pulse' : ''
                      }`}
                      style={
                        entry.status === 'downloading' && !hasTotal
                          ? undefined
                          : { width: `${percent}%` }
                      }
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      {entry.status === 'completed'
                        ? hasTotal
                          ? `Completed · ${formatBytes(entry.totalBytes)}`
                          : entry.receivedBytes > 0
                            ? `Completed · ${formatBytes(entry.receivedBytes)}`
                            : 'Completed'
                        : `${formatBytes(entry.receivedBytes)}${
                            hasTotal ? ` / ${formatBytes(entry.totalBytes)}` : ''
                          }`}
                      {entry.status === 'downloading' && entry.speedBps > 0
                        ? ` · ${formatBytes(entry.speedBps)}/s`
                        : ''}
                    </span>
                    <span className="truncate max-w-full">
                      {entry.error ? entry.error : `IMWBD Downloads`}
                    </span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {entry.status === 'downloading' && entry.source === 'electron' && (
                    <button
                      type="button"
                      onClick={() => pauseDownload(entry.id)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  {entry.status === 'paused' && entry.source === 'electron' && (
                    <button
                      type="button"
                      onClick={() => resumeDownload(entry.id)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Resume
                    </button>
                  )}
                  {isActive && (
                    <button
                      type="button"
                      onClick={() => cancelDownload(entry.id)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-red-400 hover:border-red-400/60 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                  {entry.status === 'completed' && entry.source !== 'web' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenFile(entry)}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShowInFolder(entry)}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-[#00b7ba]" />
                        Folder
                      </button>
                    </>
                  )}
                  {(entry.status === 'failed' || entry.status === 'cancelled') && (
                    <button
                      type="button"
                      onClick={() => retryDownload(entry)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-xl bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  )}
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => removeDownload(entry.id)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)] hover:text-red-400 cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
