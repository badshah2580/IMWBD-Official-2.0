const { app, BrowserWindow, WebContentsView, Menu, shell, globalShortcut, ipcMain, session, dialog } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const VIEWER_BAR_HEIGHT = 48;
const MAX_VIEWER_TABS = 8;

let mainWindow = null;
let viewerWindow = null;
let viewerTabs = []; // { view: WebContentsView, label: string }
let viewerActiveIndex = -1;
let viewerNextTabNum = 2;
let pendingTitle = 'IMWBD Download';
let downloadsFile = '';
let downloadsDir = '';

const activeItems = new Map(); // id -> Electron.DownloadItem
const records = new Map(); // id -> DownloadEntry

function getDownloadsDir() {
  if (!downloadsDir) {
    downloadsDir = path.join(app.getPath('downloads'), 'IMWBD Downloads');
  }
  fs.mkdirSync(downloadsDir, { recursive: true });
  return downloadsDir;
}

function getDownloadsHistoryFile() {
  if (!downloadsFile) {
    downloadsFile = path.join(app.getPath('userData'), 'downloads.json');
  }
  return downloadsFile;
}

function loadRecords() {
  try {
    const file = getDownloadsHistoryFile();
    if (!fs.existsSync(file)) return;
    const raw = fs.readFileSync(file, 'utf8');
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (item && typeof item.id === 'string') {
        if (item.status === 'downloading' || item.status === 'queued' || item.status === 'paused') {
          item.status = 'cancelled';
          item.speedBps = 0;
        }
        records.set(item.id, item);
      }
    }
  } catch {
    // ignore corrupt history
  }
}

function saveRecords() {
  try {
    const list = Array.from(records.values())
      .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
      .slice(0, 120);
    fs.mkdirSync(path.dirname(getDownloadsHistoryFile()), { recursive: true });
    fs.writeFileSync(getDownloadsHistoryFile(), JSON.stringify(list, null, 2), 'utf8');
  } catch {
    // ignore write failures
  }
}

function emitUpdate(entry) {
  records.set(entry.id, entry);
  saveRecords();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('imwbd-dl:update', entry);
  }
}

function emitOpenDownloads() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('imwbd-dl:open-section');
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
}

function sanitizeFilename(rawName) {
  const base = path.basename(String(rawName || 'download')).trim();
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.+$/g, '').trim();
  return cleaned.slice(0, 160) || 'IMWBD_Download';
}

