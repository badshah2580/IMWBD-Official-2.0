import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import type { AuthUser, UserRole } from '../src/types/imwbd.ts';

const resolvedDir =
  typeof __dirname === 'string' && __dirname
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const SITE_BASE = 'https://imwbd.zhlaundry.com';
const DATA_DIR = process.env.IMWBD_DATA_DIR
  ? path.resolve(process.env.IMWBD_DATA_DIR)
  : path.resolve(resolvedDir, '..', '.data');
const USERS_FILE = path.resolve(DATA_DIR, 'users.json');

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  return envSecret.length >= 16 ? envSecret : EPHEMERAL_SECRET;
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredLocalUser {
  id: string;
  name: string;
  email: string;
  salt: string;
  passwordHash: string;
  role: 'user';
  createdAt: number;
}

interface TokenPayload {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  provider: 'wordpress' | 'local';
  sid?: string;
  exp: number;
}

export interface WpServerSession {
  user: AuthUser;
  cookieHeader: string;
  ajaxUrl: string;
  nonce: string;
  canOpts: boolean;
  canPub: boolean;
  canUp: boolean;
  hasKey: boolean;
  expiresAt: number;
}

const wpSessions = new Map<string, WpServerSession>();

function pruneWpSessions(): void {
  const now = Date.now();
  for (const [sid, sess] of wpSessions.entries()) {
    if (now > sess.expiresAt) wpSessions.delete(sid);
  }
}

