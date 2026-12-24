import type { Request, Response } from 'express';
import {
  fetchWithTimeout,
  getWpSessionByAuthHeader,
  refreshWpSessionNonce,
  type WpServerSession,
} from './auth.ts';

const SITE_BASE = 'https://imwbd.zhlaundry.com';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_OPS = new Set([
  'stats',
  'list',
  'terms',
  'get',
  'save',
  'status',
  'flag',
  'trash',
  'tmdb_search',
  'import',
  'fetch',
  'fetch_links',
  'fetch_links_step',
  'sr_auto',
  'sr_list',
  'sr_import',
  'nolinks_count',
  'nolinks_delete',
  'oscar_bulk',
  'recat_bulk',
  'fetch_bulk',
  'servers_bulk',
  'refetch_bulk',
  'settings_get',
  'settings_save',
  'ads_save',
]);

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function requireAdminSession(
  req: Request,
  res: Response,
): { sid: string; session: WpServerSession } | null {
  const found = getWpSessionByAuthHeader(req.headers.authorization);
  if (!found) {
    res.status(401).json({
      error: 'Your admin session expired. Please sign in again.',
      code: 'session_expired',
    });
    return null;
  }
  if (found.session.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access is required.' });
    return null;
  }
  return found;
}

async function ensureSessionNonce(sid: string, session: WpServerSession): Promise<WpServerSession | null> {
  if (session.nonce) return session;
  return refreshWpSessionNonce(sid);
}

async function sendWpAjax(
  session: WpServerSession,
  op: string,
  dataObj: Record<string, unknown>,
  uploadFile?: { filename: string; mimeType: string; buffer: Buffer },
): Promise<{ status: number; text: string }> {
  const timeoutMs =
    op.endsWith('_bulk') || op === 'sr_list' || op === 'sr_import' || op === 'fetch_links'
      ? 120000
      : 30000;

  if (uploadFile) {
    const fd = new FormData();
    fd.append('action', 'imwbd_cc');
    fd.append('nonce', session.nonce);
    fd.append('op', 'upload');
    fd.append('data', '{}');
    const blob = new Blob([new Uint8Array(uploadFile.buffer)], { type: uploadFile.mimeType });
    fd.append('file', blob, uploadFile.filename);
    const wpRes = await fetchWithTimeout(
      session.ajaxUrl || `${SITE_BASE}/wp-admin/admin-ajax.php`,
      {
        method: 'POST',
        headers: {
          Cookie: session.cookieHeader,
          'User-Agent': BROWSER_UA,
          Origin: SITE_BASE,
          Referer: `${SITE_BASE}/control-center/`,
        },
        body: fd,
      },
      timeoutMs,
    );
    return { status: wpRes.status, text: await wpRes.text() };
  }

  const body = new URLSearchParams({
    action: 'imwbd_cc',
    nonce: session.nonce,
    op,
    data: JSON.stringify(dataObj || {}),
  });

  const wpRes = await fetchWithTimeout(
    session.ajaxUrl || `${SITE_BASE}/wp-admin/admin-ajax.php`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: session.cookieHeader,
        'User-Agent': BROWSER_UA,
        Origin: SITE_BASE,
        Referer: `${SITE_BASE}/control-center/`,
        Accept: 'application/json, text/plain, */*',
      },
      body: body.toString(),
    },
    timeoutMs,
  );
  return { status: wpRes.status, text: await wpRes.text() };
}

function parseWpAjaxReply(text: string, status: number): {
  ok: boolean;
  staleNonce?: boolean;
  data?: unknown;
  msg?: string;
} {
  const trimmed = text.trim();
  if (trimmed === '-1' || status === 403) {
    return { ok: false, staleNonce: true, msg: 'Session nonce expired.' };
  }
  if (trimmed === '0') {
    return { ok: false, msg: 'Control Center action is not available on WordPress.' };
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      success?: boolean;
      data?: unknown;
    };
    if (parsed && parsed.success === true) {
      return { ok: true, data: parsed.data };
    }
    const errObj = parsed?.data as { msg?: string; existing?: unknown } | undefined;
    return {
      ok: false,
      msg: errObj?.msg || 'Request failed.',
      data: errObj,
    };
  } catch {
    return { ok: false, msg: `Unexpected WordPress response (HTTP ${status}).` };
  }
}

