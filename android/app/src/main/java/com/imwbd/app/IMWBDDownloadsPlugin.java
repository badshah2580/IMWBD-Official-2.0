package com.imwbd.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "IMWBDDownloads")
public class IMWBDDownloadsPlugin extends Plugin {
    private static final String PREFS_NAME = "imwbd_downloads_meta";
    private static final String FOLDER_NAME = "IMWBD Downloads";
    private static final long POLL_INTERVAL_MS = 800L;
    private static final int MAX_TABS = 8;
    private static final Pattern DIRECT_FILE_PATTERN = Pattern.compile(
        "\\.(mp4|mkv|webm|avi|mov|m4v|ts|zip|rar|7z|tar|gz|srt|ass|vtt|mp3|flac|m4a|pdf)(\\?.*)?$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern SUSPICIOUS_FILE_PATTERN = Pattern.compile(
        "\\.(bin|apk|exe|msi|bat|cmd|sh|scr|js|mjs|html|htm|php|asp|aspx|cgi|dat|tmp|blob|crdownload)(\\?.*)?$",
        Pattern.CASE_INSENSITIVE
    );

    private static boolean isIgnoredWebMime(String mimeType) {
        if (mimeType == null) return false;
        String m = mimeType.toLowerCase();
        return m.startsWith("text/html")
            || m.startsWith("application/xhtml")
            || m.startsWith("text/javascript")
            || m.startsWith("application/javascript")
            || m.startsWith("text/css")
            || m.startsWith("application/json");
    }

    private static boolean isClearlySafeMediaFile(String filename, String mimeType) {
        if (filename != null && SUSPICIOUS_FILE_PATTERN.matcher(filename).find()) {
            return false;
        }
        if (isIgnoredWebMime(mimeType)) {
            return false;
        }
        if (filename != null && DIRECT_FILE_PATTERN.matcher(filename).find()) {
            return true;
        }
        if (mimeType != null) {
            String m = mimeType.toLowerCase();
            if (m.startsWith("video/") || m.startsWith("audio/")) return true;
            if (m.equals("application/zip")
                || m.equals("application/x-zip-compressed")
                || m.equals("application/x-rar-compressed")
                || m.equals("application/vnd.rar")
                || m.equals("application/x-7z-compressed")
                || m.equals("application/x-matroska")
                || m.equals("application/pdf")) {
                return true;
            }
        }
        return false;
    }

    private static String formatApproxBytes(long bytes) {
        if (bytes <= 0) return "unknown size";
        double mb = bytes / (1024.0 * 1024.0);
        if (mb >= 1024) return String.format("%.2f GB", mb / 1024.0);
        if (mb >= 1) return String.format("%.1f MB", mb);
        return String.format("%.0f KB", Math.max(1.0, bytes / 1024.0));
    }

    private static final String[] AD_BLOCKED_HOST_TOKENS = new String[] {
        "doubleclick.", "googlesyndication.", "googleadservices.", "googletagmanager.",
        "google-analytics.", "adservice.google.", "admob.",
        "adsterra.", "highperformanceformat.", "highrevenuegate.", "profitablegate",
        "effectivegatecpm", "topcreativeformat", "effectiveratecpm", "profitableratecpm",
        "bauval.", "araplhn.", "bancadeltempoidea.", "directyp.",
        "propellerads.", "propush.", "monetag.", "al5sm.", "otieu.", "nap5k.",
        "libtl.", "grook.", "popads.", "popcash.", "adcash.", "acscdn.",
        "exoclick.", "exosrv.", "realsrv.", "juicyads.", "trafficjunky.", "trafficstars.",
        "clickadu.", "admaven.", "ad-maven.", "hilltopads.", "galaksion.", "evadav.",
        "richads.", "adspyglass.", "plugrush.", "bidvertiser.", "mgid.", "taboola.",
        "outbrain.", "revcontent.", "pubmatic.", "criteo.", "rubiconproject.", "adnxs.",
        "openx.", "unityads.", "applovin.", "inmobi.", "snvhost.", "a-ads.", "coinzilla.",
        "bitmedia.", "yllix.", "adskeeper.", "adform.", "smartadserver.", "yieldlove.",
        "infolinks.", "viglink.", "skimresources.",
        "notix.", "pushame.", "pushwhy.", "xml-v4.", "lzr.", "acint.", "yandex.",
        "fbevents.", "scorecardresearch.", "histats.", "statcounter.", "amung.us",
        "yadro.", "liveinternet.", "clarity.ms", "hotjar.", "adclick.", "adsrvr.",
        "adsystem.", "adtech.", "advertising.", "popunder", "clickadilla.", "rollerads.",
        "kadam.", "trafficforce.", "adxpansion.", "ero-advertising.", "bongacams.",
        "chaturbate.", "stripchat.", "livejasmin.", "camsoda.", "myfreecams.",
        "sexad.", "adultfriendfinder.", "theporndude.", "dtscout.", "tsyndicate.",
        "magsrv.", "pemsrv.", "awept.", "whos.amung.", "bvtpk.", "bm-ad.", "dolohen.",
        "pndn.", "trk.", "pubadx."
    };