function uniqueSavePath(dir, filename) {
  const safe = sanitizeFilename(filename);
  const ext = path.extname(safe);
  const stem = ext ? safe.slice(0, -ext.length) : safe;
  let candidate = path.join(dir, safe);
  let counter = 1;
  while (fs.existsSync(candidate) && counter < 500) {
    candidate = path.join(dir, `${stem} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

function isPathInsideDownloads(targetPath) {
  try {
    const root = path.resolve(getDownloadsDir()) + path.sep;
    const resolved = path.resolve(String(targetPath || ''));
    return resolved.startsWith(root);
  } catch {
    return false;
  }
}

function isSafeHttpUrl(targetUrl) {
  try {
    const parsed = new URL(String(targetUrl || ''));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const SAFE_MEDIA_EXT_RE = /\.(mp4|mkv|webm|avi|mov|m4v|ts|zip|rar|7z|tar|gz|srt|ass|vtt|mp3|flac|m4a|pdf)(\?.*)?$/i;
const SUSPICIOUS_EXT_RE = /\.(bin|apk|exe|msi|bat|cmd|sh|scr|js|mjs|html|htm|php|asp|aspx|cgi|dat|tmp|blob|crdownload)(\?.*)?$/i;

function isIgnoredWebMime(mime) {
  const m = String(mime || '').toLowerCase();
  return (
    m.startsWith('text/html') ||
    m.startsWith('application/xhtml') ||
    m.startsWith('text/javascript') ||
    m.startsWith('application/javascript') ||
    m.startsWith('text/css') ||
    m.startsWith('application/json')
  );
}

function isClearlySafeMediaFile(filename, mime) {
  if (SUSPICIOUS_EXT_RE.test(filename || '')) return false;
  if (isIgnoredWebMime(mime)) return false;
  if (SAFE_MEDIA_EXT_RE.test(filename || '')) return true;
  const m = String(mime || '').toLowerCase();
  if (m.startsWith('video/') || m.startsWith('audio/')) return true;
  return (
    m === 'application/zip' ||
    m === 'application/x-zip-compressed' ||
    m === 'application/x-rar-compressed' ||
    m === 'application/vnd.rar' ||
    m === 'application/x-7z-compressed' ||
    m === 'application/x-matroska' ||
    m === 'application/pdf'
  );
}

function formatApproxSize(bytes) {
  if (!bytes || bytes <= 0) return 'unknown size';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

let explicitDownloadRequested = false;

function attachDownloadListener(targetSession) {
  if (!targetSession || targetSession.__imwbdListenerAttached) return;
  targetSession.__imwbdListenerAttached = true;

  targetSession.on('will-download', (_event, item) => {
    const rawName = sanitizeFilename(item.getFilename());
    const mime = item.getMimeType();
    const isExplicit = explicitDownloadRequested;
    explicitDownloadRequested = false;

    if (!isExplicit && isIgnoredWebMime(mime)) {
      item.cancel();
      return;
    }

    const dir = getDownloadsDir();
    const savePath = uniqueSavePath(dir, rawName);
    const finalName = path.basename(savePath);
    item.setSavePath(savePath);

    const startTracking = () => {
      const id = `win-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = Date.now();
      const title = pendingTitle || finalName;
      pendingTitle = 'IMWBD Download';

      const entry = {
        id,
        title,
        filename: finalName,
        url: item.getURL(),
        savePath,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        speedBps: 0,
        status: 'downloading',
        startedAt: now,
        updatedAt: now,
        source: 'electron',
      };

      activeItems.set(id, item);
      emitUpdate({ ...entry });

      // Close short-link viewer as soon as the real download starts
      if (viewerWindow && !viewerWindow.isDestroyed()) {
        viewerWindow.close();
        viewerWindow = null;
      }
      emitOpenDownloads();

      let lastBytes = entry.receivedBytes;
      let lastTime = now;

      item.on('updated', (_e, state) => {
        const t = Date.now();
        const rec = item.getReceivedBytes();
        const tot = item.getTotalBytes();
        const dt = Math.max(1, t - lastTime);
        let speed = entry.speedBps;
        if (state === 'progressing' && !item.isPaused() && dt >= 300) {
          speed = Math.max(0, Math.round(((rec - lastBytes) * 1000) / dt));
          lastBytes = rec;
          lastTime = t;
        }

        entry.receivedBytes = rec;
        entry.totalBytes = tot;
        entry.updatedAt = t;
        if (item.isPaused()) {
          entry.status = 'paused';
          entry.speedBps = 0;
        } else if (state === 'interrupted') {
          entry.status = 'failed';
          entry.speedBps = 0;
          entry.error = 'Download interrupted';
        } else {
          entry.status = 'downloading';
          entry.speedBps = speed;
        }
        emitUpdate({ ...entry });
      });

      item.once('done', (_e, state) => {
        activeItems.delete(id);
        const t = Date.now();
        entry.receivedBytes = item.getReceivedBytes();
        entry.totalBytes = item.getTotalBytes() || entry.receivedBytes;
        entry.speedBps = 0;
        entry.updatedAt = t;
        if (state === 'completed') {
          entry.status = 'completed';
          entry.completedAt = t;
        } else if (state === 'cancelled') {
          entry.status = 'cancelled';
        } else {
          entry.status = 'failed';
          entry.error = `Download ${state}`;
        }
        emitUpdate({ ...entry });
      });
    };

    if (isExplicit || isClearlySafeMediaFile(finalName, mime)) {
      startTracking();
      return;
    }

    item.pause();
    const owner = viewerWindow && !viewerWindow.isDestroyed() ? viewerWindow : mainWindow;
    dialog
      .showMessageBox(owner || undefined, {
        type: 'warning',
        title: 'Allow Download?',
        message: `${finalName} (${formatApproxSize(item.getTotalBytes())})`,
        detail: 'This file is not a recognized video or archive. Only download it if you tapped this link.',
        buttons: ['Cancel', 'Download'],
        defaultId: 0,
        cancelId: 0,
      })
      .then((res) => {
        if (res.response === 1) {
          item.resume();
          startTracking();
        } else {
          item.cancel();
        }
      })
      .catch(() => {
        item.cancel();
      });
  });
}

