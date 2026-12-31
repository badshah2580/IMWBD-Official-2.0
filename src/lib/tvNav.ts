type Direction = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'a[href]',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const TV_UA_RE =
  /Android\s*TV|GoogleTV|AFT[A-Z0-9]|BRAVIA|SmartTV|SMART-TV|Tizen|Web0S|webOS|MIBOX|SHIELD|Nexus Player|CrKey|HbbTV|Viera|NetCast|Roku|AppleTV/i;

const TV_MODE_KEY = 'imwbd-tv-mode';
const TV_MODE_EVENT = 'imwbd:tv-mode-change';

declare global {
  interface Window {
    IMWBDNativeTv?: {
      isTv?: () => boolean;
    };
  }
}

export function isSmartTvDevice(): boolean {
  if (typeof window !== 'undefined') {
    try {
      if (typeof window.IMWBDNativeTv?.isTv === 'function' && window.IMWBDNativeTv.isTv()) {
        return true;
      }
    } catch {
      // ignore bridge access error
    }
  }
  if (typeof navigator === 'undefined') return false;
  return TV_UA_RE.test(navigator.userAgent || '');
}

export function isTvModeEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1') return true;
    const saved = localStorage.getItem(TV_MODE_KEY);
    if (saved === 'on') return true;
    if (saved === 'off') return false;
  } catch {
    // ignore storage errors
  }
  return isSmartTvDevice();
}

export function setTvModeEnabled(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  if (enabled) {
    html.classList.add('tv-mode', 'tv-nav-active');
  } else {
    html.classList.remove('tv-mode');
    if (!isSmartTvDevice()) {
      html.classList.remove('tv-nav-active');
    }
  }
  try {
    localStorage.setItem(TV_MODE_KEY, enabled ? 'on' : 'off');
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<boolean>(TV_MODE_EVENT, { detail: enabled }));
}

export function subscribeTvMode(listener: (enabled: boolean) => void): () => void {
  const onChange = (e: Event) => {
    const custom = e as CustomEvent<boolean>;
    listener(typeof custom.detail === 'boolean' ? custom.detail : isTvModeEnabled());
  };
  window.addEventListener(TV_MODE_EVENT, onChange);
  return () => window.removeEventListener(TV_MODE_EVENT, onChange);
}

function isVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

function getScopeRoot(): ParentNode {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
  if (dialogs.length > 0) {
    const top = dialogs[dialogs.length - 1];
    if (isVisible(top)) return top;
  }
  return document;
}

function findNextFocusable(current: HTMLElement | null, dir: Direction): HTMLElement | null {
  const root = getScopeRoot();
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el !== current && isVisible(el),
  );
  if (candidates.length === 0) return null;

  if (!current || !isVisible(current)) {
    return candidates[0];
  }

  const from = current.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - fx;
    const dy = ty - fy;

    if (dir === 'right' && dx <= 4) continue;
    if (dir === 'left' && dx >= -4) continue;
    if (dir === 'down' && dy <= 4) continue;
    if (dir === 'up' && dy >= -4) continue;

    const primary = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
    const secondary = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);

    // Reward overlap along the perpendicular axis so rows/columns feel crisp on TV remotes
    const overlap =
      dir === 'left' || dir === 'right'
        ? Math.max(0, Math.min(from.bottom, r.bottom) - Math.max(from.top, r.top))
        : Math.max(0, Math.min(from.right, r.right) - Math.max(from.left, r.left));

    const score =
      overlap > 0
        ? primary + secondary * 0.35
        : primary + secondary * 2.4 + 120;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function initTvNavigation(): () => void {
  const html = document.documentElement;
  if (isTvModeEnabled()) {
    html.classList.add('tv-mode', 'tv-nav-active');
  }

  const mapKeyToDir = (e: KeyboardEvent): Direction | null => {
    switch (e.key) {
      case 'ArrowUp':
      case 'DPadUp':
        return 'up';
      case 'ArrowDown':
      case 'DPadDown':
        return 'down';
      case 'ArrowLeft':
      case 'DPadLeft':
        return 'left';
      case 'ArrowRight':
      case 'DPadRight':
        return 'right';
      default:
        return null;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const dir = mapKeyToDir(e);
    if (!dir) {
      if (e.key === 'Tab') {
        html.classList.add('tv-nav-active');
      }
      return;
    }

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (active) {
      const tag = active.tagName;
      if (tag === 'SELECT' || tag === 'TEXTAREA' || active.isContentEditable) return;
      if (tag === 'INPUT') {
        const inputType = (active as HTMLInputElement).type;
        if (inputType === 'range') return;
        // Let left/right move cursor inside text inputs; up/down navigate out cleanly
        if (dir === 'left' || dir === 'right') return;
      }
      if (tag === 'VIDEO' && (dir === 'left' || dir === 'right')) return;
    }

    const next = findNextFocusable(active, dir);
    if (!next) return;

    e.preventDefault();
    html.classList.add('tv-nav-active');
    next.focus({ preventScroll: true });
    try {
      next.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    } catch {
      next.scrollIntoView();
    }
  };

  const onPointerMove = () => {
    if (!isTvModeEnabled()) {
      html.classList.remove('tv-nav-active');
    }
  };

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('pointerdown', onPointerMove, { passive: true });
  return () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('pointerdown', onPointerMove);
  };
}
