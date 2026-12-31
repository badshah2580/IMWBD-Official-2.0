package com.imwbd.app;

import android.app.Activity;
import android.app.Dialog;
import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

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
import java.util.List;
import java.util.Locale;
import java.util.Map;

@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "IMWBDLiveTv")
public class IMWBDLiveTvPlugin extends Plugin {
    private static final String USER_AGENT =
        "Mozilla/5.0 (Linux; Android 13; IMWBD) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final String SITE_REFERER = "https://imwbd.xyz/";
    private static final long CONTROLS_HIDE_DELAY_MS = 4500L;

    private static class ChannelItem {
        final String name;
        final String group;
        final String url;

        ChannelItem(String name, String group, String url) {
            this.name = name;
            this.group = group;
            this.url = url;
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<ChannelItem> playlist = new ArrayList<>();
    private int currentIndex = 0;
    private int resizeModeIndex = 0; // 0=FIT, 1=ZOOM (Fill), 2=FILL (Stretch)

    private Dialog playerDialog;
    private ExoPlayer exoPlayer;
    private PlayerView playerView;
    private FrameLayout overlayChrome;
    private TextView titleView;
    private TextView subtitleView;
    private TextView liveBadgeView;
    private TextView scaleButtonView;
    private LinearLayout loadingView;
    private TextView loadingTextView;
    private LinearLayout errorView;
    private TextView errorCodeView;
    private TextView errorMsgView;

    private boolean triedHttpFallback = false;
    private boolean triedProgressiveFallback = false;
    private boolean chromeVisible = true;
    private boolean wasPlayingBeforePause = false;
    private final Runnable hideChromeRunnable = this::hideChrome;

    private int dp(Context ctx, int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            ctx.getResources().getDisplayMetrics()
        ));
    }