const DL_AD_BLOCKED_HOST_TOKENS = [
  'doubleclick.', 'googlesyndication.', 'googleadservices.', 'googletagmanager.',
  'google-analytics.', 'adservice.google.', 'admob.',
  'adsterra.', 'highperformanceformat.', 'highrevenuegate.', 'profitablegate',
  'effectivegatecpm', 'topcreativeformat', 'effectiveratecpm', 'profitableratecpm',
  'bauval.', 'araplhn.', 'bancadeltempoidea.', 'directyp.',
  'propellerads.', 'propush.', 'monetag.', 'al5sm.', 'otieu.', 'nap5k.',
  'libtl.', 'grook.', 'popads.', 'popcash.', 'adcash.', 'acscdn.',
  'exoclick.', 'exosrv.', 'realsrv.', 'juicyads.', 'trafficjunky.', 'trafficstars.',
  'clickadu.', 'admaven.', 'ad-maven.', 'hilltopads.', 'galaksion.', 'evadav.',
  'richads.', 'adspyglass.', 'plugrush.', 'bidvertiser.', 'mgid.', 'taboola.',
  'outbrain.', 'revcontent.', 'pubmatic.', 'criteo.', 'rubiconproject.', 'adnxs.',
  'openx.', 'unityads.', 'applovin.', 'inmobi.', 'snvhost.', 'a-ads.', 'coinzilla.',
  'bitmedia.', 'yllix.', 'adskeeper.', 'adform.', 'smartadserver.', 'yieldlove.',
  'infolinks.', 'viglink.', 'skimresources.',
  'notix.', 'pushame.', 'pushwhy.', 'xml-v4.', 'lzr.', 'acint.', 'yandex.',
  'fbevents.', 'scorecardresearch.', 'histats.', 'statcounter.', 'amung.us',
  'yadro.', 'liveinternet.', 'clarity.ms', 'hotjar.', 'adclick.', 'adsrvr.',
  'adsystem.', 'adtech.', 'advertising.', 'popunder', 'clickadilla.', 'rollerads.',
  'kadam.', 'trafficforce.', 'adxpansion.', 'ero-advertising.', 'bongacams.',
  'chaturbate.', 'stripchat.', 'livejasmin.', 'camsoda.', 'myfreecams.',
  'sexad.', 'adultfriendfinder.', 'theporndude.', 'dtscout.', 'tsyndicate.',
  'magsrv.', 'pemsrv.', 'awept.', 'whos.amung.', 'bvtpk.', 'bm-ad.', 'dolohen.',
  'pndn.', 'pubadx.',
];

const DL_AD_ZONE_PATH_RE =
  /\/(?:4|21|22)\/[a-f0-9]{24,}|\/afu\.php|\/popunder|\/pop\.js|\/ads\.js|\/adserver|\/invoke\.js|\/smartlink|\/directlink|age[-_]?verif/i;

const DL_AD_QUERY_RE =
  /(?:^|[?&])(?:zoneid|bannerid|popunder|clickid|campaign_id|ad_unit)=/i;

const DL_TRUSTED_HOSTS = [
  'zhlaundry.com', 'challenges.cloudflare.com', 'hcaptcha.com',
  'recaptcha.net', 'gstatic.com', 'accounts.google.com',
  'drive.google.com', 'drive.usercontent.google.com', 'googleusercontent.com',
  'hubdrive.', 'hubcloud.', 'hubcdn.', 'gdflix.', 'vcloud.',
  'pixeldrain.', 'gofile.', 'mediafire.', 'mega.nz', '1fichier.',
  'workers.dev', 'r2.dev', 't.me', 'telegram.org',
];