    private static final Pattern AD_ZONE_PATH_PATTERN = Pattern.compile(
        "/(?:4|21|22)/[a-f0-9]{24,}|/afu\\.php|/popunder|/pop\\.js|/ads\\.js|/adserver|/invoke\\.js|/smartlink|/directlink|age[-_]?verif",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern AD_QUERY_PATTERN = Pattern.compile(
        "(?:^|[?&])(?:zoneid|bannerid|popunder|clickid|campaign_id|ad_unit)=",
        Pattern.CASE_INSENSITIVE
    );

    private static final String[] DOWNLOAD_WHITELIST_HOSTS = new String[] {
        "zhlaundry.com", "challenges.cloudflare.com", "hcaptcha.com",
        "recaptcha.net", "gstatic.com", "accounts.google.com",
        "drive.google.com", "drive.usercontent.google.com", "googleusercontent.com",
        "hubdrive.", "hubcloud.", "hubcdn.", "gdflix.", "vcloud.",
        "pixeldrain.", "gofile.", "mediafire.", "mega.nz", "1fichier.",
        "workers.dev", "r2.dev", "t.me", "telegram.org"
    };

    private static boolean isHostMatching(String host, String token) {
        if (host == null || host.isEmpty()) return false;
        if (token.endsWith(".")) {
            return host.startsWith(token) || host.contains("." + token) || host.equals(token.substring(0, token.length() - 1));
        }
        return host.equals(token) || host.endsWith("." + token) || host.contains(token);
    }

    private static boolean isOwnOrTrustedDownloadHost(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            String host = Uri.parse(url).getHost();
            if (host == null) return false;
            host = host.toLowerCase();
            if (host.equals("google.com") || host.endsWith(".google.com")) {
                String path = Uri.parse(url).getPath();
                if (path != null && (path.startsWith("/recaptcha") || path.startsWith("/uc") || path.startsWith("/drive"))) {
                    return true;
                }
            }
            for (String w : DOWNLOAD_WHITELIST_HOSTS) {
                if (w.endsWith(".")) {
                    if (host.startsWith(w) || host.contains("." + w)) return true;
                } else if (host.equals(w) || host.endsWith("." + w)) {
                    return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static final String[] SHORTENER_EXACT_DOMAINS = new String[] {
        "zhlaundry.com", "cuty.io", "cuty.link", "cuty.me", "cuty.to", "cutyion.com"
    };

    private static final String[] SHORTENER_PREFIX_TOKENS = new String[] {
        "shrinkearn.", "shrinkme."
    };

    private static volatile List<String> dynamicAllowedAdHosts = new ArrayList<>();

    private static String normalizeDomainToken(String raw) {
        if (raw == null) return "";
        String token = raw.trim().toLowerCase();
        if (token.isEmpty()) return "";
        if (token.startsWith("*.")) token = token.substring(2);
        if (token.startsWith("http://") || token.startsWith("https://")) {
            try {
                String h = Uri.parse(token).getHost();
                token = h != null ? h.toLowerCase() : "";
            } catch (Exception ignored) {
                return "";
            }
        } else {
            int slash = token.indexOf('/');
            if (slash >= 0) token = token.substring(0, slash);
            int q = token.indexOf('?');
            if (q >= 0) token = token.substring(0, q);
            int colon = token.indexOf(':');
            if (colon >= 0) token = token.substring(0, colon);
        }
        if (token.startsWith("www.")) token = token.substring(4);
        while (token.startsWith(".")) token = token.substring(1);
        while (token.endsWith(".")) token = token.substring(0, token.length() - 1);
        return token.contains(".") ? token : "";
    }

    private static boolean isAllowedAdStageHost(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            String host = Uri.parse(url).getHost();
            if (host == null) return false;
            host = host.toLowerCase();
            for (String domain : SHORTENER_EXACT_DOMAINS) {
                if (host.equals(domain) || host.endsWith("." + domain)) {
                    return true;
                }
            }
            for (String prefix : SHORTENER_PREFIX_TOKENS) {
                if (host.startsWith(prefix) || host.contains("." + prefix)) {
                    return true;
                }
            }
            List<String> extra = dynamicAllowedAdHosts;
            for (String domain : extra) {
                if (host.equals(domain) || host.endsWith("." + domain)) {
                    return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static boolean isBlockedAdUrl(String url, boolean isMainFrame) {
        if (url == null || url.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            if (host == null) return false;
            host = host.toLowerCase();

            if (isAllowedAdStageHost(url)) {
                return false;
            }
            if (isOwnOrTrustedDownloadHost(url)) {
                return false;
            }
            for (String token : AD_BLOCKED_HOST_TOKENS) {
                if (isHostMatching(host, token)) {
                    return true;
                }
            }
            if (host.startsWith("ads.") || host.startsWith("ad.") || host.startsWith("pop.")
                || host.startsWith("banner.") || host.startsWith("track.") || host.startsWith("analytics.")) {
                return true;
            }
            String path = uri.getPath();
            String query = uri.getQuery();
            if (path != null && AD_ZONE_PATH_PATTERN.matcher(path).find()) {
                return true;
            }
            if (!isMainFrame && query != null && AD_QUERY_PATTERN.matcher("?" + query).find()) {
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static WebResourceResponse emptyBlockedResponse() {
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            new java.io.ByteArrayInputStream(new byte[0])
        );
    }

    private static final String DOWNLOAD_AD_BLOCK_JS =
        "(function(){"
        + "try{"
        + "var id='imwbd-dl-adblock-css';"
        + "if(!document.getElementById(id)){"
        + "var s=document.createElement('style');s.id=id;"
        + "s.textContent='ins.adsbygoogle,[id^=\"div-gpt-ad\"],[id^=\"ad_\"],[id^=\"ad-\"],[class*=\"ad-banner\"],[class*=\"ad-box\"],[class*=\"ad-container\"],[class*=\"ad-slot\"],[class*=\"popunder\"],[data-ad-slot],[data-ad-client],a[href*=\"snvhost\" i],a[href*=\"adsterra\" i],a[href*=\"propeller\" i],a[href*=\"monetag\" i],a[href*=\"directyp\" i],a[href*=\"araplhn\" i],a[href*=\"bauval\" i],a[href*=\"bancadeltempoidea\" i],a[href*=\"popads\" i],a[href*=\"popcash\" i],a[href*=\"exoclick\" i],a[href*=\"clickadu\" i],a[href*=\"hilltopads\" i],a[href*=\"admaven\" i],a[href*=\"juicyads\" i],a[href*=\"age-verif\" i],iframe[src*=\"doubleclick\" i],iframe[src*=\"googlesyndication\" i],iframe[src*=\"snvhost\" i],iframe[src*=\"pop\" i],iframe[src*=\"ads\" i],img[src*=\"snvhost\" i],div[class*=\"sponsor\" i]{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;pointer-events:none!important;overflow:hidden!important;}';"
        + "(document.head||document.documentElement).appendChild(s);"
        + "}"
        + "var blockRe=/snvhost|doubleclick|googlesyndication|adsterra|propeller|monetag|directyp|araplhn|bauval|bancadeltempoidea|popads|popcash|exoclick|clickadu|hilltopads|admaven|juicyads|age[-_]?verif|\\/afu\\.php|\\/(?:4|21|22)\\/[a-f0-9]{24,}/i;"
        + "if(!window.__imwbdOpenPatched){"
        + "window.__imwbdOpenPatched=true;"
        + "var origOpen=window.open;"
        + "window.open=function(u){if(u&&blockRe.test(String(u))){return null;}return origOpen?origOpen.apply(this,arguments):null;};"
        + "}"
        + "document.querySelectorAll('a[href],img[src],iframe[src]').forEach(function(el){"
        + "var v=el.getAttribute('href')||el.getAttribute('src')||'';"
        + "if(v&&blockRe.test(v)){el.style.setProperty('display','none','important');el.style.setProperty('pointer-events','none','important');}"
        + "});"
        + "document.querySelectorAll('div,a,span').forEach(function(el){"
        + "var cs=window.getComputedStyle(el);"
        + "if(cs.position==='fixed'&&parseFloat(cs.zIndex||'0')>500&&parseFloat(cs.opacity||'1')<=0.05&&el.offsetWidth>=window.innerWidth*0.6&&el.offsetHeight>=window.innerHeight*0.6){"
        + "el.style.setProperty('pointer-events','none','important');el.style.setProperty('display','none','important');}"
        + "});"
        + "}catch(e){}"
        + "})();";

    private static class TabItem {
        final WebView webView;
        final String label;
        final boolean isPopup;
        volatile boolean allowsAds = false;
        boolean loadedAnyValidUrl = false;
        int progress = 10;

        TabItem(WebView webView, String label) {
            this(webView, label, false);
        }

        TabItem(WebView webView, String label, boolean isPopup) {
            this.webView = webView;
            this.label = label;
            this.isPopup = isPopup;
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<Long, long[]> lastSamples = new HashMap<>(); // id -> [bytes, timeMs]
    private final List<TabItem> tabs = new ArrayList<>();
    private int activeTabIndex = -1;
    private int nextTabNumber = 2;

    private Dialog viewerDialog;
    private FrameLayout webContainer;
    private HorizontalScrollView tabStripScroll;
    private LinearLayout tabStripInner;
    private ProgressBar viewerProgressBar;
    private TextView tabCountBadge;
    private String currentViewerTitle = "IMWBD Download";
    private boolean polling = false;

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            boolean hasActive = pollActiveDownloads();
            if (hasActive) {
                handler.postDelayed(this, POLL_INTERVAL_MS);
            } else {
                polling = false;
            }
        }
    };

    private static boolean isSafeHttpUrl(String raw) {
        if (raw == null || raw.trim().isEmpty()) return false;
        try {
            Uri uri = Uri.parse(raw.trim());
            String scheme = uri.getScheme();
            return "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
        } catch (Exception e) {
            return false;
        }
    }

    private static String sanitizeFilename(String raw) {
        if (raw == null) return "IMWBD_Download";
        String name = raw.trim();
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0 && slash < name.length() - 1) {
            name = name.substring(slash + 1);
        }
        name = name.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]", "_").replaceAll("\\.+$", "").trim();
        if (name.length() > 160) {
            name = name.substring(name.length() - 160);
        }
        return name.isEmpty() ? "IMWBD_Download" : name;
    }

    private int dp(Context ctx, int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                ctx.getResources().getDisplayMetrics()
            )
        );
    }

    private GradientDrawable roundedBg(Context ctx, int fillColor, int radiusDp, int strokeColor, int strokeDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fillColor);
        gd.setCornerRadius(dp(ctx, radiusDp));
        if (strokeDp > 0) {
            gd.setStroke(dp(ctx, strokeDp), strokeColor);
        }
        return gd;
    }

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void saveMeta(long downloadId, String title, String filename, String url, long startedAt) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("id", String.valueOf(downloadId));
            obj.put("title", title);
            obj.put("filename", filename);
            obj.put("url", url);
            obj.put("savePath", "Download/" + FOLDER_NAME + "/" + filename);
            obj.put("startedAt", startedAt);
            getPrefs().edit().putString(String.valueOf(downloadId), obj.toString()).apply();
        } catch (JSONException ignored) {
        }
    }

    private JSONObject readMeta(long downloadId) {
        String raw = getPrefs().getString(String.valueOf(downloadId), null);
        if (raw == null) return null;
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return null;
        }
    }

    private JSObject enqueueDownload(
        String url,
        String title,
        String explicitFilename,
        String contentDisposition,
        String mimeType,
        String userAgent,
        String cookies
    ) {
        Context ctx = getContext();
        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) {
            throw new IllegalStateException("DownloadManager unavailable");
        }

        String guessed = !TextUtils.isEmpty(explicitFilename)
            ? explicitFilename
            : URLUtil.guessFileName(url, contentDisposition, mimeType);
        String filename = sanitizeFilename(guessed);
        String cleanTitle = !TextUtils.isEmpty(title) ? title.trim() : filename;

        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
        req.setTitle(cleanTitle);
        req.setDescription("Saving to " + FOLDER_NAME);
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setAllowedOverMetered(true);
        req.setAllowedOverRoaming(true);

        if (!TextUtils.isEmpty(mimeType) && !mimeType.equalsIgnoreCase("application/octet-stream")) {
            req.setMimeType(mimeType);
        }
        if (!TextUtils.isEmpty(userAgent)) {
            req.addRequestHeader("User-Agent", userAgent);
        }
        if (!TextUtils.isEmpty(cookies)) {
            req.addRequestHeader("Cookie", cookies);
        }

        req.setDestinationInExternalPublicDir(
            Environment.DIRECTORY_DOWNLOADS,
            FOLDER_NAME + "/" + filename
        );

        long id = dm.enqueue(req);
        long now = System.currentTimeMillis();
        saveMeta(id, cleanTitle, filename, url, now);
        lastSamples.put(id, new long[]{0L, now});

        JSObject item = new JSObject();
        item.put("id", String.valueOf(id));
        item.put("title", cleanTitle);
        item.put("filename", filename);
        item.put("url", url);
        item.put("savePath", "Download/" + FOLDER_NAME + "/" + filename);
        item.put("receivedBytes", 0);
        item.put("totalBytes", 0);
        item.put("speedBps", 0);
        item.put("status", "queued");
        item.put("startedAt", now);
        item.put("updatedAt", now);
        item.put("source", "android");

        notifyListeners("downloadProgress", item);
        startPolling();
        return item;
    }