    private boolean isSafeStreamUrl(String url) {
        if (url == null || url.trim().isEmpty()) return false;
        try {
            Uri uri = Uri.parse(url.trim());
            String scheme = uri.getScheme();
            return "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isAndroidTv(Activity activity) {
        try {
            UiModeManager um = (UiModeManager) activity.getSystemService(Context.UI_MODE_SERVICE);
            if (um != null && um.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) {
                return true;
            }
            PackageManager pm = activity.getPackageManager();
            if (pm != null && pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private boolean isLikelyProgressive(String url) {
        String lower = url.toLowerCase(Locale.ROOT);
        int q = lower.indexOf('?');
        String path = q >= 0 ? lower.substring(0, q) : lower;
        return path.endsWith(".mp4")
            || path.endsWith(".webm")
            || path.endsWith(".mkv")
            || path.endsWith(".mov")
            || path.endsWith(".mp3")
            || path.endsWith(".m4a");
    }

    private boolean isLikelyHls(String url) {
        String lower = url.toLowerCase(Locale.ROOT);
        int q = lower.indexOf('?');
        String path = q >= 0 ? lower.substring(0, q) : lower;
        return path.endsWith(".m3u8") || lower.contains("m3u8") || !isLikelyProgressive(url);
    }

    private GradientDrawable roundedBg(Context ctx, int fillColor, int strokeColor, int strokeDp, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(ctx, radiusDp));
        if (strokeDp > 0) {
            d.setStroke(dp(ctx, strokeDp), strokeColor);
        }
        return d;
    }

    private TextView makeActionButton(Context ctx, String text, int fillColor, int textColor, int strokeColor) {
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(textColor);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setTypeface(null, Typeface.BOLD);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(ctx, 14), dp(ctx, 8), dp(ctx, 14), dp(ctx, 8));
        tv.setMinimumHeight(dp(ctx, 40));
        tv.setBackground(roundedBg(ctx, fillColor, strokeColor, strokeColor != 0 ? 1 : 0, 10));
        tv.setFocusable(true);
        tv.setClickable(true);
        return tv;
    }

    private void showChrome() {
        chromeVisible = true;
        if (overlayChrome != null) {
            overlayChrome.setVisibility(View.VISIBLE);
        }
        mainHandler.removeCallbacks(hideChromeRunnable);
        if (errorView == null || errorView.getVisibility() != View.VISIBLE) {
            mainHandler.postDelayed(hideChromeRunnable, CONTROLS_HIDE_DELAY_MS);
        }
    }

    private void hideChrome() {
        if (errorView != null && errorView.getVisibility() == View.VISIBLE) {
            return;
        }
        chromeVisible = false;
        if (overlayChrome != null) {
            overlayChrome.setVisibility(View.GONE);
        }
    }

    private void toggleChrome() {
        if (chromeVisible) {
            hideChrome();
        } else {
            showChrome();
        }
    }

    private void applyFullscreenBars(Dialog dialog) {
        Window window = dialog.getWindow();
        if (window == null) return;
        window.setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        window.setLayout(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        );
        window.addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }
        WindowCompat.setDecorFitsSystemWindows(window, false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void setActivityLandscape(Activity activity, boolean landscape) {
        if (activity == null) return;
        if (isAndroidTv(activity)) {
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            return;
        }
        activity.setRequestedOrientation(
            landscape
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        );
    }

    private void toggleManualRotation(Activity activity) {
        if (activity == null || isAndroidTv(activity)) return;
        int orientation = activity.getResources().getConfiguration().orientation;
        boolean isLandscape = orientation == Configuration.ORIENTATION_LANDSCAPE;
        activity.setRequestedOrientation(
            isLandscape
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        );
        showChrome();
    }

    @PluginMethod
    public void play(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String title = call.getString("title", "Live TV");
        String group = call.getString("group", "");
        int requestedIndex = call.getInt("index", 0);

        List<ChannelItem> incoming = new ArrayList<>();
        JSArray arr = call.getArray("channels");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    JSONObject obj = arr.getJSONObject(i);
                    String cUrl = obj.optString("url", "").trim();
                    if (!isSafeStreamUrl(cUrl)) continue;
                    String cName = obj.optString("name", "Channel").trim();
                    String cGroup = obj.optString("group", "").trim();
                    incoming.add(new ChannelItem(cName.isEmpty() ? "Channel" : cName, cGroup, cUrl));
                } catch (JSONException ignored) {
                }
            }
        }

        if (incoming.isEmpty()) {
            if (!isSafeStreamUrl(rawUrl)) {
                call.reject("Invalid stream URL.");
                return;
            }
            incoming.add(new ChannelItem(title, group, rawUrl.trim()));
            requestedIndex = 0;
        } else {
            if (requestedIndex < 0 || requestedIndex >= incoming.size()) {
                int matchIdx = 0;
                for (int i = 0; i < incoming.size(); i++) {
                    if (incoming.get(i).url.equals(rawUrl.trim())) {
                        matchIdx = i;
                        break;
                    }
                }
                requestedIndex = matchIdx;
            }
        }

        final int startIndex = requestedIndex;
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            call.reject("Activity unavailable.");
            return;
        }