const DL_SHORTENER_EXACT_DOMAINS = [
  'zhlaundry.com', 'cuty.io', 'cuty.link', 'cuty.me', 'cuty.to', 'cutyion.com',
];

const DL_SHORTENER_PREFIX_TOKENS = ['shrinkearn.', 'shrinkme.'];

let dynamicAllowedAdHosts = [];

function normalizeDomainToken(raw) {
  let token = String(raw || '').trim().toLowerCase();
  if (!token) return '';
  token = token.replace(/^\*\./, '');
  if (/^https?:\/\//i.test(token)) {
    try {
      token = new URL(token).hostname.toLowerCase();
    } catch {
      return '';
    }
  } else {
    token = token.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  }
  token = token.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
  if (!token || !token.includes('.') || /[^a-z0-9.-]/.test(token)) return '';
  return token;
}

function isAllowedAdStageHost(targetUrl) {
  try {
    const host = new URL(String(targetUrl || '')).hostname.toLowerCase();
    if (!host) return false;
    if (DL_SHORTENER_EXACT_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return true;
    }
    if (DL_SHORTENER_PREFIX_TOKENS.some((p) => host.startsWith(p) || host.includes(`.${p}`))) {
      return true;
    }
    return dynamicAllowedAdHosts.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function isTrustedDownloadHost(targetUrl) {
  try {
    const parsed = new URL(String(targetUrl || ''));
    const host = parsed.hostname.toLowerCase();
    if (host === 'google.com' || host.endsWith('.google.com')) {
      if (parsed.pathname.startsWith('/recaptcha') || parsed.pathname.startsWith('/uc') || parsed.pathname.startsWith('/drive')) {
        return true;
      }
    }
    return DL_TRUSTED_HOSTS.some((w) =>
      w.endsWith('.') ? host.startsWith(w) || host.includes(`.${w}`) : host === w || host.endsWith(`.${w}`),
    );
  } catch {
    return false;
  }
}

function isBlockedDownloadAdUrl(targetUrl, isMainFrame) {
  try {
    const parsed = new URL(String(targetUrl || ''));
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    if (isAllowedAdStageHost(targetUrl)) return false;
    if (isTrustedDownloadHost(targetUrl)) return false;

    for (const token of DL_AD_BLOCKED_HOST_TOKENS) {
      if (token.endsWith('.')) {
        const bare = token.slice(0, -1);
        if (host.startsWith(token) || host.includes(`.${token}`) || host === bare) return true;
      } else if (host === token || host.endsWith(`.${token}`) || host.includes(token)) {
        return true;
      }
    }
    if (/^(?:ads|ad|pop|banner|track|analytics)\./i.test(host)) return true;
    if (DL_AD_ZONE_PATH_RE.test(parsed.pathname || '')) return true;
    if (!isMainFrame && DL_AD_QUERY_RE.test(parsed.search || '')) return true;
    return false;
  } catch {
    return false;
  }
}

const DL_AD_BLOCK_JS = `(function(){
  try {
    var id = 'imwbd-dl-adblock-css';
    if (!document.getElementById(id)) {
      var s = document.createElement('style');
      s.id = id;
      s.textContent = 'ins.adsbygoogle,[id^="div-gpt-ad"],[id^="ad_"],[id^="ad-"],[class*="ad-banner"],[class*="ad-box"],[class*="ad-container"],[class*="ad-slot"],[class*="popunder"],[data-ad-slot],[data-ad-client],a[href*="snvhost" i],a[href*="adsterra" i],a[href*="propeller" i],a[href*="monetag" i],a[href*="directyp" i],a[href*="araplhn" i],a[href*="bauval" i],a[href*="bancadeltempoidea" i],a[href*="popads" i],a[href*="popcash" i],a[href*="exoclick" i],a[href*="clickadu" i],a[href*="hilltopads" i],a[href*="admaven" i],a[href*="juicyads" i],a[href*="age-verif" i],iframe[src*="doubleclick" i],iframe[src*="googlesyndication" i],iframe[src*="snvhost" i],iframe[src*="pop" i],iframe[src*="ads" i],img[src*="snvhost" i],div[class*="sponsor" i]{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;pointer-events:none!important;overflow:hidden!important;}';
      (document.head || document.documentElement).appendChild(s);
    }
    var blockRe = /snvhost|doubleclick|googlesyndication|adsterra|propeller|monetag|directyp|araplhn|bauval|bancadeltempoidea|popads|popcash|exoclick|clickadu|hilltopads|admaven|juicyads|age[-_]?verif|\\/afu\\.php|\\/(?:4|21|22)\\/[a-f0-9]{24,}/i;
    if (!window.__imwbdOpenPatched) {
      window.__imwbdOpenPatched = true;
      var origOpen = window.open;
      window.open = function(u) {
        if (u && blockRe.test(String(u))) return null;
        return origOpen ? origOpen.apply(this, arguments) : null;
      };
    }
    document.querySelectorAll('a[href],img[src],iframe[src]').forEach(function(el) {
      var v = el.getAttribute('href') || el.getAttribute('src') || '';
      if (v && blockRe.test(v)) {
        el.style.setProperty('display', 'none', 'important');
        el.style.setProperty('pointer-events', 'none', 'important');
      }
    });
    document.querySelectorAll('div,a,span').forEach(function(el) {
      var cs = window.getComputedStyle(el);
      if (cs.position === 'fixed' && parseFloat(cs.zIndex || '0') > 500 && parseFloat(cs.opacity || '1') <= 0.05 && el.offsetWidth >= window.innerWidth * 0.6 && el.offsetHeight >= window.innerHeight * 0.6) {
        el.style.setProperty('pointer-events', 'none', 'important');
        el.style.setProperty('display', 'none', 'important');
      }
    });
  } catch (e) {}
})();`;

function isActiveViewerOnAdStage() {
  try {
    const active = viewerTabs[viewerActiveIndex];
    if (!active || active.view.webContents.isDestroyed()) return false;
    return Boolean(active.allowsAds);
  } catch {
    return false;
  }
}

function attachDownloadAdBlocker(targetSession) {
  if (!targetSession || targetSession.__imwbdAdBlockerAttached) return;
  targetSession.__imwbdAdBlockerAttached = true;

  targetSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const isMain = details.resourceType === 'mainFrame';
      // Never block resources on user's own theme or ShrinkEarn/Cuty/ShrinkMe shorteners
      if (!isMain && (isActiveViewerOnAdStage() || isAllowedAdStageHost(details.referrer || ''))) {
        callback({ cancel: false });
        return;
      }
      if (isMain && isAllowedAdStageHost(details.url)) {
        callback({ cancel: false });
        return;
      }
      if (isBlockedDownloadAdUrl(details.url, isMain)) {
        callback({ cancel: true });
        return;
      }
    } catch {
      // allow on unexpected parse errors
    }
    callback({ cancel: false });
  });
}