export async function handleCcConfig(req: Request, res: Response): Promise<void> {
  const found = requireAdminSession(req, res);
  if (!found) return;

  const refreshed = await refreshWpSessionNonce(found.sid);
  if (!refreshed) {
    res.status(502).json({
      error:
        'Could not connect to Control Center on IMWBD. Make sure the Control Center theme module is active and try signing in again.',
    });
    return;
  }

  res.json({
    site: 'IMWBD',
    home: SITE_BASE,
    user: refreshed.user.name,
    canOpts: refreshed.canOpts,
    canPub: refreshed.canPub,
    canUp: refreshed.canUp,
    hasKey: refreshed.hasKey,
  });
}

export async function executeCcAction(
  sid: string,
  initialSession: WpServerSession,
  op: string,
  dataObj: Record<string, unknown>,
): Promise<{
  ok: boolean;
  staleNonce?: boolean;
  data?: unknown;
  msg?: string;
  networkError?: string;
}> {
  let session = await ensureSessionNonce(sid, initialSession);
  if (!session) {
    return {
      ok: false,
      networkError: 'Could not open a Control Center session on IMWBD. Please sign in again.',
    };
  }

  try {
    const first = await sendWpAjax(session, op, dataObj);
    let reply = parseWpAjaxReply(first.text, first.status);

    if (reply.staleNonce) {
      const renewed = await refreshWpSessionNonce(sid);
      if (renewed) {
        session = renewed;
        const retry = await sendWpAjax(session, op, dataObj);
        reply = parseWpAjaxReply(retry.text, retry.status);
      }
    }

    return reply;
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      networkError: isAbort
        ? 'The IMWBD server took too long to respond.'
        : 'Failed to reach IMWBD Control Center.',
    };
  }
}

export async function handleCcAction(req: Request, res: Response): Promise<void> {
  const found = requireAdminSession(req, res);
  if (!found) return;

  const op = typeof req.body?.op === 'string' ? req.body.op.trim() : '';
  const rawData = req.body?.data;
  const dataObj =
    rawData && typeof rawData === 'object' && !Array.isArray(rawData)
      ? (rawData as Record<string, unknown>)
      : {};

  if (!ALLOWED_OPS.has(op)) {
    res.status(400).json({ error: 'Unsupported Control Center action.' });
    return;
  }

  const reply = await executeCcAction(found.sid, found.session, op, dataObj);
  if (reply.networkError) {
    res.status(502).json({ error: reply.networkError });
    return;
  }

  if (!reply.ok) {
    res.status(reply.staleNonce ? 401 : 400).json({
      error: reply.msg || 'Control Center request failed.',
      data: reply.data,
      code: reply.staleNonce ? 'session_expired' : undefined,
    });
    return;
  }

  res.json({ ok: true, data: reply.data });
}

export async function handleCcUpload(req: Request, res: Response): Promise<void> {
  const found = requireAdminSession(req, res);
  if (!found) return;

  const filename =
    typeof req.body?.filename === 'string'
      ? req.body.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
      : 'poster.jpg';
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.toLowerCase() : '';
  const base64 = typeof req.body?.base64 === 'string' ? req.body.base64 : '';

  if (!ALLOWED_IMAGE_TYPES.has(mimeType) || !base64) {
    res.status(400).json({ error: 'Please select a valid JPG, PNG, WebP, or GIF image.' });
    return;
  }

  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length || buffer.length > 6 * 1024 * 1024) {
    res.status(400).json({ error: 'Poster image must be smaller than 6 MB.' });
    return;
  }

  let session = await ensureSessionNonce(found.sid, found.session);
  if (!session) {
    res.status(502).json({ error: 'Could not open a Control Center session on IMWBD.' });
    return;
  }

  try {
    const filePayload = { filename: filename || 'poster.jpg', mimeType, buffer };
    let first = await sendWpAjax(session, 'upload', {}, filePayload);
    let reply = parseWpAjaxReply(first.text, first.status);

    if (reply.staleNonce) {
      const renewed = await refreshWpSessionNonce(found.sid);
      if (renewed) {
        session = renewed;
        first = await sendWpAjax(session, 'upload', {}, filePayload);
        reply = parseWpAjaxReply(first.text, first.status);
      }
    }

    if (!reply.ok) {
      res.status(reply.staleNonce ? 401 : 400).json({
        error: reply.msg || 'Poster upload failed.',
      });
      return;
    }

    res.json({ ok: true, data: reply.data });
  } catch {
    res.status(502).json({ error: 'Failed to upload poster to IMWBD.' });
  }
}
