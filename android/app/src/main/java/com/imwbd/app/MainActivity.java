package com.imwbd.app;

import android.app.UiModeManager;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    private FrameLayout customFullscreenContainer;
    private View customFullscreenView;
    private WebChromeClient.CustomViewCallback customFullscreenCallback;
    private boolean exitingCustomFullscreen = false;
    private int savedCutoutMode = -1;

    private boolean isAndroidTvDevice() {
        try {
            UiModeManager uiModeManager = (UiModeManager) getSystemService(UI_MODE_SERVICE);
            if (uiModeManager != null
                && uiModeManager.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) {
                return true;
            }
            PackageManager pm = getPackageManager();
            if (pm != null && pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public void setLandscapeFullscreenMode(boolean enabled) {
        runOnUiThread(() -> {
            Window window = getWindow();
            if (enabled) {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                if (window != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        WindowManager.LayoutParams lp = window.getAttributes();
                        if (savedCutoutMode == -1) {
                            savedCutoutMode = lp.layoutInDisplayCutoutMode;
                        }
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
            } else {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                if (window != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && savedCutoutMode != -1) {
                        WindowManager.LayoutParams lp = window.getAttributes();
                        lp.layoutInDisplayCutoutMode = savedCutoutMode;
                        window.setAttributes(lp);
                        savedCutoutMode = -1;
                    }
                    WindowCompat.setDecorFitsSystemWindows(window, true);
                    WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, window.getDecorView());
                    if (controller != null) {
                        controller.show(WindowInsetsCompat.Type.systemBars());
                    }
                }
            }
        });
    }

    private void enterCustomFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        runOnUiThread(() -> {
            if (customFullscreenView != null) {
                if (callback != null) {
                    try {
                        callback.onCustomViewHidden();
                    } catch (Exception ignored) {
                    }
                }
                return;
            }
            Window window = getWindow();
            if (window == null) {
                if (callback != null) callback.onCustomViewHidden();
                return;
            }
            ViewGroup decorView = (ViewGroup) window.getDecorView();
            FrameLayout container = new FrameLayout(this);
            container.setBackgroundColor(Color.BLACK);
            container.setFitsSystemWindows(false);
            container.setPadding(0, 0, 0, 0);
            container.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            container.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            decorView.addView(container);

            customFullscreenContainer = container;
            customFullscreenView = view;
            customFullscreenCallback = callback;

            setLandscapeFullscreenMode(true);
        });
    }

    private void exitCustomFullscreen() {
        runOnUiThread(() -> {
            if (exitingCustomFullscreen) return;
            exitingCustomFullscreen = true;
            try {
                if (customFullscreenContainer != null) {
                    Window window = getWindow();
                    if (window != null) {
                        ViewGroup decorView = (ViewGroup) window.getDecorView();
                        decorView.removeView(customFullscreenContainer);
                    }
                    customFullscreenContainer.removeAllViews();
                    customFullscreenContainer = null;
                }
                customFullscreenView = null;
                WebChromeClient.CustomViewCallback cb = customFullscreenCallback;
                customFullscreenCallback = null;
                if (cb != null) {
                    try {
                        cb.onCustomViewHidden();
                    } catch (Exception ignored) {
                    }
                }
                setLandscapeFullscreenMode(false);
            } finally {
                exitingCustomFullscreen = false;
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(IMWBDDownloadsPlugin.class);
        registerPlugin(IMWBDLiveTvPlugin.class);
        super.onCreate(savedInstanceState);

        if (bridge != null && bridge.getWebView() != null) {
            final boolean isTv = isAndroidTvDevice();
            bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public boolean isTv() {
                    return isTv;
                }
            }, "IMWBDNativeTv");

            if (isTv) {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }

            bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
                @Override
                public void onShowCustomView(View view, CustomViewCallback callback) {
                    enterCustomFullscreen(view, callback);
                }

                @Override
                public void onHideCustomView() {
                    exitCustomFullscreen();
                }
            });
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (customFullscreenView != null) {
                    exitCustomFullscreen();
                    return;
                }

                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }

                webView.evaluateJavascript(
                    "(function(){ try { if (typeof window.__imwbdHandleBack === 'function') { return window.__imwbdHandleBack() ? 'handled' : 'exit'; } return 'fallback'; } catch(e) { return 'fallback'; } })()",
                    value -> {
                        if ("\"handled\"".equals(value)) {
                            return;
                        }
                        if ("\"fallback\"".equals(value) && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                );
            }
        });
    }

    @Override
    public void onDestroy() {
        if (customFullscreenView != null) {
            exitCustomFullscreen();
        } else {
            setLandscapeFullscreenMode(false);
        }
        super.onDestroy();
    }
}
