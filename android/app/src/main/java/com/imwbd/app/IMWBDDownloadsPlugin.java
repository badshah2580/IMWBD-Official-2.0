package com.imwbd.app;

import android.app.Activity;
import android.app.Dialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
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

import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "IMWBDDownloads")
public class IMWBDDownloadsPlugin extends Plugin {
    private static final String PREFS_NAME = "imwbd_downloads_meta";
    private static final String FOLDER_NAME = "IMWBD Downloads";
    private static final long POLL_INTERVAL_MS = 800L;
    private static final Pattern DIRECT_FILE_PATTERN = Pattern.compile(
        "\\.(mp4|mkv|webm|avi|mov|zip|rar|7z|srt|ass)(\\?.*)?$",
        Pattern.CASE_INSENSITIVE
    );

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<Long, long[]> lastSamples = new HashMap<>(); // id -> [bytes, timeMs]
    private Dialog viewerDialog;
    private WebView viewerWebView;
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

    private void dismissViewer() {
        Activity act = getActivity();
        if (act == null) return;
        act.runOnUiThread(() -> {
            if (viewerWebView != null) {
                try {
                    viewerWebView.stopLoading();
                    viewerWebView.loadUrl("about:blank");
                    viewerWebView.destroy();
                } catch (Exception ignored) {
                }
                viewerWebView = null;
            }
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

        activity.runOnUiThread(() -> {
            dismissViewer();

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

            // Minimal top bar with Back, plain title (NO URL / address bar), and Close button
            LinearLayout topBar = new LinearLayout(activity);
            topBar.setOrientation(LinearLayout.HORIZONTAL);
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(Color.parseColor("#151a1e"));
            int barHeight = dp(activity, 52);
            topBar.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, barHeight));
            topBar.setPadding(dp(activity, 8), 0, dp(activity, 8), 0);

            TextView backBtn = new TextView(activity);
            backBtn.setText("←");
            backBtn.setTextColor(Color.parseColor("#e9edf0"));
            backBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
            backBtn.setGravity(Gravity.CENTER);
            backBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(activity, 44), dp(activity, 44)));

            TextView titleView = new TextView(activity);
            titleView.setText(TextUtils.isEmpty(title) ? "IMWBD Download" : title);
            titleView.setTextColor(Color.parseColor("#e9edf0"));
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            titleView.setSingleLine(true);
            titleView.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            titleParams.setMargins(dp(activity, 8), 0, dp(activity, 8), 0);
            titleView.setLayoutParams(titleParams);

            TextView closeBtn = new TextView(activity);
            closeBtn.setText("✕");
            closeBtn.setTextColor(Color.parseColor("#e9edf0"));
            closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
            closeBtn.setGravity(Gravity.CENTER);
            closeBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(activity, 44), dp(activity, 44)));

            topBar.addView(backBtn);
            topBar.addView(titleView);
            topBar.addView(closeBtn);

            ProgressBar progressBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
            progressBar.setMax(100);
            progressBar.setProgress(10);
            progressBar.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 3)));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                progressBar.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#00b7ba")));
            }

            FrameLayout webContainer = new FrameLayout(activity);
            webContainer.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

            WebView wv = new WebView(activity);
            WebSettings settings = wv.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setSupportMultipleWindows(false);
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

            wv.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onProgressChanged(WebView view, int newProgress) {
                    progressBar.setProgress(newProgress);
                    progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                }
            });

            wv.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    String nextUrl = request.getUrl().toString();
                    if (!isSafeHttpUrl(nextUrl)) {
                        return true;
                    }
                    if (DIRECT_FILE_PATTERN.matcher(nextUrl).find()) {
                        try {
                            String cookies = CookieManager.getInstance().getCookie(nextUrl);
                            enqueueDownload(nextUrl, title, null, null, null, settings.getUserAgentString(), cookies);
                            dismissViewer();
                            notifyListeners("openDownloads", new JSObject());
                        } catch (Exception ignored) {
                        }
                        return true;
                    }
                    return false;
                }
            });

            wv.setDownloadListener((dlUrl, userAgent, contentDisposition, mimetype, contentLength) -> {
                if (!isSafeHttpUrl(dlUrl)) return;
                try {
                    String cookies = CookieManager.getInstance().getCookie(dlUrl);
                    enqueueDownload(dlUrl, title, null, contentDisposition, mimetype, userAgent, cookies);
                    dismissViewer();
                    notifyListeners("openDownloads", new JSObject());
                } catch (Exception ignored) {
                }
            });

            webContainer.addView(wv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            root.addView(topBar);
            root.addView(progressBar);
            root.addView(webContainer);
            dialog.setContentView(root);

            backBtn.setOnClickListener(v -> {
                if (wv.canGoBack()) {
                    wv.goBack();
                } else {
                    dismissViewer();
                }
            });
            closeBtn.setOnClickListener(v -> dismissViewer());

            dialog.setOnKeyListener((d, keyCode, event) -> {
                if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                    if (wv.canGoBack()) {
                        wv.goBack();
                    } else {
                        dismissViewer();
                    }
                    return true;
                }
                return false;
            });

            viewerWebView = wv;
            viewerDialog = dialog;
            dialog.show();
            wv.loadUrl(url);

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

    @Override
    protected void handleOnDestroy() {
        handler.removeCallbacksAndMessages(null);
        polling = false;
        dismissViewer();
        super.handleOnDestroy();
    }
}