function getDownloadSession() {
  const dlSession = session.fromPartition('persist:imwbd-dl');
  attachDownloadListener(dlSession);
  attachDownloadAdBlocker(dlSession);
  return dlSession;
}

function pushViewerState() {
  if (!viewerWindow || viewerWindow.isDestroyed()) return;
  viewerWindow.webContents.send('imwbd-viewer:state', {
    title: pendingTitle || 'IMWBD Download',
    activeIndex: viewerActiveIndex,
    tabs: viewerTabs.map((t) => ({ label: t.label })),
  });
}

function layoutViewerTabs() {
  if (!viewerWindow || viewerWindow.isDestroyed()) return;
  const bounds = viewerWindow.getContentBounds();
  const rect = {
    x: 0,
    y: VIEWER_BAR_HEIGHT,
    width: Math.max(100, bounds.width),
    height: Math.max(100, bounds.height - VIEWER_BAR_HEIGHT),
  };
  for (const tab of viewerTabs) {
    try {
      tab.view.setBounds(rect);
    } catch {
      // ignore destroyed view
    }
  }
}

function destroyTabView(tab) {
  if (!tab || !tab.view) return;
  try {
    if (viewerWindow && !viewerWindow.isDestroyed()) {
      viewerWindow.contentView.removeChildView(tab.view);
    }
  } catch {
    // ignore
  }
  try {
    if (!tab.view.webContents.isDestroyed()) {
      tab.view.webContents.close();
    }
  } catch {
    // ignore
  }
}