    private void startPolling() {
        if (polling) return;
        polling = true;
        handler.postDelayed(pollRunnable, 350L);
    }

    private JSObject buildSnapshot(Cursor c, JSONObject meta, long downloadId) {
        int statusCode = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
        long received = Math.max(0L, c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
        long total = Math.max(0L, c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)));
        long now = System.currentTimeMillis();

        String status;
        long speedBps = 0L;
        if (statusCode == DownloadManager.STATUS_SUCCESSFUL) {
            status = "completed";
            if (total == 0L) total = received;
            lastSamples.remove(downloadId);
        } else if (statusCode == DownloadManager.STATUS_FAILED) {
            status = "failed";
            lastSamples.remove(downloadId);
        } else if (statusCode == DownloadManager.STATUS_PAUSED) {
            status = "paused";
        } else if (statusCode == DownloadManager.STATUS_PENDING) {
            status = "queued";
        } else {
            status = "downloading";
            long[] prev = lastSamples.get(downloadId);
            if (prev != null) {
                long dt = Math.max(1L, now - prev[1]);
                if (dt >= 300L && received >= prev[0]) {
                    speedBps = ((received - prev[0]) * 1000L) / dt;
                    lastSamples.put(downloadId, new long[]{received, now});
                }
            } else {
                lastSamples.put(downloadId, new long[]{received, now});
            }
        }

