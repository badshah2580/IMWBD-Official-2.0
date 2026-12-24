import React, { useState } from 'react';
import { Eye, Film, MonitorPlay, Pencil, Pin, Star, Trash2 } from 'lucide-react';
import type { CcItem } from '../../types/controlCenter.ts';

interface CcItemRowProps {
  item: CcItem;
  canPub: boolean;
  busy?: boolean;
  onToggleFlag: (item: CcItem, flag: 'slider' | 'featured' | 'pinned') => void;
  onToggleStatus: (item: CcItem) => void;
  onEdit: (item: CcItem) => void;
  onView: (item: CcItem) => void;
  onTrash: (item: CcItem) => void;
}

export const CcItemRow: React.FC<CcItemRowProps> = ({
  item,
  canPub,
  busy = false,
  onToggleFlag,
  onToggleStatus,
  onEdit,
  onView,
  onTrash,
}) => {
  const [confirmTrash, setConfirmTrash] = useState(false);

  return (
    <div className="grid grid-cols-[44px_1fr] md:grid-cols-[48px_1fr_auto] gap-3.5 items-center py-3 border-b border-[var(--border-subtle)] last:border-b-0">
      {item.thumb ? (
        <img
          src={item.thumb}
          alt={item.title}
          loading="lazy"
          className="w-11 md:w-12 h-16 rounded-lg object-cover bg-[var(--bg-surface-2)] shrink-0"
        />
      ) : (
        <div className="w-11 md:w-12 h-16 rounded-lg bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
          <Film className="w-4 h-4" />
        </div>
      )}

      <div className="min-w-0 space-y-1">
        <button
          type="button"
          onClick={() => onEdit(item)}
          className="block max-w-full text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[#00b7ba] truncate transition-colors cursor-pointer"
        >
          {item.title}
        </button>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
          <span
            className={`font-semibold ${
              item.status === 'publish' ? 'text-[#5be0a8]' : 'text-[#f3c35c]'
            }`}
          >
            {item.status === 'publish' ? 'Published' : item.status === 'draft' ? 'Draft' : item.status}
          </span>
          <span>{item.type === 'tvshows' ? 'Series' : 'Movie'}</span>
          {item.year && <span>{item.year}</span>}
          {item.rating && <span className="text-[var(--gold)]">★ {item.rating}</span>}
          {item.links > 0 ? (
            <span>{item.links} links</span>
          ) : (
            <span className="text-[#ff8a8a] font-medium">No links</span>
          )}
        </div>
      </div>

      <div className="col-span-2 md:col-span-1 flex flex-wrap items-center gap-1.5 md:justify-end">
        <button
          type="button"
          disabled={busy}
          title="Show in slider"
          aria-label="Show in slider"
          onClick={() => onToggleFlag(item, 'slider')}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
            item.slider
              ? 'border-[#00b7ba]/60 bg-[#00b7ba]/15 text-[#00b7ba]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <MonitorPlay className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={busy}
          title="Featured"
          aria-label="Featured"
          onClick={() => onToggleFlag(item, 'featured')}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
            item.featured
              ? 'border-[#00b7ba]/60 bg-[#00b7ba]/15 text-[#00b7ba]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Star className={`w-4 h-4 ${item.featured ? 'fill-current' : ''}`} />
        </button>

        <button
          type="button"
          disabled={busy}
          title="Pin to top"
          aria-label="Pin to top"
          onClick={() => onToggleFlag(item, 'pinned')}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
            item.pinned
              ? 'border-[#00b7ba]/60 bg-[#00b7ba]/15 text-[#00b7ba]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Pin className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Open in app"
          aria-label="Open in app"
          onClick={() => onView(item)}
          className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
        >
          <Eye className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onEdit(item)}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-primary)] hover:border-[#00b7ba] transition-colors cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5" />
          Edit
        </button>

        {item.status === 'publish' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggleStatus(item)}
            className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-transparent text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer disabled:opacity-50"
          >
            Unpublish
          </button>
        ) : (
          canPub && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onToggleStatus(item)}
              className="h-8 px-2.5 rounded-lg bg-[#00b7ba] text-[#04171a] text-xs font-semibold hover:bg-[#19c8cb] cursor-pointer disabled:opacity-50"
            >
              Publish
            </button>
          )
        )}

        {confirmTrash ? (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmTrash(false);
                onTrash(item);
              }}
              className="h-8 px-2.5 rounded-lg bg-[#ff5a5a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setConfirmTrash(false)}
              className="h-8 px-2 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-muted)] cursor-pointer"
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            title="Move to trash"
            aria-label="Move to trash"
            onClick={() => setConfirmTrash(true)}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[#ff6b6b] hover:border-[#ff6b6b]/40 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
