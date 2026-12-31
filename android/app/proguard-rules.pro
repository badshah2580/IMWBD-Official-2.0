# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# --- IMWBD release hardening additions ---
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}

-keep class com.imwbd.app.** { *; }

-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

-keep class org.apache.cordova.** { *; }
-dontwarn org.apache.cordova.**

# --- Media3 / ExoPlayer HLS keep rules ---
-keep class androidx.media3.** { *; }
-keep interface androidx.media3.** { *; }
-dontwarn androidx.media3.**
-keep class com.google.common.** { *; }
-dontwarn com.google.common.**
-keepclassmembers class * implements androidx.media3.exoplayer.source.MediaSource$Factory {
    public <init>(...);
}
-keepclassmembers class * extends androidx.media3.exoplayer.video.VideoRendererEventListener { *; }
-keepclassmembers class * extends androidx.media3.exoplayer.audio.AudioRendererEventListener { *; }
-keep class androidx.media3.exoplayer.hls.** { *; }
-keep class androidx.media3.exoplayer.source.** { *; }
-keep class androidx.media3.datasource.** { *; }
-keep class androidx.media3.extractor.** { *; }
-keep class androidx.media3.ui.** { *; }