        String title = meta != null ? meta.optString("title", "IMWBD Download") : "IMWBD Download";
        String filename = meta != null ? meta.optString("filename", "download") : "download";
        String url = meta != null ? meta.optString("url", "") : "";
        String savePath = meta != null ? meta.optString("savePath", "Download/" + FOLDER_NAME + "/" + filename)
            : "Download/" + FOLDER_NAME + "/" + filename;
        long startedAt = meta != null ? meta.optLong("startedAt", now) : now;

        JSObject out = new JSObject();
        out.put("id", String.valueOf(downloadId));
        out.put("title", title);
        out.put("filename", filename);
        out.put("url", url);
        out.put("savePath", savePath);
        out.put("receivedBytes", received);
        out.put("totalBytes", total);
        out.put("speedBps", speedBps);
        out.put("status", status);
        out.put("startedAt", startedAt);
        out.put("updatedAt", now);
        out.put("source", "android");
        if ("completed".equals(status)) {
            out.put("completedAt", now);
        }
        if ("failed".equals(status)) {
            int reasonIdx = c.getColumnIndex(DownloadManager.COLUMN_REASON);
            int reason = reasonIdx >= 0 ? c.getInt(reasonIdx) : 0;
            out.put("error", "Download failed (" + reason + ")");
        }
        return out;
    }

    private boolean pollActiveDownloads() {
        Context ctx = getContext();
        if (ctx == null) return false;
        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) return false;

        Map<String, ?> all = getPrefs().getAll();
        if (all.isEmpty()) return false;

        boolean hasActive = false;
        Iterator<String> it = all.keySet().iterator();
        while (it.hasNext()) {
            String key = it.next();
            long downloadId;
            try {
                downloadId = Long.parseLong(key);
            } catch (NumberFormatException e) {
                continue;
            }
            DownloadManager.Query q = new DownloadManager.Query().setFilterById(downloadId);
            try (Cursor c = dm.query(q)) {
                if (c != null && c.moveToFirst()) {
                    JSONObject meta = readMeta(downloadId);
                    JSObject snap = buildSnapshot(c, meta, downloadId);
                    String st = snap.getString("status", "");
                    notifyListeners("downloadProgress", snap);
                    if ("downloading".equals(st) || "queued".equals(st) || "paused".equals(st)) {
                        hasActive = true;
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return hasActive;
    }

    private void destroyWebView(WebView wv) {
        if (wv == null) return;
        try {
            if (webContainer != null) {
                webContainer.removeView(wv);
            }
            wv.stopLoading();
            wv.loadUrl("about:blank");
            wv.destroy();
        } catch (Exception ignored) {
        }
    }

    private void refreshTabStripUI() {
        Activity act = getActivity();
        if (act == null || tabStripInner == null || tabStripScroll == null) return;

        int count = tabs.size();
        if (tabCountBadge != null) {
            tabCountBadge.setText(String.valueOf(count));
            tabCountBadge.setVisibility(count > 1 ? View.VISIBLE : View.GONE);
        }

        // Only show the tab strip when more than one tab is open (e.g., popunder/ad opened)
        tabStripScroll.setVisibility(count > 1 ? View.VISIBLE : View.GONE);
        tabStripInner.removeAllViews();

        for (int i = 0; i < count; i++) {
            final int tabIdx = i;
            TabItem tab = tabs.get(i);
            boolean isActive = (i == activeTabIndex);

            LinearLayout chip = new LinearLayout(act);
            chip.setOrientation(LinearLayout.HORIZONTAL);
            chip.setGravity(Gravity.CENTER_VERTICAL);
            chip.setPadding(dp(act, 10), 0, dp(act, i == 0 ? 10 : 4), 0);
            int bgColor = isActive ? Color.parseColor("#00b7ba") : Color.parseColor("#1b2127");
            int strokeColor = isActive ? Color.parseColor("#00b7ba") : Color.parseColor("#2e3740");
            chip.setBackground(roundedBg(act, bgColor, 8, strokeColor, 1));
            LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(act, 30)
            );
            chipParams.setMargins(0, 0, dp(act, 6), 0);
            chip.setLayoutParams(chipParams);

            TextView labelView = new TextView(act);
            labelView.setText(tab.label);
            labelView.setTextColor(isActive ? Color.parseColor("#04171a") : Color.parseColor("#e9edf0"));
            labelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            labelView.setSingleLine(true);
            labelView.setOnClickListener(v -> switchToTab(tabIdx));
            chip.addView(labelView);

            // Allow closing extra tabs directly (keep Tab 1 intact so user never loses short-link progress)
            if (i > 0) {
                TextView closeChip = new TextView(act);
                closeChip.setText("×");
                closeChip.setTextColor(isActive ? Color.parseColor("#04171a") : Color.parseColor("#9aa4ad"));
                closeChip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
                closeChip.setGravity(Gravity.CENTER);
                LinearLayout.LayoutParams closeParams = new LinearLayout.LayoutParams(dp(act, 24), dp(act, 28));
                closeParams.setMargins(dp(act, 4), 0, 0, 0);
                closeChip.setLayoutParams(closeParams);
                closeChip.setOnClickListener(v -> closeTab(tabIdx));
                chip.addView(closeChip);
            }

            tabStripInner.addView(chip);
        }

        final HorizontalScrollView scrollRef = tabStripScroll;
        scrollRef.post(() -> {
            if (viewerDialog != null && scrollRef.isAttachedToWindow()) {
                scrollRef.fullScroll(View.FOCUS_RIGHT);
            }
        });
    }

    private void switchToTab(int index) {
        if (index < 0 || index >= tabs.size()) return;
        activeTabIndex = index;
        for (int i = 0; i < tabs.size(); i++) {
            WebView wv = tabs.get(i).webView;
            wv.setVisibility(i == activeTabIndex ? View.VISIBLE : View.GONE);
        }
        TabItem active = tabs.get(activeTabIndex);
        if (viewerProgressBar != null) {
            viewerProgressBar.setProgress(active.progress);
            viewerProgressBar.setVisibility(active.progress >= 100 ? View.GONE : View.VISIBLE);
        }
        refreshTabStripUI();
    }

    private void closeTab(int index) {
        if (index < 0 || index >= tabs.size()) return;
        if (tabs.size() <= 1) {
            dismissViewer();
            return;
        }
        TabItem removed = tabs.remove(index);
        destroyWebView(removed.webView);

        int nextActive;
        if (activeTabIndex == index) {
            nextActive = Math.max(0, index - 1);
        } else if (activeTabIndex > index) {
            nextActive = activeTabIndex - 1;
        } else {
            nextActive = activeTabIndex;
        }
        switchToTab(nextActive);
    }

    private void handleViewerBack() {
        if (activeTabIndex < 0 || activeTabIndex >= tabs.size()) {
            dismissViewer();
            return;
        }
        WebView activeWv = tabs.get(activeTabIndex).webView;
        if (activeWv.canGoBack()) {
            activeWv.goBack();
            return;
        }
        // Close popunder/ad tab and return immediately to previous tab WITHOUT reloading it
        if (tabs.size() > 1) {
            closeTab(activeTabIndex);
            return;
        }
        dismissViewer();
    }

    private WebView createTabWebView(Activity activity, final String tabLabel) {
        return createTabWebView(activity, tabLabel, false);
    }

    private WebView createTabWebView(Activity activity, final String tabLabel, final boolean isPopup) {
        WebView wv = new WebView(activity);
        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(true);
        // Prevent silent/auto background popunder windows in download link pages
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cm.setAcceptThirdPartyCookies(wv, true);
        }

        final TabItem item = new TabItem(wv, tabLabel, isPopup);

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                item.progress = newProgress;
                int idx = tabs.indexOf(item);
                if (idx == activeTabIndex && viewerProgressBar != null) {
                    viewerProgressBar.setProgress(newProgress);
                    viewerProgressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                }
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                if (webContainer == null || resultMsg == null) return false;
                if (!isUserGesture && !item.allowsAds) return false;
                // Cap open tabs to prevent runaway ad spam; reuse oldest extra tab if full
                if (tabs.size() >= MAX_TABS) {
                    closeTab(1);
                }
                String popupLabel = "Tab " + (nextTabNumber++);
                WebView newWv = createTabWebView(activity, popupLabel, true);
                int newIdx = tabs.size() - 1;
                switchToTab(newIdx);

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(newWv);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public void onCloseWindow(WebView window) {
                int idx = -1;
                for (int i = 0; i < tabs.size(); i++) {
                    if (tabs.get(i).webView == window) {
                        idx = i;
                        break;
                    }
                }
                if (idx >= 0) {
                    closeTab(idx);
                }
            }
        });

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (url != null && isSafeHttpUrl(url)) {
                    // Ads stay ON on own theme and configured shorteners; turn OFF on any destination download page
                    item.allowsAds = isAllowedAdStageHost(url);
                }
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    String reqUrl = request.getUrl().toString();
                    boolean isMain = request.isForMainFrame();
                    // Never block resources while the user is on their own theme or ShrinkEarn/Cuty/ShrinkMe
                    if (item.allowsAds && !isMain) {
                        return super.shouldInterceptRequest(view, request);
                    }
                    if (!isMain && isBlockedAdUrl(reqUrl, false)) {
                        return emptyBlockedResponse();
                    }
                    if (isMain && !item.allowsAds && isBlockedAdUrl(reqUrl, true)) {
                        return emptyBlockedResponse();
                    }
                } catch (Exception ignored) {
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String nextUrl = request.getUrl().toString();
                if (!isSafeHttpUrl(nextUrl)) {
                    // Block intent://, market://, and unknown external schemes safely
                    return true;
                }
                boolean nextIsAdStage = isAllowedAdStageHost(nextUrl);
                if (!nextIsAdStage && isBlockedAdUrl(nextUrl, request.isForMainFrame())) {
                    // Close newly spawned ad popup tab immediately so user stays on download host
                    if (item.isPopup && !item.loadedAnyValidUrl) {
                        activity.runOnUiThread(() -> {
                            int idx = tabs.indexOf(item);
                            if (idx > 0) closeTab(idx);
                        });
                    }
                    return true;
                }
                // Block non-gesture redirects to unrelated unknown third-party sites inside destination download pages
                if (request.isForMainFrame()
                    && !item.allowsAds
                    && !nextIsAdStage
                    && !request.hasGesture()
                    && item.loadedAnyValidUrl
                    && !DIRECT_FILE_PATTERN.matcher(nextUrl).find()
                    && !isOwnOrTrustedDownloadHost(nextUrl)) {
                    try {
                        String curUrl = view.getUrl();
                        String curHost = curUrl != null ? Uri.parse(curUrl).getHost() : null;
                        String nextHost = Uri.parse(nextUrl).getHost();
                        if (curHost != null && nextHost != null && !curHost.equalsIgnoreCase(nextHost)) {
                            return true;
                        }
                    } catch (Exception ignored) {
                    }
                }
                if (DIRECT_FILE_PATTERN.matcher(nextUrl).find()) {
                    try {
                        String cookies = CookieManager.getInstance().getCookie(nextUrl);
                        enqueueDownload(
                            nextUrl,
                            currentViewerTitle,
                            null,
                            null,
                            null,
                            settings.getUserAgentString(),
                            cookies
                        );
                        dismissViewer();
                        notifyListeners("openDownloads", new JSObject());
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                item.allowsAds = nextIsAdStage;
                item.loadedAnyValidUrl = true;
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && isSafeHttpUrl(url)) {
                    item.loadedAnyValidUrl = true;
                    boolean allowHere = isAllowedAdStageHost(url);
                    item.allowsAds = allowHere;
                    // Never strip ads on IMWBD's theme or ShrinkEarn/Cuty/ShrinkMe shorteners
                    if (!allowHere) {
                        view.evaluateJavascript(DOWNLOAD_AD_BLOCK_JS, null);
                    }
                }
            }
        });

        wv.setDownloadListener((dlUrl, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (!isSafeHttpUrl(dlUrl)) return;
            if (isIgnoredWebMime(mimetype)) return;

            String guessedName = sanitizeFilename(URLUtil.guessFileName(dlUrl, contentDisposition, mimetype));
            Runnable startNow = () -> {
                try {
                    String cookies = CookieManager.getInstance().getCookie(dlUrl);
                    enqueueDownload(dlUrl, currentViewerTitle, guessedName, contentDisposition, mimetype, userAgent, cookies);
                    dismissViewer();
                    notifyListeners("openDownloads", new JSObject());
                } catch (Exception ignored) {
                }
            };

            if (isClearlySafeMediaFile(guessedName, mimetype)) {
                startNow.run();
                return;
            }

            // Never silently auto-download ad/junk binaries such as .bin or .apk
            activity.runOnUiThread(() -> {
                if (activity.isFinishing()) return;
                new AlertDialog.Builder(activity)
                    .setTitle("Allow Download?")
                    .setMessage(
                        guessedName + " (" + formatApproxBytes(contentLength) + ")\n\n"
                        + "This file is not a recognized video or archive. Only download it if you tapped this link."
                    )
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Download", (d, w) -> startNow.run())
                    .show();
            });
        });

        tabs.add(item);
        if (webContainer != null) {
            webContainer.addView(wv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
        }
        return wv;
    }

    private void dismissViewer() {
        Activity act = getActivity();
        if (act == null) return;
        act.runOnUiThread(() -> {
            for (TabItem tab : tabs) {
                destroyWebView(tab.webView);
            }
            tabs.clear();
            activeTabIndex = -1;
            nextTabNumber = 2;
            webContainer = null;
            tabStripScroll = null;
            tabStripInner = null;
            viewerProgressBar = null;
            tabCountBadge = null;

            if (viewerDialog != null) {
                try {
                    if (viewerDialog.isShowing()) {
                        viewerDialog.dismiss();
                    }
                } catch (Exception ignored) {
                }
                viewerDialog = null;
            }
        });
    }

    @PluginMethod
    public void openViewer(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "Preparing Download");
        if (!isSafeHttpUrl(url)) {
            call.reject("Invalid URL");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        List<String> parsedHosts = new ArrayList<>();
        JSArray hostsArr = call.getArray("allowAdsHosts");
        if (hostsArr != null) {
            for (int i = 0; i < hostsArr.length(); i++) {
                try {
                    String norm = normalizeDomainToken(hostsArr.getString(i));
                    if (!norm.isEmpty() && !parsedHosts.contains(norm)) {
                        parsedHosts.add(norm);
                    }
                } catch (Exception ignored) {
                }
            }
        }
        dynamicAllowedAdHosts = parsedHosts;

        activity.runOnUiThread(() -> {
            dismissViewer();
            currentViewerTitle = TextUtils.isEmpty(title) ? "IMWBD Download" : title.trim();

            Dialog dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_NoActionBar);
            Window window = dialog.getWindow();
            if (window != null) {
                window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
                window.setStatusBarColor(Color.parseColor("#0e1215"));
                window.setNavigationBarColor(Color.parseColor("#0e1215"));
            }

            LinearLayout root = new LinearLayout(activity);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.parseColor("#0e1215"));
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Insets sys = insets.getInsets(WindowInsets.Type.systemBars());
                    v.setPadding(sys.left, sys.top, sys.right, sys.bottom);
                } else {
                    v.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom()
                    );
                }
                return insets;
            });

            // Minimal top bar with Back, plain title (NO URL / address bar), tab count badge, and Close
            LinearLayout topBar = new LinearLayout(activity);
            topBar.setOrientation(LinearLayout.HORIZONTAL);
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(Color.parseColor("#151a1e"));
            topBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(activity, 52)
            ));
            topBar.setPadding(dp(activity, 6), 0, dp(activity, 6), 0);

            TextView backBtn = new TextView(activity);
            backBtn.setText("←");
            backBtn.setTextColor(Color.parseColor("#e9edf0"));
            backBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
            backBtn.setGravity(Gravity.CENTER);
            backBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(activity, 44), dp(activity, 44)));

            TextView titleView = new TextView(activity);
            titleView.setText(currentViewerTitle);
            titleView.setTextColor(Color.parseColor("#e9edf0"));
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            titleView.setSingleLine(true);
            titleView.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            titleParams.setMargins(dp(activity, 6), 0, dp(activity, 6), 0);
            titleView.setLayoutParams(titleParams);

            TextView badge = new TextView(activity);
            badge.setText("1");
            badge.setTextColor(Color.parseColor("#00b7ba"));
            badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            badge.setGravity(Gravity.CENTER);
            badge.setBackground(roundedBg(activity, Color.parseColor("#1b2127"), 7, Color.parseColor("#00b7ba"), 1));
            badge.setVisibility(View.GONE);
            LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(dp(activity, 28), dp(activity, 26));
            badgeParams.setMargins(0, 0, dp(activity, 4), 0);
            badge.setLayoutParams(badgeParams);
            badge.setOnClickListener(v -> {
                if (tabs.size() > 1) {
                    // Quick-toggle back to Main tab (index 0) or last popup tab
                    switchToTab(activeTabIndex == 0 ? tabs.size() - 1 : 0);
                }
            });

            TextView closeBtn = new TextView(activity);
            closeBtn.setText("✕");
            closeBtn.setTextColor(Color.parseColor("#e9edf0"));
            closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
            closeBtn.setGravity(Gravity.CENTER);
            closeBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(activity, 44), dp(activity, 44)));

            topBar.addView(backBtn);
            topBar.addView(titleView);
            topBar.addView(badge);
            topBar.addView(closeBtn);

            // Slim multi-tab strip (shown automatically when popunder/new tabs open — NO URLs shown!)
            HorizontalScrollView stripScroll = new HorizontalScrollView(activity);
            stripScroll.setHorizontalScrollBarEnabled(false);
            stripScroll.setBackgroundColor(Color.parseColor("#111519"));
            stripScroll.setVisibility(View.GONE);
            stripScroll.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(activity, 40)
            ));

            LinearLayout stripInner = new LinearLayout(activity);
            stripInner.setOrientation(LinearLayout.HORIZONTAL);
            stripInner.setGravity(Gravity.CENTER_VERTICAL);
            stripInner.setPadding(dp(activity, 10), 0, dp(activity, 10), 0);
            stripInner.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            stripScroll.addView(stripInner);

            ProgressBar progressBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
            progressBar.setMax(100);
            progressBar.setProgress(10);
            progressBar.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 3)));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                progressBar.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#00b7ba")));
            }

            FrameLayout container = new FrameLayout(activity);
            container.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

            root.addView(topBar);
            root.addView(stripScroll);
            root.addView(progressBar);
            root.addView(container);
            dialog.setContentView(root);

            webContainer = container;
            tabStripScroll = stripScroll;
            tabStripInner = stripInner;
            viewerProgressBar = progressBar;
            tabCountBadge = badge;
            viewerDialog = dialog;

            WebView mainWv = createTabWebView(activity, "Main");
            switchToTab(0);

            backBtn.setOnClickListener(v -> handleViewerBack());
            closeBtn.setOnClickListener(v -> dismissViewer());

            dialog.setOnKeyListener((d, keyCode, event) -> {
                if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                    handleViewerBack();
                    return true;
                }
                return false;
            });

            dialog.show();
            if (!tabs.isEmpty()) {
                tabs.get(0).allowsAds = isAllowedAdStageHost(url);
            }
            mainWv.loadUrl(url);

            JSObject ok = new JSObject();
            ok.put("ok", true);
            call.resolve(ok);
        });
    }

    @PluginMethod
    public void closeViewer(PluginCall call) {
        dismissViewer();
        call.resolve();
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        String url = call.getString("url", "");
        if (!isSafeHttpUrl(url)) {
            call.reject("Invalid URL");
            return;
        }
        String title = call.getString("title", "IMWBD Download");
        String filename = call.getString("filename", null);
        String userAgent = call.getString("userAgent", null);
        String cookies = call.getString("cookies", CookieManager.getInstance().getCookie(url));
        String mimeType = call.getString("mimeType", null);

        try {
            JSObject entry = enqueueDownload(url, title, filename, null, mimeType, userAgent, cookies);
            call.resolve(entry);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Unable to start download");
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        String idStr = call.getString("id", "");
        try {
            long id = Long.parseLong(idStr);
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) dm.remove(id);
            getPrefs().edit().remove(idStr).apply();
            lastSamples.remove(id);
        } catch (Exception ignored) {
        }
        JSObject ok = new JSObject();
        ok.put("ok", true);
        call.resolve(ok);
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String idStr = call.getString("id", "");
        boolean opened = false;
        try {
            long id = Long.parseLong(idStr);
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                Uri fileUri = dm.getUriForDownloadedFile(id);
                if (fileUri != null) {
                    String mime = dm.getMimeTypeForDownloadedFile(id);
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    intent.setDataAndType(fileUri, TextUtils.isEmpty(mime) ? "*/*" : mime);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(Intent.createChooser(intent, "Open with"));
                    opened = true;
                }
            }
        } catch (Exception ignored) {
        }
        JSObject res = new JSObject();
        res.put("ok", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openDownloadsFolder(PluginCall call) {
        boolean opened = false;
        try {
            Intent intent = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            opened = true;
        } catch (Exception ignored) {
        }
        JSObject res = new JSObject();
        res.put("ok", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void getDownloads(PluginCall call) {
        JSArray items = new JSArray();
        boolean hasActive = false;
        DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm != null) {
            Map<String, ?> all = getPrefs().getAll();
            for (String key : all.keySet()) {
                long downloadId;
                try {
                    downloadId = Long.parseLong(key);
                } catch (NumberFormatException e) {
                    continue;
                }
                DownloadManager.Query q = new DownloadManager.Query().setFilterById(downloadId);
                try (Cursor c = dm.query(q)) {
                    if (c != null && c.moveToFirst()) {
                        JSObject snap = buildSnapshot(c, readMeta(downloadId), downloadId);
                        String st = snap.getString("status", "");
                        if ("downloading".equals(st) || "queued".equals(st) || "paused".equals(st)) {
                            hasActive = true;
                        }
                        items.put(snap);
                    }
                } catch (Exception ignored) {
                }
            }
        }
        if (hasActive) {
            startPolling();
        }
        JSObject out = new JSObject();
        out.put("items", items);
        call.resolve(out);
    }

    @PluginMethod
    public void setLandscapeFullscreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            ((MainActivity) activity).setLandscapeFullscreenMode(enabled);
        } else if (activity != null) {
            activity.runOnUiThread(() ->
                activity.setRequestedOrientation(
                    enabled
                        ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                )
            );
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @Override
    protected void handleOnDestroy() {
        handler.removeCallbacksAndMessages(null);
        polling = false;
        dismissViewer();
        super.handleOnDestroy();
    }
}
