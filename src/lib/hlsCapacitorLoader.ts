import type {
  HlsConfig,
  Loader,
  LoaderCallbacks,
  LoaderConfiguration,
  LoaderContext,
  LoaderStats,
} from 'hls.js';

declare global {
  interface Window {
    CapacitorWebFetch?: typeof fetch;
  }
}

function makeStats(): LoaderStats {
  const now = performance.now();
  return {
    aborted: false,
    loaded: 0,
    retry: 0,
    total: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start: now, first: 0, end: 0 },
    parsing: { start: 0, end: 0 },
    buffering: { start: 0, first: 0, end: 0 },
  };
}

/**
 * Uses Capacitor's unpatched native WebView fetch (window.CapacitorWebFetch) so
 * hls.js binary .ts segments and .m3u8 playlists bypass CapacitorHttp's global
 * XMLHttpRequest monkey-patch on Android while keeping CapacitorHttp enabled
 * for WordPress API requests.
 */
export function createCapacitorWebFetchLoader():
  | (new (config: HlsConfig) => Loader<LoaderContext>)
  | undefined {
  if (typeof window === 'undefined' || typeof window.CapacitorWebFetch !== 'function') {
    return undefined;
  }

  const nativeFetch = window.CapacitorWebFetch.bind(window);

  return class CapacitorWebFetchLoader implements Loader<LoaderContext> {
    context: LoaderContext | null = null;
    stats: LoaderStats = makeStats();
    private controller: AbortController | null = null;
    private response: Response | null = null;
    private timeoutId: number | null = null;
    private aborted = false;

    constructor(_config: HlsConfig) {}

    private clearTimer(): void {
      if (this.timeoutId !== null) {
        window.clearTimeout(this.timeoutId);
        this.timeoutId = null;
      }
    }

    load(
      context: LoaderContext,
      config: LoaderConfiguration,
      callbacks: LoaderCallbacks<LoaderContext>,
    ): void {
      this.context = context;
      this.aborted = false;
      this.response = null;
      this.stats = makeStats();
      this.controller = new AbortController();

      const headers = new Headers();
      if (
        typeof context.rangeStart === 'number' &&
        typeof context.rangeEnd === 'number' &&
        context.rangeEnd > context.rangeStart
      ) {
        headers.set('Range', `bytes=${context.rangeStart}-${context.rangeEnd - 1}`);
      }

      const timeoutMs = config?.loadPolicy?.maxLoadTimeMs || config?.timeout || 20000;
      if (timeoutMs > 0) {
        this.timeoutId = window.setTimeout(() => {
          if (this.aborted) return;
          this.aborted = true;
          this.stats.aborted = true;
          this.controller?.abort();
          callbacks.onTimeout(this.stats, context, this.response);
        }, timeoutMs);
      }

      nativeFetch(context.url, {
        method: 'GET',
        headers,
        mode: 'cors',
        credentials: 'omit',
        signal: this.controller.signal,
      })
        .then(async (res) => {
          this.clearTimer();
          this.response = res;
          if (this.aborted) return;

          if (!res.ok) {
            callbacks.onError(
              { code: res.status, text: res.statusText || `HTTP ${res.status}` },
              context,
              res,
              this.stats,
            );
            return;
          }

          this.stats.loading.first = Math.max(this.stats.loading.start, performance.now());
          const data =
            context.responseType === 'arraybuffer'
              ? await res.arrayBuffer()
              : await res.text();
          if (this.aborted) return;

          const size =
            data instanceof ArrayBuffer ? data.byteLength : new TextEncoder().encode(data).byteLength;
          this.stats.loaded = size;
          this.stats.total = size;
          this.stats.chunkCount = 1;
          this.stats.loading.end = Math.max(this.stats.loading.first, performance.now());

          callbacks.onSuccess(
            {
              url: res.url || context.url,
              data,
              code: res.status,
            },
            this.stats,
            context,
            res,
          );
        })
        .catch((err) => {
          this.clearTimer();
          if (this.aborted) return;
          callbacks.onError(
            {
              code: 0,
              text: err instanceof Error ? err.message : 'Network error',
            },
            context,
            this.response,
            this.stats,
          );
        });
    }

    abort(): void {
      this.aborted = true;
      this.stats.aborted = true;
      this.clearTimer();
      try {
        this.controller?.abort();
      } catch {
        // ignore abort errors
      }
      this.controller = null;
    }

    destroy(): void {
      this.abort();
      this.context = null;
      this.response = null;
    }

    getCacheAge(): number | null {
      const age = this.response?.headers.get('age');
      if (!age) return null;
      const n = Number(age);
      return Number.isFinite(n) ? n : null;
    }

    getResponseHeader(name: string): string | null {
      return this.response?.headers.get(name) ?? null;
    }
  };
}
