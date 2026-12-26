import React, { useEffect, useState } from 'react';
import { Clock, Search, X } from 'lucide-react';
import { getList } from '../lib/api.ts';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
} from '../lib/storage.ts';
import type { CardItem } from '../types/imwbd.ts';
import { PosterCard, PosterCardSkeleton } from './PosterCard.tsx';
import { RequestFormCard } from './RequestView.tsx';

interface SearchViewProps {
  onSelect: (item: CardItem) => void;
}

export const SearchView: React.FC<SearchViewProps> = ({ onSelect }) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => getRecentSearches());
  const [results, setResults] = useState<CardItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 400);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!debouncedQuery) {
      setResults([]);
      setLoading(false);
      setError('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');

    getList({ type: 'all', q: debouncedQuery, per_page: 30 })
      .then((res) => {
        if (cancelled) return;
        setResults(res.items);
        setRecent(addRecentSearch(debouncedQuery));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Search failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] mb-3">Search Catalog</h1>
        <div className="relative flex items-center">
          <Search className="w-5 h-5 text-[var(--text-muted)] absolute left-4 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies, series, anime, dual audio…"
            autoFocus
            className="w-full min-h-[48px] pl-12 pr-12 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-strong)] text-sm sm:text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#00b7ba]"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute right-2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {!debouncedQuery ? (
        <div className="space-y-4">
          {recent.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between max-w-2xl">
                <h2 className="text-sm font-semibold text-[var(--text-muted)]">Recent Searches</h2>
                <button
                  type="button"
                  onClick={() => {
                    clearRecentSearches();
                    setRecent([]);
                  }}
                  className="text-xs text-[#00b7ba] hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2 max-w-2xl">
                {recent.map((term) => (
                  <div
                    key={term}
                    className="inline-flex items-center rounded-xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery(term)}
                      className="inline-flex items-center gap-2 min-h-[40px] pl-3 pr-2 text-sm text-[var(--text-primary)] hover:text-[#00b7ba] cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      {term}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${term}`}
                      onClick={() => setRecent(removeRecentSearch(term))}
                      className="min-h-[40px] px-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] max-w-2xl">
              <p className="text-sm text-[var(--text-muted)]">
                Type a movie, series, or anime title to search directly across IMWBD.
              </p>
            </div>
          )}
        </div>
      ) : error ? (
        <div className="p-8 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center space-y-3">
          <p className="text-sm text-[var(--text-primary)]">{error}</p>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <PosterCardSkeleton key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="space-y-5">
          <div className="p-6 rounded-2xl bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] text-center max-w-2xl mx-auto">
            <p className="text-base font-semibold text-[var(--text-primary)]">
              No matches for &ldquo;{debouncedQuery}&rdquo;
            </p>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Check spelling, try a shorter title, or request it below.
            </p>
          </div>
          <RequestFormCard compact initialQuery={debouncedQuery} onOpenCard={onSelect} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            Showing {results.length} results for &ldquo;{debouncedQuery}&rdquo;
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {results.map((item, idx) => (
              <PosterCard key={`${item.id}-${idx}`} item={item} onSelect={onSelect} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