function switchViewerTab(index) {
  if (index < 0 || index >= viewerTabs.length) return;
  viewerActiveIndex = index;
  viewerTabs.forEach((tab, idx) => {
    try {
      tab.view.setVisible(idx === viewerActiveIndex);
    } catch {
      // ignore
    }
  });
  layoutViewerTabs();
  pushViewerState();
}

function closeViewerTab(index) {
  if (index < 0 || index >= viewerTabs.length) return;
  if (viewerTabs.length <= 1) {
    if (viewerWindow && !viewerWindow.isDestroyed()) viewerWindow.close();
    return;
  }
  const [removed] = viewerTabs.splice(index, 1);
  destroyTabView(removed);
  let nextIdx = viewerActiveIndex;
  if (viewerActiveIndex === index) {
    nextIdx = Math.max(0, index - 1);
  } else if (viewerActiveIndex > index) {
    nextIdx = viewerActiveIndex - 1;
  }
  switchViewerTab(nextIdx);
}

function handleViewerBack() {
  const active = viewerTabs[viewerActiveIndex];
  if (active && !active.view.webContents.isDestroyed()) {
    const wc = active.view.webContents;
    const canGoBack =
      typeof wc.navigationHistory?.canGoBack === 'function'
        ? wc.navigationHistory.canGoBack()
        : wc.canGoBack();
    if (canGoBack) {
      if (typeof wc.navigationHistory?.goBack === 'function') {
        wc.navigationHistory.goBack();
      } else {
        wc.goBack();
      }
      return;
    }
  }
  // Close popunder/ad tab and return instantly to the untouched previous tab without reload
  if (viewerTabs.length > 1) {
    closeViewerTab(viewerActiveIndex);
    return;
  }
  if (viewerWindow && !viewerWindow.isDestroyed()) {
    viewerWindow.close();
  }
}