        activity.runOnUiThread(() -> {
            playlist.clear();
            playlist.addAll(incoming);
            currentIndex = startIndex;
            ensureDialogAndPlayer(activity);
            if (isAndroidTv(activity)) {
                setActivityLandscape(activity, true);
            }
            if (playerDialog != null && !playerDialog.isShowing()) {
                Window w = playerDialog.getWindow();
                if (w != null) {
                    w.setFlags(
                        WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                        WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                    );
                }
                playerDialog.show();
                applyFullscreenBars(playerDialog);
            }
            if (playerView != null) {
                playerView.onResume();
            }
            loadCurrentChannel(false, false);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(this::closePlayerInternal);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private void ensureDialogAndPlayer(Activity activity) {
        if (playerDialog != null && exoPlayer != null) {
            return;
        }

        Dialog dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setCancelable(true);

        FrameLayout root = new FrameLayout(activity);
        root.setBackgroundColor(Color.BLACK);
        root.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        PlayerView pv;
        try {
            pv = (PlayerView) LayoutInflater.from(activity)
                .inflate(R.layout.imwbd_livetv_player, root, false);
        } catch (Exception e) {
            pv = new PlayerView(activity);
        }
        pv.setUseController(false);
        pv.setShutterBackgroundColor(Color.BLACK);
        pv.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        pv.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        pv.setOnClickListener(v -> toggleChrome());
        root.addView(pv);

        // Loading Overlay
        LinearLayout loading = new LinearLayout(activity);
        loading.setOrientation(LinearLayout.VERTICAL);
        loading.setGravity(Gravity.CENTER);
        loading.setBackgroundColor(Color.argb(140, 0, 0, 0));
        ProgressBar pb = new ProgressBar(activity);
        if (pb.getIndeterminateDrawable() != null) {
            pb.getIndeterminateDrawable().setTint(Color.parseColor("#00b7ba"));
        }
        loading.addView(pb, new LinearLayout.LayoutParams(dp(activity, 44), dp(activity, 44)));
        TextView lt = new TextView(activity);
        lt.setText("Connecting to live stream...");
        lt.setTextColor(Color.WHITE);
        lt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        lt.setPadding(0, dp(activity, 12), 0, 0);
        loading.addView(lt);
        loading.setVisibility(View.GONE);
        root.addView(loading, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Error Overlay (shows actual Media3 error code + HTTP status + message)
        LinearLayout errWrap = new LinearLayout(activity);
        errWrap.setOrientation(LinearLayout.VERTICAL);
        errWrap.setGravity(Gravity.CENTER);
        errWrap.setBackgroundColor(Color.argb(190, 0, 0, 0));
        errWrap.setPadding(dp(activity, 24), dp(activity, 24), dp(activity, 24), dp(activity, 24));

        LinearLayout errCard = new LinearLayout(activity);
        errCard.setOrientation(LinearLayout.VERTICAL);
        errCard.setGravity(Gravity.CENTER_HORIZONTAL);
        errCard.setPadding(dp(activity, 22), dp(activity, 20), dp(activity, 22), dp(activity, 20));
        errCard.setBackground(roundedBg(activity, Color.parseColor("#0e151b"), Color.parseColor("#2d3c46"), 1, 14));

        TextView errTitle = new TextView(activity);
        errTitle.setText("Stream Unavailable");
        errTitle.setTextColor(Color.parseColor("#f5b50a"));
        errTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        errTitle.setTypeface(null, Typeface.BOLD);
        errCard.addView(errTitle);

        TextView errCode = new TextView(activity);
        errCode.setTextColor(Color.parseColor("#5ef2f5"));
        errCode.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        errCode.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        errCode.setGravity(Gravity.CENTER);
        errCode.setPadding(dp(activity, 10), dp(activity, 5), dp(activity, 10), dp(activity, 5));
        errCode.setBackground(roundedBg(activity, Color.parseColor("#13282c"), Color.parseColor("#00b7ba"), 1, 8));
        LinearLayout.LayoutParams codeLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        codeLp.topMargin = dp(activity, 10);
        errCard.addView(errCode, codeLp);

        TextView errMsg = new TextView(activity);
        errMsg.setTextColor(Color.argb(220, 255, 255, 255));
        errMsg.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        errMsg.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams msgLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        msgLp.topMargin = dp(activity, 8);
        errCard.addView(errMsg, msgLp);

        LinearLayout errBtns = new LinearLayout(activity);
        errBtns.setOrientation(LinearLayout.HORIZONTAL);
        errBtns.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams errBtnsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        errBtnsLp.topMargin = dp(activity, 14);

        TextView retryBtn = makeActionButton(
            activity,
            "Retry",
            Color.parseColor("#00b7ba"),
            Color.parseColor("#04171a"),
            0
        );
        retryBtn.setOnClickListener(v -> loadCurrentChannel(false, false));
        errBtns.addView(retryBtn);

        TextView errNextBtn = makeActionButton(
            activity,
            "Next Channel",
            Color.parseColor("#1f2c35"),
            Color.WHITE,
            Color.parseColor("#3a4b56")
        );
        LinearLayout.LayoutParams nextLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        nextLp.leftMargin = dp(activity, 10);
        errNextBtn.setOnClickListener(v -> switchChannel(1));
        errBtns.addView(errNextBtn, nextLp);

        errCard.addView(errBtns, errBtnsLp);
        errWrap.addView(errCard, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        errWrap.setVisibility(View.GONE);
        root.addView(errWrap, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Top & Bottom Chrome Overlay
        FrameLayout chrome = new FrameLayout(activity);
        chrome.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Top bar
        LinearLayout topBar = new LinearLayout(activity);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(activity, 16), dp(activity, 14), dp(activity, 16), dp(activity, 18));
        GradientDrawable topGrad = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.argb(210, 0, 0, 0), Color.TRANSPARENT}
        );
        topBar.setBackground(topGrad);

        TextView backBtn = makeActionButton(
            activity,
            "← Back",
            Color.argb(170, 20, 30, 38),
            Color.WHITE,
            Color.argb(90, 255, 255, 255)
        );
        backBtn.setOnClickListener(v -> closePlayerInternal());
        topBar.addView(backBtn);

        LinearLayout infoBox = new LinearLayout(activity);
        infoBox.setOrientation(LinearLayout.VERTICAL);
        infoBox.setPadding(dp(activity, 14), 0, dp(activity, 14), 0);
        LinearLayout titleRow = new LinearLayout(activity);
        titleRow.setOrientation(LinearLayout.HORIZONTAL);
        titleRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvTitle = new TextView(activity);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setSingleLine(true);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        titleRow.addView(tvTitle, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        ));

        TextView liveBadge = new TextView(activity);
        liveBadge.setText("LIVE");
        liveBadge.setTextColor(Color.WHITE);
        liveBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        liveBadge.setTypeface(null, Typeface.BOLD);
        liveBadge.setPadding(dp(activity, 7), dp(activity, 2), dp(activity, 7), dp(activity, 2));
        liveBadge.setBackground(roundedBg(activity, Color.parseColor("#dc2626"), 0, 0, 5));
        LinearLayout.LayoutParams liveLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        liveLp.leftMargin = dp(activity, 8);
        liveBadge.setVisibility(View.GONE);
        titleRow.addView(liveBadge, liveLp);

        infoBox.addView(titleRow);

        TextView tvSub = new TextView(activity);
        tvSub.setTextColor(Color.argb(190, 255, 255, 255));
        tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tvSub.setSingleLine(true);
        tvSub.setEllipsize(TextUtils.TruncateAt.END);
        infoBox.addView(tvSub);

        topBar.addView(infoBox, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        ));

        TextView scaleBtn = makeActionButton(
            activity,
            "Fit",
            Color.argb(170, 20, 30, 38),
            Color.WHITE,
            Color.argb(90, 255, 255, 255)
        );
        scaleBtn.setOnClickListener(v -> cycleResizeMode());
        topBar.addView(scaleBtn);

        if (!isAndroidTv(activity)) {
            TextView rotateBtn = makeActionButton(
                activity,
                "⟳",
                Color.argb(170, 20, 30, 38),
                Color.WHITE,
                Color.argb(90, 255, 255, 255)
            );
            rotateBtn.setContentDescription("Rotate screen");
            LinearLayout.LayoutParams rotLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            rotLp.leftMargin = dp(activity, 8);
            rotateBtn.setOnClickListener(v -> toggleManualRotation(activity));
            topBar.addView(rotateBtn, rotLp);
        }

        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP
        );
        chrome.addView(topBar, topLp);

