/**
 * Safely normalizes VITE_API_BASE.
 * Ignores malformed or non-HTTP(S) values so same-origin `/api/*` proxy routes
 * and native Capacitor HTTP clients keep working cleanly.
 */
export function getApiBase(): string {
  const raw = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return raw;
    }
    return '';
  } catch {
    return '';
  }
}
