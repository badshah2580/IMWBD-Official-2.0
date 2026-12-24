import { Capacitor } from '@capacitor/core';
import type { AuthUser } from '../types/imwbd.ts';
import { nativeLoginAccount, nativeRegisterAccount } from './nativeWpClient.ts';

export interface AuthSession {
  user: AuthUser;
  token: string;
}

const API_BASE = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/$/, '');

function useNativeDirect(): boolean {
  return Capacitor.isNativePlatform() && !API_BASE;
}

function buildApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function parseAuthResponse(
  res: Response,
  fallbackMessage: string,
): Promise<AuthSession> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trimStart();
  const isHtmlOrEmpty =
    !contentType.includes('application/json') && (trimmed === '' || trimmed.startsWith('<'));

  let data: { user?: AuthUser; token?: string; error?: string; message?: string } = {};
  if (trimmed && !trimmed.startsWith('<')) {
    try {
      data = JSON.parse(trimmed) as {
        user?: AuthUser;
        token?: string;
        error?: string;
        message?: string;
      };
    } catch {
      data = {};
    }
  }

  if (res.status === 404 || res.status === 405) {
    throw new Error(
      data.error ||
        'Login server is not available on this preview link (HTTP ' +
          res.status +
          '). Open the app in the Android APK, Windows EXE, or a backend-hosted preview to sign in.',
    );
  }

  if (res.redirected || (isHtmlOrEmpty && !data.error)) {
    throw new Error(
      'Preview proxy blocked the login request. Please refresh the page, allow cookies, or open the app in the Android APK / Windows EXE.',
    );
  }

  if (!res.ok || !data.user || !data.token) {
    if (data.error || data.message) {
      throw new Error(data.error || data.message || fallbackMessage);
    }
    if (res.status >= 500) {
      throw new Error(`Login server error (HTTP ${res.status}). Please try again.`);
    }
    throw new Error(fallbackMessage);
  }

  return { user: data.user, token: data.token };
}

export async function loginAccount(login: string, password: string): Promise<AuthSession> {
  if (useNativeDirect()) {
    return nativeLoginAccount(login, password);
  }
  const res = await fetch(buildApiUrl('/api/auth/login'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ login, password }),
  });
  return parseAuthResponse(res, 'Invalid email/username or password.');
}

export async function registerAccount(
  name: string,
  email: string,
  password: string,
): Promise<AuthSession> {
  if (useNativeDirect()) {
    return nativeRegisterAccount(name, email, password);
  }
  const res = await fetch(buildApiUrl('/api/auth/register'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ name, email, password }),
  });
  return parseAuthResponse(res, 'Registration failed.');
}

export async function logoutAccount(token: string | null): Promise<void> {
  if (!token || useNativeDirect()) return;
  await fetch(buildApiUrl('/api/auth/logout'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}