        // Bottom bar (Prev / Next channel)
        LinearLayout bottomBar = new LinearLayout(activity);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER);
        bottomBar.setPadding(dp(activity, 16), dp(activity, 18), dp(activity, 16), dp(activity, 16));
        GradientDrawable botGrad = new GradientDrawable(
            GradientDrawable.Orientation.BOTTOM_TOP,
            new int[]{Color.argb(210, 0, 0, 0), Color.TRANSPARENT}
        );
        bottomBar.setBackground(botGrad);

        TextView prevBtn = makeActionButton(
            activity,
            "‹ Prev Channel",
            Color.argb(180, 20, 30, 38),
            Color.WHITE,
            Color.argb(90, 255, 255, 255)
        );
        prevBtn.setOnClickListener(v -> switchChannel(-1));
        bottomBar.addView(prevBtn);

        TextView reloadBtn = makeActionButton(
            activity,
            "↻ Reload",
            Color.argb(180, 20, 30, 38),
            Color.parseColor("#00b7ba"),
            Color.parseColor("#00b7ba")
        );
        LinearLayout.LayoutParams midLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        midLp.leftMargin = dp(activity, 10);
        midLp.rightMargin = dp(activity, 10);
        reloadBtn.setOnClickListener(v -> loadCurrentChannel(false, false));
        bottomBar.addView(reloadBtn, midLp);

        TextView nextBtn = makeActionButton(
            activity,
            "Next Channel ›",
            Color.argb(180, 20, 30, 38),
            Color.WHITE,
            Color.argb(90, 255, 255, 255)
        );
        nextBtn.setOnClickListener(v -> switchChannel(1));
        bottomBar.addView(nextBtn);

        FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        );
        chrome.addView(bottomBar, botLp);
        root.addView(chrome);

        dialog.setContentView(root);
        dialog.setOnDismissListener(d -> releasePlayerAndRestore());
        dialog.setOnKeyListener((d, keyCode, event) -> {
            if (event.getAction() != KeyEvent.ACTION_DOWN) return false;
            if (keyCode == KeyEvent.KEYCODE_BACK) {
                closePlayerInternal();
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_CHANNEL_UP || keyCode == KeyEvent.KEYCODE_PAGE_UP) {
                switchChannel(-1);
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN || keyCode == KeyEvent.KEYCODE_PAGE_DOWN) {
                switchChannel(1);
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) {
                if (!chromeVisible) {
                    showChrome();
                    return true;
                }
            } else if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT && !chromeVisible) {
                switchChannel(-1);
                return true;
            } else if (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && !chromeVisible) {
                switchChannel(1);
                return true;
            }
            showChrome();
            return false;
        });

        // Build Media3 ExoPlayer with cross-protocol HTTP/HTTPS support and browser User-Agent
        DefaultHttpDataSource.Factory httpFactory = createHttpDataSourceFactory();
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 50_000, 2_500, 5_000)
            .build();

        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(activity)
            .setEnableDecoderFallback(true);

        ExoPlayer player = new ExoPlayer.Builder(activity, renderersFactory)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory))
            .setLoadControl(loadControl)
            .build();

        player.addListener(new Player.Listener() {
            @Override
            public void onRenderedFirstFrame() {
                if (loadingView != null) loadingView.setVisibility(View.GONE);
                if (errorView != null) errorView.setVisibility(View.GONE);
                if (liveBadgeView != null) liveBadgeView.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_BUFFERING) {
                    if (loadingView != null) loadingView.setVisibility(View.VISIBLE);
                    if (loadingTextView != null) loadingTextView.setText("Buffering live stream...");
                    if (liveBadgeView != null) liveBadgeView.setVisibility(View.GONE);
                } else if (playbackState == Player.STATE_READY) {
                    if (loadingView != null) loadingView.setVisibility(View.GONE);
                    if (errorView != null) errorView.setVisibility(View.GONE);
                    if (liveBadgeView != null) liveBadgeView.setVisibility(View.VISIBLE);
                    showChrome();
                } else if (playbackState == Player.STATE_ENDED) {
                    if (liveBadgeView != null) liveBadgeView.setVisibility(View.GONE);
                    showError("PLAYBACK_ENDED", "Stream ended unexpectedly. Tap Retry to reconnect.");
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                ChannelItem ch = getCurrentChannel();
                if (ch != null && !triedHttpFallback && ch.url.toLowerCase(Locale.ROOT).startsWith("https://")) {
                    // Some IPTV hosts list https:// even when serving plain http://
                    triedHttpFallback = true;
                    String httpUrl = "http://" + ch.url.substring(8);
                    prepareUrl(httpUrl, !triedProgressiveFallback && isLikelyHls(httpUrl));
                    return;
                }
                if (ch != null && !triedProgressiveFallback) {
                    // Retry with alternate extractor mode (HLS <-> Progressive) before failing
                    triedProgressiveFallback = true;
                    prepareUrl(ch.url, !isLikelyHls(ch.url));
                    return;
                }

                String errorCode = formatErrorCode(error);
                String errorDetail = formatErrorDetail(error);
                showError(errorCode, errorDetail);

                JSObject payload = new JSObject();
                if (ch != null) {
                    payload.put("url", ch.url);
                    payload.put("name", ch.name);
                }
                payload.put("code", errorCode);
                payload.put("message", errorDetail);
                notifyListeners("playerError", payload);
            }
        });

        pv.setPlayer(player);

        playerDialog = dialog;
        exoPlayer = player;
        playerView = pv;
        overlayChrome = chrome;
        titleView = tvTitle;
        subtitleView = tvSub;
        liveBadgeView = liveBadge;
        scaleButtonView = scaleBtn;
        loadingView = loading;
        loadingTextView = lt;
        errorView = errWrap;
        errorCodeView = errCode;
        errorMsgView = errMsg;
    }

    private DefaultHttpDataSource.Factory createHttpDataSourceFactory() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept", "*/*");
        headers.put("Referer", SITE_REFERER);
        return new DefaultHttpDataSource.Factory()
            .setUserAgent(USER_AGENT)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(15_000)
            .setDefaultRequestProperties(headers);
    }

    private String formatErrorCode(PlaybackException error) {
        String name = error.getErrorCodeName();
        int numeric = error.errorCode;
        Throwable cause = error.getCause();
        if (cause instanceof HttpDataSource.InvalidResponseCodeException) {
            int httpCode = ((HttpDataSource.InvalidResponseCodeException) cause).responseCode;
            return name + " (HTTP " + httpCode + ")";
        }
        return name + " (" + numeric + ")";
    }

    private String formatErrorDetail(PlaybackException error) {
        Throwable cause = error.getCause();
        if (cause instanceof HttpDataSource.InvalidResponseCodeException) {
            HttpDataSource.InvalidResponseCodeException irc =
                (HttpDataSource.InvalidResponseCodeException) cause;
            String rm = irc.responseMessage != null && !irc.responseMessage.isEmpty()
                ? " " + irc.responseMessage
                : "";
            return "Server returned HTTP " + irc.responseCode + rm + ".";
        }
        if (cause != null && cause.getMessage() != null && !cause.getMessage().trim().isEmpty()) {
            return cause.getMessage().trim();
        }
        String msg = error.getMessage();
        return (msg != null && !msg.trim().isEmpty())
            ? msg.trim()
            : "Unable to play this stream.";
    }

    private ChannelItem getCurrentChannel() {
        if (playlist.isEmpty() || currentIndex < 0 || currentIndex >= playlist.size()) {
            return null;
        }
        return playlist.get(currentIndex);
    }

    private void switchChannel(int delta) {
        if (playlist.isEmpty()) return;
        currentIndex = (currentIndex + delta + playlist.size()) % playlist.size();
        loadCurrentChannel(false, false);
        ChannelItem ch = getCurrentChannel();
        if (ch != null) {
            JSObject payload = new JSObject();
            payload.put("url", ch.url);
            payload.put("name", ch.name);
            payload.put("group", ch.group);
            payload.put("index", currentIndex);
            notifyListeners("channelChanged", payload);
        }
    }

    private void loadCurrentChannel(boolean httpFallback, boolean progFallback) {
        ChannelItem ch = getCurrentChannel();
        if (ch == null || exoPlayer == null) return;

        triedHttpFallback = httpFallback;
        triedProgressiveFallback = progFallback;

        if (titleView != null) titleView.setText(ch.name);
        if (subtitleView != null) {
            String count = playlist.size() > 1 ? " · " + (currentIndex + 1) + " / " + playlist.size() : "";
            subtitleView.setText((ch.group.isEmpty() ? "Live TV" : ch.group) + count);
        }
        if (liveBadgeView != null) liveBadgeView.setVisibility(View.GONE);
        if (errorView != null) errorView.setVisibility(View.GONE);
        if (loadingView != null) loadingView.setVisibility(View.VISIBLE);
        if (loadingTextView != null) loadingTextView.setText("Connecting to live stream...");
        showChrome();

        boolean useHls = progFallback ? !isLikelyHls(ch.url) : isLikelyHls(ch.url);
        prepareUrl(ch.url, useHls);
    }

    private void prepareUrl(String url, boolean useHls) {
        if (exoPlayer == null) return;
        try {
            DefaultHttpDataSource.Factory httpFactory = createHttpDataSourceFactory();
            MediaSource mediaSource;
            if (useHls) {
                MediaItem item = new MediaItem.Builder()
                    .setUri(Uri.parse(url))
                    .setMimeType(MimeTypes.APPLICATION_M3U8)
                    .build();
                mediaSource = new HlsMediaSource.Factory(httpFactory)
                    .setAllowChunklessPreparation(false)
                    .createMediaSource(item);
            } else {
                MediaItem item = MediaItem.fromUri(Uri.parse(url));
                mediaSource = new ProgressiveMediaSource.Factory(httpFactory)
                    .createMediaSource(item);
            }
            exoPlayer.stop();
            exoPlayer.setMediaSource(mediaSource);
            exoPlayer.prepare();
            exoPlayer.setPlayWhenReady(true);
        } catch (Exception e) {
            showError("PLAYER_INIT_ERROR", e.getMessage() != null ? e.getMessage() : "Could not initialize stream.");
        }
    }

    private void showError(String code, String message) {
        if (loadingView != null) loadingView.setVisibility(View.GONE);
        if (liveBadgeView != null) liveBadgeView.setVisibility(View.GONE);
        if (errorCodeView != null) errorCodeView.setText(code);
        if (errorMsgView != null) errorMsgView.setText(message);
        if (errorView != null) errorView.setVisibility(View.VISIBLE);
        mainHandler.removeCallbacks(hideChromeRunnable);
        if (overlayChrome != null) overlayChrome.setVisibility(View.VISIBLE);
        chromeVisible = true;
    }

    private void cycleResizeMode() {
        resizeModeIndex = (resizeModeIndex + 1) % 3;
        if (playerView == null || scaleButtonView == null) return;
        if (resizeModeIndex == 0) {
            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
            scaleButtonView.setText("Fit");
        } else if (resizeModeIndex == 1) {
            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_ZOOM);
            scaleButtonView.setText("Fill");
        } else {
            playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FILL);
            scaleButtonView.setText("Stretch");
        }
        showChrome();
    }

    private void closePlayerInternal() {
        mainHandler.removeCallbacks(hideChromeRunnable);
        Dialog d = playerDialog;
        if (d != null && d.isShowing()) {
            d.dismiss();
        } else {
            releasePlayerAndRestore();
        }
    }

    private void releasePlayerAndRestore() {
        mainHandler.removeCallbacks(hideChromeRunnable);
        if (exoPlayer != null) {
            try {
                exoPlayer.stop();
                exoPlayer.release();
            } catch (Exception ignored) {
            }
            exoPlayer = null;
        }
        if (playerView != null) {
            playerView.setPlayer(null);
            playerView = null;
        }
        playerDialog = null;
        overlayChrome = null;
        titleView = null;
        subtitleView = null;
        liveBadgeView = null;
        scaleButtonView = null;
        loadingView = null;
        loadingTextView = null;
        errorView = null;
        errorCodeView = null;
        errorMsgView = null;

        Activity activity = getActivity();
        if (activity != null) {
            setActivityLandscape(activity, false);
        }
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (exoPlayer != null && playerDialog != null && playerDialog.isShowing()) {
            wasPlayingBeforePause = exoPlayer.getPlayWhenReady();
            exoPlayer.setPlayWhenReady(false);
        }
        if (playerView != null) {
            playerView.onPause();
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (playerView != null && playerDialog != null && playerDialog.isShowing()) {
            playerView.onResume();
        }
        if (exoPlayer != null && playerDialog != null && playerDialog.isShowing() && wasPlayingBeforePause) {
            exoPlayer.setPlayWhenReady(true);
            applyFullscreenBars(playerDialog);
        }
    }

    @Override
    protected void handleOnDestroy() {
        closePlayerInternal();
        super.handleOnDestroy();
    }
}