function openViewerTab(url, labelOverride) {
  if (!viewerWindow || viewerWindow.isDestroyed() || !isSafeHttpUrl(url)) return;
  const dlSession = getDownloadSession();

  // Cap open tabs while keeping Main tab (index 0) alive
  if (viewerTabs.length >= MAX_VIEWER_TABS) {
    closeViewerTab(1);
  }

  const label = labelOverride || `Tab ${viewerNextTabNum++}`;
  const view = new WebContentsView({
    webPreferences: {
      session: dlSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const tabRecord = { view, label, allowsAds: isAllowedAdStageHost(url) };
  const wc = view.webContents;

  wc.setWindowOpenHandler(({ url: nextUrl }) => {
    if (isSafeHttpUrl(nextUrl) && (tabRecord.allowsAds || isAllowedAdStageHost(nextUrl) || !isBlockedDownloadAdUrl(nextUrl, true))) {
      openViewerTab(nextUrl);
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, nextUrl) => {
    if (!isSafeHttpUrl(nextUrl)) {
      event.preventDefault();
      return;
    }
    const nextIsAdStage = isAllowedAdStageHost(nextUrl);
    if (!nextIsAdStage && isBlockedDownloadAdUrl(nextUrl, true)) {
      event.preventDefault();
      return;
    }
    tabRecord.allowsAds = nextIsAdStage;
  });

  wc.on('did-start-navigation', (_event, nextUrl, _isInPlace, isMainFrame) => {
    if (isMainFrame && nextUrl && isSafeHttpUrl(nextUrl)) {
      tabRecord.allowsAds = isAllowedAdStageHost(nextUrl);
    }
  });

  wc.on('did-finish-load', () => {
    try {
      const curUrl = wc.getURL();
      if (curUrl && isSafeHttpUrl(curUrl)) {
        const allowHere = isAllowedAdStageHost(curUrl);
        tabRecord.allowsAds = allowHere;
        // Never strip ads on IMWBD's theme or ShrinkEarn/Cuty/ShrinkMe shorteners
        if (!allowHere) {
          wc.executeJavaScript(DL_AD_BLOCK_JS, true).catch(() => {});
        }
      }
    } catch {
      // ignore
    }
  });

  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.alt && input.key === 'ArrowLeft') {
      event.preventDefault();
      handleViewerBack();
    } else if (input.key === 'Escape') {
      event.preventDefault();
      if (viewerTabs.length > 1) {
        closeViewerTab(viewerActiveIndex);
      } else if (viewerWindow && !viewerWindow.isDestroyed()) {
        viewerWindow.close();
      }
    }
  });

  viewerTabs.push(tabRecord);
  viewerWindow.contentView.addChildView(view);
  switchViewerTab(viewerTabs.length - 1);
  wc.loadURL(url).catch(() => {});
}

function cleanupViewerTabs() {
  for (const tab of viewerTabs) {
    destroyTabView(tab);
  }
  viewerTabs = [];
  viewerActiveIndex = -1;
  viewerNextTabNum = 2;
}

function openDownloadViewer(url, title, allowAdsHosts) {
  if (!isSafeHttpUrl(url)) return;
  if (Array.isArray(allowAdsHosts)) {
    dynamicAllowedAdHosts = Array.from(
      new Set(allowAdsHosts.map(normalizeDomainToken).filter(Boolean)),
    );
  } else {
    dynamicAllowedAdHosts = [];
  }
  pendingTitle = String(title || 'IMWBD Download').trim() || 'IMWBD Download';
  getDownloadSession();

  if (viewerWindow && !viewerWindow.isDestroyed()) {
    viewerWindow.setTitle(pendingTitle);
    openViewerTab(url);
    viewerWindow.focus();
    return;
  }

  viewerTabs = [];
  viewerActiveIndex = -1;
  viewerNextTabNum = 2;

  viewerWindow = new BrowserWindow({
    parent: mainWindow || undefined,
    title: pendingTitle,
    icon: path.join(__dirname, '..', 'public', 'pwa-512x512.png'),
    backgroundColor: '#0e1215',
    width: 1120,
    height: 780,
    minWidth: 540,
    minHeight: 420,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-viewer.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Never show browser address bar or menu bar
  viewerWindow.setMenu(null);
  viewerWindow.setMenuBarVisibility(false);

  viewerWindow.on('page-title-updated', (event) => {
    event.preventDefault();
  });

  viewerWindow.on('resize', layoutViewerTabs);

  viewerWindow.on('closed', () => {
    cleanupViewerTabs();
    viewerWindow = null;
  });

  viewerWindow.webContents.once('did-finish-load', () => {
    pushViewerState();
  });

  viewerWindow.loadFile(path.join(__dirname, 'viewer-bar.html')).catch(() => {});
  openViewerTab(url, 'Main');
}

function registerIpcHandlers() {
  ipcMain.on('imwbd-viewer:back', () => handleViewerBack());
  ipcMain.on('imwbd-viewer:close-all', () => {
    if (viewerWindow && !viewerWindow.isDestroyed()) viewerWindow.close();
  });
  ipcMain.on('imwbd-viewer:switch-tab', (_event, idx) => {
    if (typeof idx === 'number') switchViewerTab(idx);
  });
  ipcMain.on('imwbd-viewer:close-tab', (_event, idx) => {
    if (typeof idx === 'number') closeViewerTab(idx);
  });

  ipcMain.handle('imwbd-dl:open-viewer', (_event, payload) => {
    if (payload && isSafeHttpUrl(payload.url)) {
      openDownloadViewer(payload.url, payload.title, payload.allowAdsHosts);
    }
  });

  ipcMain.handle('imwbd-dl:start', (_event, payload) => {
    if (!payload || !isSafeHttpUrl(payload.url)) return { id: '' };
    pendingTitle = String(payload.title || payload.filename || 'IMWBD Download').trim();
    explicitDownloadRequested = true;
    const dlSession = getDownloadSession();
    dlSession.downloadURL(payload.url);
    return { id: 'pending' };
  });

  ipcMain.handle('imwbd-dl:pause', (_event, id) => {
    const item = activeItems.get(String(id || ''));
    if (item && !item.isPaused()) item.pause();
  });

  ipcMain.handle('imwbd-dl:resume', (_event, id) => {
    const item = activeItems.get(String(id || ''));
    if (item && item.canResume()) item.resume();
  });

  ipcMain.handle('imwbd-dl:cancel', (_event, id) => {
    const item = activeItems.get(String(id || ''));
    if (item) item.cancel();
  });

  ipcMain.handle('imwbd-dl:open-file', async (_event, id) => {
    const entry = records.get(String(id || ''));
    if (!entry || !entry.savePath || !isPathInsideDownloads(entry.savePath)) return false;
    if (!fs.existsSync(entry.savePath)) return false;
    const err = await shell.openPath(entry.savePath);
    return !err;
  });

  ipcMain.handle('imwbd-dl:show-in-folder', (_event, id) => {
    const entry = records.get(String(id || ''));
    if (!entry || !entry.savePath || !isPathInsideDownloads(entry.savePath)) return false;
    if (!fs.existsSync(entry.savePath)) return false;
    shell.showItemInFolder(entry.savePath);
    return true;
  });

  ipcMain.handle('imwbd-dl:open-folder', async () => {
    const dir = getDownloadsDir();
    const err = await shell.openPath(dir);
    return !err;
  });

  ipcMain.handle('imwbd-dl:list', () => {
    return Array.from(records.values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Local server timed out'));
          return;
        }
        setTimeout(attempt, 120);
      });
      req.setTimeout(1500, () => {
        req.destroy();
      });
    };
    attempt();
  });
}