export function getBearerPayload(authHeader: string | undefined): TokenPayload | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// IP-based sliding window rate limiter for auth endpoints
const authAttempts = new Map<string, { count: number; resetAt: number }>();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 8;

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= AUTH_MAX_FAILURES) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailure(ip: string): void {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    authAttempts.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailures(ip: string): void {
  authAttempts.delete(ip);
}

async function readLocalUsers(): Promise<StoredLocalUser[]> {
  try {
    const raw = await fs.readFile(USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeLocalUsers(users: StoredLocalUser[]): Promise<void> {
  if (!USERS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordHash(password: string, salt: string, storedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(storedHex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

function signToken(payload: TokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyBearerToken(authHeader: string | undefined): AuthUser | null {
  const parsed = getBearerPayload(authHeader);
  if (!parsed) return null;
  return {
    id: parsed.id,
    name: parsed.name,
    email: parsed.email,
    role: parsed.role === 'admin' ? 'admin' : 'user',
    provider: parsed.provider === 'wordpress' ? 'wordpress' : 'local',
  };
}

export function getWpSessionByAuthHeader(authHeader: string | undefined): {
  sid: string;
  session: WpServerSession;
} | null {
  pruneWpSessions();
  const payload = getBearerPayload(authHeader);
  if (!payload || payload.provider !== 'wordpress' || !payload.sid) return null;
  const session = wpSessions.get(payload.sid);
  if (!session || Date.now() > session.expiresAt) return null;
  return { sid: payload.sid, session };
}

export function deleteWpSession(authHeader: string | undefined): void {
  const payload = getBearerPayload(authHeader);
  if (payload?.sid) wpSessions.delete(payload.sid);
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function getRawSetCookies(res: globalThis.Response): string[] {
  const headersAny = res.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof headersAny.getSetCookie === 'function') {
    return headersAny.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? single.split(/,(?=\s*[a-zA-Z0-9_-]+=)/) : [];
}

function mergeCookieHeaders(target: Map<string, string>, rawCookies: string[]): void {
  for (const header of rawCookies) {
    const pair = header.split(';')[0]?.trim() || '';
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (!name) continue;
    if (!val || val === 'deleted' || val === '%20') {
      target.delete(name);
    } else {
      target.set(name, val);
    }
  }
}

function formatCookieMap(map: Map<string, string>): string {
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function hasValidWpLoggedInCookie(map: Map<string, string>): boolean {
  for (const [name, val] of map.entries()) {
    if (/^wordpress_logged_in_/i.test(name) && val && val !== 'deleted') {
      return true;
    }
  }
  return false;
}

function extractWpLoginFromCookie(map: Map<string, string>): string {
  for (const [name, val] of map.entries()) {
    if (/^wordpress_logged_in_/i.test(name) && val && val !== 'deleted') {
      try {
        const decoded = decodeURIComponent(val);
        const firstPart = decoded.split('|')[0]?.trim();
        if (firstPart) return firstPart;
      } catch {
        // ignore malformed cookie value
      }
    }
  }
  return '';
}

function decodeHtmlAttr(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function cleanWpLoginError(html: string): string {
  const block = html.match(/id=["']login_error["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (!block) return '';
  return decodeHtmlAttr(
    block
      .replace(/<a[^>]*lostpassword[^>]*>[\s\S]*?<\/a>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

interface WpVerificationResult {
  ok: boolean;
  errorMessage?: string;
  upstreamError?: string;
  user?: AuthUser;
  cookieHeader?: string;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000,
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCcConfigFromWp(cookieHeader: string): Promise<{
  ajaxUrl: string;
  nonce: string;
  canOpts: boolean;
  canPub: boolean;
  canUp: boolean;
  hasKey: boolean;
} | null> {
  const urls = [`${SITE_BASE}/control-center/`, `${SITE_BASE}/?imwbd_cc=1`];
  for (const target of urls) {
    try {
      const r = await fetchWithTimeout(
        target,
        {
          headers: {
            Cookie: cookieHeader,
            'User-Agent': BROWSER_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
        },
        15000,
      );
      if (!r.ok || r.url.includes('wp-login.php')) continue;
      const html = await r.text();
      const m = html.match(/window\.CC\s*=\s*(\{[\s\S]*?\})\s*;/);
      if (!m) continue;
      const cfg = JSON.parse(m[1]) as {
        ajax?: string;
        nonce?: string;
        canOpts?: boolean;
        canPub?: boolean;
        canUp?: boolean;
        hasKey?: boolean;
      };
      if (cfg && typeof cfg.nonce === 'string' && cfg.nonce) {
        return {
          ajaxUrl: cfg.ajax || `${SITE_BASE}/wp-admin/admin-ajax.php`,
          nonce: cfg.nonce,
          canOpts: Boolean(cfg.canOpts),
          canPub: Boolean(cfg.canPub),
          canUp: Boolean(cfg.canUp),
          hasKey: Boolean(cfg.hasKey),
        };
      }
    } catch {
      // try fallback url
    }
  }
  return null;
}

export async function refreshWpSessionNonce(sid: string): Promise<WpServerSession | null> {
  const session = wpSessions.get(sid);
  if (!session) return null;
  const fresh = await loadCcConfigFromWp(session.cookieHeader);
  if (!fresh) return null;
  session.ajaxUrl = fresh.ajaxUrl;
  session.nonce = fresh.nonce;
  session.canOpts = fresh.canOpts;
  session.canPub = fresh.canPub;
  session.canUp = fresh.canUp;
  session.hasKey = fresh.hasKey;
  wpSessions.set(sid, session);
  return session;
}

async function verifyAgainstWordPress(login: string, password: string): Promise<WpVerificationResult> {
  const cookieMap = new Map<string, string>([
    ['hc_js_gate', '1'],
    ['wordpress_test_cookie', 'WP%20Cookie%20check'],
  ]);

  let preflightHtml = '';
  try {
    const preflightRes = await fetchWithTimeout(
      `${SITE_BASE}/wp-login.php`,
      {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: formatCookieMap(cookieMap),
        },
      },
      12000,
    );
    mergeCookieHeaders(cookieMap, getRawSetCookies(preflightRes));
    if (preflightRes.ok) {
      preflightHtml = await preflightRes.text().catch(() => '');
    }
  } catch {
    // Proceed directly to POST if preflight fails transiently
  }

  const form = new URLSearchParams();
  // Preserve any extra hidden inputs rendered by login plugins on wp-login.php
  if (preflightHtml) {
    const loginFormMatch = preflightHtml.match(/<form[^>]+id=["']loginform["'][^>]*>([\s\S]*?)<\/form>/i);
    if (loginFormMatch) {
      const hiddenInputs = loginFormMatch[1].matchAll(/<input[^>]+type=["']hidden["'][^>]*>/gi);
      for (const m of hiddenInputs) {
        const tag = m[0];
        const name = tag.match(/name=["']([^"']+)["']/i)?.[1];
        const value = tag.match(/value=["']([^"']*)["']/i)?.[1] ?? '';
        if (name && name !== 'log' && name !== 'pwd') {
          form.set(name, decodeHtmlAttr(value));
        }
      }
    }
  }

  form.set('log', login);
  form.set('pwd', password);
  form.set('rememberme', 'forever');
  form.set('wp-submit', 'Log In');
  form.set('redirect_to', `${SITE_BASE}/wp-admin/profile.php`);
  form.set('testcookie', '1');

  let loginRes: globalThis.Response;
  try {
    loginRes = await fetchWithTimeout(
      `${SITE_BASE}/wp-login.php`,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: SITE_BASE,
          Referer: `${SITE_BASE}/wp-login.php`,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: formatCookieMap(cookieMap),
          'User-Agent': BROWSER_UA,
        },
        body: form.toString(),
      },
      15000,
    );
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    console.warn('[auth] WordPress login request failed:', isAbort ? 'timeout' : String(err));
    return {
      ok: false,
      upstreamError: isAbort
        ? 'Login server timed out. Please try again.'
        : 'Could not reach the IMWBD login server. Please try again.',
    };
  }

  mergeCookieHeaders(cookieMap, getRawSetCookies(loginRes));
  const loggedInCookiePresent = hasValidWpLoggedInCookie(cookieMap);
  const isRedirect =
    loginRes.status === 301 ||
    loginRes.status === 302 ||
    loginRes.status === 303 ||
    loginRes.status === 307 ||
    loginRes.status === 308;

  if (!loggedInCookiePresent) {
    const body = await loginRes.text().catch(() => '');
    const errMsg = cleanWpLoginError(body);
    if (errMsg) {
      return { ok: false, errorMessage: errMsg };
    }
    if (loginRes.status >= 400 || (!isRedirect && !/id=["']loginform["']/i.test(body))) {
      console.warn('[auth] Unexpected WordPress login response:', loginRes.status);
      return {
        ok: false,
        upstreamError: `IMWBD login server returned HTTP ${loginRes.status}. Please try again.`,
      };
    }
    return { ok: false, errorMessage: 'Invalid email/username or password.' };
  }

  // User is already verified via WordPress auth cookie — profile/settings lookups must never fail login
  const cookieHeader = formatCookieMap(cookieMap);
  const fetchHeaders = {
    Cookie: cookieHeader,
    'User-Agent': BROWSER_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    Referer: `${SITE_BASE}/wp-admin/`,
  };

  const [profileSettled, settingsSettled] = await Promise.allSettled([
    fetchWithTimeout(`${SITE_BASE}/wp-admin/profile.php`, { headers: fetchHeaders }, 15000),
    fetchWithTimeout(`${SITE_BASE}/wp-admin/options-general.php`, { headers: fetchHeaders }, 15000),
  ]);

  let profileHtml = '';
  if (profileSettled.status === 'fulfilled' && profileSettled.value.ok) {
    profileHtml = await profileSettled.value.text().catch(() => '');
  }

  let settingsOk = false;
  let settingsHtml = '';
  if (settingsSettled.status === 'fulfilled' && settingsSettled.value.ok) {
    const settingsRes = settingsSettled.value;
    if (!settingsRes.url.includes('wp-login.php')) {
      settingsOk = true;
      settingsHtml = await settingsRes.text().catch(() => '');
    }
  }

  const cookieUsername = extractWpLoginFromCookie(cookieMap);

  const emailMatch =
    profileHtml.match(/<input[^>]+id=["']email["'][^>]+value=["']([^"']+)["']/i) ||
    profileHtml.match(/<input[^>]+name=["']email["'][^>]+value=["']([^"']+)["']/i);
  const nameMatch =
    profileHtml.match(/<input[^>]+id=["']display_name["'][^>]+value=["']([^"']+)["']/i) ||
    profileHtml.match(/<option[^>]+selected=['"]selected['"][^>]*>([^<]+)<\/option>/i) ||
    profileHtml.match(/<input[^>]+id=["']user_login["'][^>]+value=["']([^"']+)["']/i);

  const wpEmail = decodeHtmlAttr(
    emailMatch?.[1] || (login.includes('@') ? login : ''),
  ).toLowerCase();
  const wpName = decodeHtmlAttr(
    nameMatch?.[1] || cookieUsername || wpEmail.split('@')[0] || login,
  );

  // Check WP administrator capability & site admin email
  const canManageOptions =
    settingsOk &&
    (settingsHtml.includes('name="new_admin_email"') ||
      settingsHtml.includes('id="new_admin_email"') ||
      settingsHtml.includes("name='new_admin_email'"));

  const siteAdminEmailMatch =
    settingsHtml.match(/<input[^>]+id=["']new_admin_email["'][^>]+value=["']([^"']+)["']/i) ||
    settingsHtml.match(/<input[^>]+name=["']new_admin_email["'][^>]+value=["']([^"']+)["']/i);
  const wpSiteAdminEmail = decodeHtmlAttr(siteAdminEmailMatch?.[1] || '').toLowerCase();

  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const isAdmin =
    canManageOptions ||
    (wpSiteAdminEmail !== '' && wpEmail !== '' && wpEmail === wpSiteAdminEmail) ||
    (envAdminEmail !== '' && wpEmail !== '' && wpEmail === envAdminEmail);

  const identityKey = wpEmail || cookieUsername.toLowerCase() || login.toLowerCase();
  const userIdHash = crypto.createHash('sha256').update(`wp:${identityKey}`).digest('hex').slice(0, 16);

  return {
    ok: true,
    cookieHeader,
    user: {
      id: `wp_${userIdHash}`,
      name: wpName || 'IMWBD Member',
      email: wpEmail || cookieUsername || login,
      role: isAdmin ? 'admin' : 'user',
      provider: 'wordpress',
    },
  };
}

export async function handleLogin(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Too many failed login attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`,
    });
    return;
  }

  const login = typeof req.body?.login === 'string' ? req.body.login.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!login || login.length > 160 || !password || password.length > 200) {
    res.status(400).json({ error: 'Please enter a valid email/username and password.' });
    return;
  }

  const normalizedEmail = login.toLowerCase();
  const localUsers = await readLocalUsers();
  const localMatch = localUsers.find((u) => u.email === normalizedEmail);

  if (localMatch && verifyPasswordHash(password, localMatch.salt, localMatch.passwordHash)) {
    clearFailures(ip);
    const user: AuthUser = {
      id: localMatch.id,
      name: localMatch.name,
      email: localMatch.email,
      role: 'user',
      provider: 'local',
    };
    const token = signToken({ ...user, exp: Date.now() + TOKEN_TTL_MS });
    res.json({ user, token });
    return;
  }

  // Verify against live WordPress site (checks WP Admin email & capabilities)
  const wpResult = await verifyAgainstWordPress(login, password);
  if (wpResult.ok && wpResult.user) {
    clearFailures(ip);
    const exp = Date.now() + TOKEN_TTL_MS;
    let sid: string | undefined;
    if (wpResult.cookieHeader) {
      pruneWpSessions();
      sid = crypto.randomBytes(24).toString('hex');
      wpSessions.set(sid, {
        user: wpResult.user,
        cookieHeader: wpResult.cookieHeader,
        ajaxUrl: `${SITE_BASE}/wp-admin/admin-ajax.php`,
        nonce: '',
        canOpts: wpResult.user.role === 'admin',
        canPub: wpResult.user.role === 'admin',
        canUp: wpResult.user.role === 'admin',
        hasKey: false,
        expiresAt: exp,
      });
    }
    const token = signToken({ ...wpResult.user, sid, exp });
    res.json({ user: wpResult.user, token });
    return;
  }

  if (wpResult.upstreamError) {
    res.status(502).json({ error: wpResult.upstreamError });
    return;
  }

  recordFailure(ip);
  res.status(401).json({
    error: wpResult.errorMessage || 'Invalid email/username or password.',
  });
}

export async function handleRegister(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 6 || password.length > 200) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (envAdminEmail && email === envAdminEmail) {
    res.status(403).json({
      error: 'An account with this email already exists. Please sign in instead.',
    });
    return;
  }

  const users = await readLocalUsers();
  if (users.some((u) => u.email === email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, salt);
  const newUser: StoredLocalUser = {
    id: `usr_${crypto.randomUUID()}`,
    name,
    email,
    salt,
    passwordHash,
    role: 'user',
    createdAt: Date.now(),
  };

  users.push(newUser);
  await writeLocalUsers(users);

  const authUser: AuthUser = {
    id: newUser.id,
    name: newUser.name,
    email: newUser.email,
    role: 'user',
    provider: 'local',
  };
  const token = signToken({ ...authUser, exp: Date.now() + TOKEN_TTL_MS });
  res.status(201).json({ user: authUser, token });
}

export function handleGetMe(req: Request, res: Response): void {
  const user = verifyBearerToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  res.json({ user });
}
