package nl.iptvspeler.tv;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.util.Rational;
import android.app.UiModeManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.view.WindowInsets;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.SurfaceView;
import android.widget.FrameLayout;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.InputStream;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Map;

/**
 * IBStv voor Google TV / Android TV en Android-telefoons.
 * Op een tv: liggend, bediening met de afstandsbediening.
 * Op een telefoon: staand en dwars, bediening met de vinger.
 * De speler zelf is dezelfde als op Windows; deze activity toont hem
 * schermvullend, regelt de verbinding met de IPTV-server en geeft de
 * knoppen van de afstandsbediening door.
 */
public class MainActivity extends Activity {
    // https: dan mag de app versleuteling gebruiken (IBStv-account). Het oude http-adres dient alleen nog om
    // eenmalig de opgeslagen gegevens (logins, voortgang, instellingen) mee te verhuizen.
    static final String ORIGIN = "https://iptv.local/";
    static final String OLD_ORIGIN = "http://iptv.local/";
    static final String PROXY_BASE = ORIGIN + "proxy?url=";
    private WebView web;
    private NativePlayer player;
    private boolean tv;
    static final String VERSION = "1.5.2";
    private CastBridge cast;
    // Beeld in beeld: speelt er iets, en in welke verhouding?
    private volatile boolean playing;
    private volatile int vidW = 16, vidH = 9;
    private FrameLayout root;
    private boolean immersiveOn = false;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        tv = isTv();
        Window win = getWindow();
        if (tv) {
            win.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } else {
            win.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            win.setStatusBarColor(Color.rgb(8, 11, 24));
            win.setNavigationBarColor(Color.rgb(8, 11, 24));
            win.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            setRequestedOrientation(browseOrientation());
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + (tv ? " IBStvTV/" : " IBStvPhone/") + VERSION);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (!url.startsWith(ORIGIN) && !url.startsWith(OLD_ORIGIN)) return null;   // zenderlogo's en posters gewoon laden
                return handle(req);
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url == null) return true;
                if (url.startsWith(ORIGIN) || url.startsWith(OLD_ORIGIN)) return false;
                // Links naar buiten (privacybeleid, supportpagina) in de browser openen
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
                }
                return true;
            }
        });

        // Onder de WebView: het beeld van de ingebouwde speler van de tv.
        root = new FrameLayout(this);
        root.setBackgroundColor(tv ? Color.BLACK : Color.rgb(8, 11, 24));
        if (!tv) {
            // Android 15+ tekent apps tot in de randen: ruimte houden voor de statusbalk, navigatiebalk en het toetsenbord.
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @SuppressWarnings("deprecation")
                public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                    // Volledig scherm: het beeld mag tot in alle randen (ook langs de camera)
                    if (immersiveOn) { v.setPadding(0, 0, 0, 0); return in.consumeSystemWindowInsets(); }
                    v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                            in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                    return in.consumeSystemWindowInsets();
                }
            });
        }
        SurfaceView surface = new SurfaceView(this);
        surface.setVisibility(View.GONE);
        root.addView(surface, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        player = new NativePlayer(this, surface);
        root.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            public void onLayoutChange(View v, int l, int t, int r, int b, int ol, int ot, int or, int ob) {
                if (r - l != or - ol || b - t != ob - ot) player.refit();
            }
        });
        web.addJavascriptInterface(player, "IBSPlayer");
        web.addJavascriptInterface(new AppBridge(), "IBSApp");
        registerInstallReceiver();
        if (!tv) {
            cast = CastBridge.create(this);
            if (cast != null) web.addJavascriptInterface(cast, "IBSCast");
        }
        setContentView(root);
        web.requestFocus(View.FOCUS_DOWN);
        boolean moved = getSharedPreferences("ibs", MODE_PRIVATE).getBoolean("https", false);
        if (!moved) web.loadUrl(OLD_ORIGIN + "__migrate");
        else if (state == null || web.restoreState(state) == null) web.loadUrl(ORIGIN);
    }

    private boolean isTv() {
        UiModeManager m = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        if (m != null && m.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return true;
        PackageManager pm = getPackageManager();
        return pm.hasSystemFeature("android.software.leanback") || pm.hasSystemFeature("android.hardware.type.television");
    }

    /** Bladeren: staand op een telefoon, vrij draaien op een tablet. */
    private int browseOrientation() {
        return getResources().getConfiguration().smallestScreenWidthDp < 600
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                : ActivityInfo.SCREEN_ORIENTATION_FULL_USER;
    }

    // Eenmalig: alles uit de opslag van het oude http-adres meenemen naar het nieuwe https-adres
    static final String MIGRATE = "<!doctype html><meta charset=utf-8><body style=\"background:#080b18\"><script>"
            + "try{var o={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);o[k]=localStorage.getItem(k);}IBSApp.stash(JSON.stringify(o));}"
            + "catch(e){try{IBSApp.stash('{}')}catch(x){}}location.replace('" + "https://iptv.local/" + "');</script>";

    // ---------- Updates: zelf de nieuwste APK van GitHub halen, controleren en de installatie starten ----------
    // Android installeert een update alleen als hij met dezelfde sleutel is ondertekend als deze app.
    static final String UPDATE_JSON = "https://github.com/kevinschouten88-web/ibstv/releases/download/android-latest/version.json";
    static final String UPDATE_PREFIX = "https://github.com/kevinschouten88-web/ibstv/releases/download/";
    static final String ACTION_INSTALL = "nl.iptvspeler.tv.INSTALL_STATUS";
    private volatile boolean updCancel;
    private android.content.BroadcastReceiver installReceiver;

    private void js(final String code) { runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); }); }
    private static String q(String s) { return org.json.JSONObject.quote(s == null ? "" : s); }
    private File updFile() { File d = new File(getCacheDir(), "update"); d.mkdirs(); return new File(d, "IBStv.apk"); }

    private void registerInstallReceiver() {
        installReceiver = new android.content.BroadcastReceiver() {
            @Override public void onReceive(android.content.Context c, Intent i) {
                int st = i.getIntExtra(android.content.pm.PackageInstaller.EXTRA_STATUS, -999);
                if (st == android.content.pm.PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); try { startActivity(confirm); } catch (Exception e) { js("window.ibsUpd&&ibsUpd('error'," + q("Installeren kon niet starten.") + ")"); } }
                } else if (st == android.content.pm.PackageInstaller.STATUS_SUCCESS) {
                    js("window.ibsUpd&&ibsUpd('installed')");
                } else if (st == android.content.pm.PackageInstaller.STATUS_FAILURE_ABORTED) {
                    js("window.ibsUpd&&ibsUpd('aborted')");
                } else {
                    String m = i.getStringExtra(android.content.pm.PackageInstaller.EXTRA_STATUS_MESSAGE);
                    js("window.ibsUpd&&ibsUpd('error'," + q("Installeren is niet gelukt" + (m != null ? " (" + m + ")" : "") + ".") + ")");
                }
            }
        };
        android.content.IntentFilter f = new android.content.IntentFilter(ACTION_INSTALL);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(installReceiver, f, android.content.Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(installReceiver, f);
    }

    private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }

    private void installApk(File f) {
        try {
            android.content.pm.PackageInstaller pi = getPackageManager().getPackageInstaller();
            android.content.pm.PackageInstaller.SessionParams p = new android.content.pm.PackageInstaller.SessionParams(android.content.pm.PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(getPackageName());
            int id = pi.createSession(p);
            try (android.content.pm.PackageInstaller.Session s = pi.openSession(id)) {
                try (InputStream in = new java.io.FileInputStream(f); java.io.OutputStream out = s.openWrite("ibstv.apk", 0, f.length())) {
                    byte[] buf = new byte[65536]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    s.fsync(out);
                }
                Intent i = new Intent(ACTION_INSTALL).setPackage(getPackageName());
                int fl = android.app.PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? android.app.PendingIntent.FLAG_MUTABLE : 0);
                s.commit(android.app.PendingIntent.getBroadcast(this, id, i, fl).getIntentSender());
            }
        } catch (Exception e) {
            js("window.ibsUpd&&ibsUpd('error'," + q("Installeren is niet gelukt: " + e.getMessage()) + ")");
        }
    }

    /** Voor JavaScript als window.IBSApp. */
    public final class AppBridge {
        @android.webkit.JavascriptInterface public void updateCheck() {
            new Thread(() -> {
                try {
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(UPDATE_JSON + "?t=" + System.currentTimeMillis()).openConnection();
                    c.setConnectTimeout(15000); c.setReadTimeout(20000); c.setUseCaches(false);
                    if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                    java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                    try (InputStream in = c.getInputStream()) { byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0 && bo.size() < 65536) bo.write(buf, 0, n); }
                    js("window.ibsUpd&&ibsUpd('info'," + q(bo.toString("UTF-8")) + ")");
                } catch (Exception e) {
                    js("window.ibsUpd&&ibsUpd('checkfail'," + q("Controleren op updates lukte niet. Controleer je internet.") + ")");
                }
            }).start();
        }
        @android.webkit.JavascriptInterface public void updateDownload(final String url, final String sha, final String sizeStr) {
            updCancel = false;
            new Thread(() -> {
                File f = updFile();
                try {
                    if (url == null || !url.startsWith(UPDATE_PREFIX) || sha == null || sha.length() != 64) throw new Exception("Ongeldige update.");
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    c.setConnectTimeout(15000); c.setReadTimeout(30000);
                    if (c.getResponseCode() != 200) throw new Exception("Downloaden lukte niet (HTTP " + c.getResponseCode() + ").");
                    long total = c.getContentLengthLong(); if (total <= 0) { try { total = Long.parseLong(sizeStr); } catch (Exception e) { total = 0; } }
                    java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                    try (InputStream in = c.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(f)) {
                        byte[] buf = new byte[65536]; long done = 0, last = 0; int n;
                        while ((n = in.read(buf)) > 0) {
                            if (updCancel) throw new InterruptedException();
                            out.write(buf, 0, n); md.update(buf, 0, n); done += n;
                            long now = android.os.SystemClock.uptimeMillis();
                            if (now - last > 250) { last = now; js("window.ibsUpd&&ibsUpd('progress'," + done + "," + total + ")"); }
                        }
                    }
                    if (!hex(md.digest()).equalsIgnoreCase(sha)) { f.delete(); throw new Exception("Het gedownloade bestand klopt niet. Probeer het opnieuw."); }
                    js("window.ibsUpd&&ibsUpd('ready')");
                } catch (InterruptedException e) {
                    f.delete(); js("window.ibsUpd&&ibsUpd('cancelled')");
                } catch (Exception e) {
                    f.delete(); js("window.ibsUpd&&ibsUpd('error'," + q(e.getMessage() == null ? "Downloaden lukte niet." : e.getMessage()) + ")");
                }
            }).start();
        }
        @android.webkit.JavascriptInterface public void updateCancel() { updCancel = true; }
        @android.webkit.JavascriptInterface public String updateInstall() {
            final File f = updFile();
            if (!f.exists()) return "missing";
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
                    return "perm";
                } catch (Exception e) { /* tv zonder dit scherm: gewoon proberen, Android vraagt het dan zelf */ }
            }
            new Thread(() -> installApk(f)).start();
            return "ok";
        }
        @android.webkit.JavascriptInterface public void stash(String json) {
            try {
                java.io.FileOutputStream o = openFileOutput("migrate.json", MODE_PRIVATE);
                o.write(json.getBytes("UTF-8")); o.close();
            } catch (Exception ignored) {}
            getSharedPreferences("ibs", MODE_PRIVATE).edit().putBoolean("https", true).apply();
        }
        @android.webkit.JavascriptInterface public String unstash() {
            java.io.File f = new java.io.File(getFilesDir(), "migrate.json");
            if (!f.exists()) return "";
            try {
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                in.close(); f.delete();
                return bo.toString("UTF-8");
            } catch (Exception e) { return ""; }
        }
        @android.webkit.JavascriptInterface public void immersive(final boolean on) {
            if (tv) return;
            runOnUiThread(new Runnable() { public void run() {
                View d = getWindow().getDecorView();
                immersiveOn = on;
                // Naast het beeld zwart, niet de donkerblauwe achtergrond van de app
                root.setBackgroundColor(on ? Color.BLACK : Color.rgb(8, 11, 24));
                if (Build.VERSION.SDK_INT >= 28) {
                    WindowManager.LayoutParams a = getWindow().getAttributes();
                    a.layoutInDisplayCutoutMode = on ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                            : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                    getWindow().setAttributes(a);
                }
                if (on) {
                    d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    // Kijken: meteen liggend (beide kanten op, met de sensor)
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                } else {
                    setRequestedOrientation(browseOrientation());
                    d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
                root.requestApplyInsets();
            } });
        }

        /** Speelt er iets? Dan gaat de app bij wegvegen naar beeld in beeld. */
        @android.webkit.JavascriptInterface public void setPlaying(final boolean on, final int w, final int h) {
            if (tv) return;
            playing = on;
            if (w > 0 && h > 0) { vidW = w; vidH = h; }
            runOnUiThread(new Runnable() { public void run() { updatePip(); } });
        }
    }

    /* ---------- Beeld in beeld ---------- */

    private boolean pipSupported() {
        return !tv && Build.VERSION.SDK_INT >= 26 && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private PictureInPictureParams pipParams() {
        float r = vidW / (float) vidH;
        int w = vidW, h = vidH;
        if (r > 2.39f) { w = 239; h = 100; } else if (r < 1 / 2.39f) { w = 100; h = 239; }
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(w, h));
        if (Build.VERSION.SDK_INT >= 31) { b.setAutoEnterEnabled(playing); b.setSeamlessResizeEnabled(true); }
        return b.build();
    }

    private void updatePip() {
        if (!pipSupported()) return;
        try { setPictureInPictureParams(pipParams()); } catch (Exception ignored) {}
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Android 8 tot en met 11: zelf naar beeld in beeld gaan (vanaf 12 gaat dat vanzelf)
        if (pipSupported() && playing && Build.VERSION.SDK_INT < 31) {
            try { enterPictureInPictureMode(pipParams()); } catch (Exception ignored) {}
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        if (web != null) web.evaluateJavascript("window.pipMode && pipMode(" + inPip + ")", null);
    }

    private boolean inPip() {
        return Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
    }

    /* ---------- Ingebouwde server ---------- */

    private WebResourceResponse handle(WebResourceRequest req) {
        Uri u = req.getUrl();
        String path = u.getPath();
        if (path == null || path.length() == 0 || "/".equals(path)) path = "/index.html";
        try {
            if ("/proxy".equals(path)) return proxy(param(u, "url"), header(req, "Range"));
            if ("/status".equals(path))
                return text(200, "application/json", "{\"ffmpeg\":false,\"conversions\":0,\"max\":0}");
            if ("/convert".equals(path)) return text(501, "text/plain", "Omzetten is niet beschikbaar op tv");
            if ("/__migrate".equals(path)) return text(200, "text/html", MIGRATE);
            return asset(path);
        } catch (Exception e) {
            return text(502, "text/plain", "IPTV-server niet bereikbaar: " + e.getMessage());
        }
    }

    private WebResourceResponse proxy(String url, String range) throws Exception {
        if (url == null) return text(400, "text/plain", "Ongeldig adres");
        String low = url.toLowerCase(java.util.Locale.ROOT);
        if (low.startsWith("http://")) url = "http://" + url.substring(7);
        else if (low.startsWith("https://")) url = "https://" + url.substring(8);
        else return text(400, "text/plain", "Ongeldig adres");
        ProxyCore.Result r = ProxyCore.fetch(url, range, PROXY_BASE);
        int status = r.status;
        if (status >= 300 && status < 400) status = 502;
        return new WebResourceResponse(r.mime, r.charset, status, ProxyCore.reason(status), r.headers, r.body);
    }

    private WebResourceResponse asset(String path) {
        String clean = path.replace("..", "");
        String mime = "application/octet-stream";
        if (clean.endsWith(".html")) mime = "text/html";
        else if (clean.endsWith(".js")) mime = "application/javascript";
        else if (clean.endsWith(".woff2")) mime = "font/woff2";
        else if (clean.endsWith(".png")) mime = "image/png";
        else if (clean.endsWith(".svg")) mime = "image/svg+xml";
        try {
            InputStream in = getAssets().open("www" + clean);
            if (tv && clean.equals("/index.html")) {
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                in.close();
                String html = bo.toString("UTF-8").replaceFirst("<meta name=\"viewport\" content=\"[^\"]*\">",
                        "<meta name=\"viewport\" content=\"width=1440\">");
                in = new ByteArrayInputStream(html.getBytes("UTF-8"));
            }
            Map<String, String> h = new HashMap<String, String>();
            h.put("Cache-Control", "no-store");
            return new WebResourceResponse(mime, mime.startsWith("text/") || mime.endsWith("javascript") ? "utf-8" : null, 200, "OK", h, in);
        } catch (Exception e) {
            return text(404, "text/plain", "Niet gevonden");
        }
    }

    private static WebResourceResponse text(int code, String mime, String body) {
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-store");
        try {
            return new WebResourceResponse(mime, "utf-8", code, ProxyCore.reason(code), h,
                    new ByteArrayInputStream(body.getBytes("UTF-8")));
        } catch (Exception e) {
            return null;
        }
    }

    private static String param(Uri u, String name) throws Exception {
        String q = u.getEncodedQuery();
        if (q == null) return null;
        for (String part : q.split("&")) {
            int i = part.indexOf('=');
            String k = i >= 0 ? part.substring(0, i) : part;
            if (k.equals(name)) return URLDecoder.decode(i >= 0 ? part.substring(i + 1) : "", "UTF-8");
        }
        return null;
    }

    private static String header(WebResourceRequest req, String name) {
        Map<String, String> h = req.getRequestHeaders();
        if (h == null) return null;
        for (Map.Entry<String, String> e : h.entrySet())
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(name)) return e.getValue();
        return null;
    }

    /* ---------- Afstandsbediening ---------- */

    @Override
    public void onBackPressed() {
        String fn = tv ? "(window.tvBack ? tvBack() : false)" : "(window.appBack ? appBack() : false)";
        web.evaluateJavascript(fn, new ValueCallback<String>() {
            public void onReceiveValue(String v) {
                if (!"true".equals(v)) finish();
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String k = null;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_CHANNEL_UP: case KeyEvent.KEYCODE_PAGE_UP: k = "chup"; break;
            case KeyEvent.KEYCODE_CHANNEL_DOWN: case KeyEvent.KEYCODE_PAGE_DOWN: k = "chdown"; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE: k = "playpause"; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: k = "ff"; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND: k = "rew"; break;
            case KeyEvent.KEYCODE_MENU: case KeyEvent.KEYCODE_INFO: k = "menu"; break;
            case KeyEvent.KEYCODE_GUIDE: k = "guide"; break;
            default: break;
        }
        if (k != null) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0)
                web.evaluateJavascript("window.tvKey && tvKey('" + k + "')", null);
            return true;
        }
        // De middelste knop van het pijlenkruis als Enter doorgeven.
        if (e.getKeyCode() == KeyEvent.KEYCODE_DPAD_CENTER || e.getKeyCode() == KeyEvent.KEYCODE_BUTTON_A) {
            KeyEvent enter = new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(),
                    KeyEvent.KEYCODE_ENTER, e.getRepeatCount(), e.getMetaState(),
                    e.getDeviceId(), e.getScanCode(), e.getFlags(), e.getSource());
            return super.dispatchKeyEvent(enter);
        }
        return super.dispatchKeyEvent(e);
    }

    /* ---------- Levenscyclus ---------- */

    @Override
    protected void onPause() {
        // In beeld in beeld gewoon doorspelen
        if (!inPip()) {
            web.evaluateJavascript("try{video.pause()}catch(e){}", null);
            if (player != null) player.onPause();
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        // Venster van beeld in beeld weggeveegd: stoppen met afspelen
        if (web != null && !isChangingConfigurations()) {
            web.evaluateJavascript("try{video.pause()}catch(e){}", null);
            if (player != null) player.onPause();
        }
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (cast != null) cast.resume();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        try { if (installReceiver != null) unregisterReceiver(installReceiver); } catch (Exception ignored) {}
        if (cast != null) cast.release();
        if (web != null) {
            if (player != null) player.destroy();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