function isExternalUrl(targetUrl, appOrigin) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return parsed.origin !== appOrigin;
  } catch {
    return false;
  }
}

async function createWindow() {
  loadRecords();
  registerIpcHandlers();
  attachDownloadListener(session.defaultSession);
  getDownloadSession();

  const port = await getFreePort();
  const appOrigin = `http://127.0.0.1:${port}`;

  process.env.NODE_ENV = 'production';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = String(port);
  process.env.IMWBD_DIST_DIR = path.join(__dirname, '..', 'dist');
  process.env.IMWBD_DATA_DIR = path.join(app.getPath('userData'), 'data');

  require('./server.bundle.cjs');
  await waitForServer(appOrigin);

  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, '..', 'public', 'pwa-512x512.png');

  mainWindow = new BrowserWindow({
    title: 'IMWBD Official',
    icon: iconPath,
    backgroundColor: '#0e1215',
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url, appOrigin)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isExternalUrl(url, appOrigin)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (!mainWindow || input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (input.alt && input.key === 'ArrowLeft') {
      event.preventDefault();
      mainWindow.webContents
        .executeJavaScript('Boolean(window.__imwbdHandleBack && window.__imwbdHandleBack())')
        .catch(() => false);
    }
  });

  mainWindow.on('closed', () => {
    if (viewerWindow && !viewerWindow.isDestroyed()) {
      viewerWindow.close();
    }
    viewerWindow = null;
    mainWindow = null;
  });

  await mainWindow.loadURL(appOrigin);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    createWindow().catch((err) => {
      console.error('Failed to start IMWBD desktop app:', err);
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    globalShortcut.unregisterAll();
    app.quit();
  });
}
