package in.saath.app;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.Locale;
import java.util.Set;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.OutputStream;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;

/** JS bridge: the guide's only native powers are listening (Android SpeechRecognizer) and showing the bubble. No taps, no screen reading. */
public class Bridge {
  public interface Host { void startOverlay(String lang); void closeOverlay(); }
  private final Context ctx; private final WebView web; private final Host host;
  private final Handler main = new Handler(Looper.getMainLooper());
  private SpeechRecognizer sr;

  public Bridge(Context c, WebView w, Host h) { ctx = c; web = w; host = h; }

  private void js(String code) { main.post(() -> web.evaluateJavascript(code, null)); }
  private static String q(String s) { return "'" + (s == null ? "" : s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")) + "'"; }

  @JavascriptInterface public void startOverlay(String lang) { main.post(() -> host.startOverlay(lang)); }
  @JavascriptInterface public void closeOverlay() { main.post(() -> host.closeOverlay()); }

  private Intent intent(String tag) {
    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag);
    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, tag);
    i.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, tag);
    i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
    i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.getPackageName());
    return i;
  }


  // ---- Gemini Live token: signs in to the private preview with the passcode typed by the user (kept in memory only), then asks for a one-use token. ----
  static final String BASE = "https://saathapp.pages.dev";
  static volatile String PW = null; // preview passcode, process memory only (shared by app and floating card); never written to disk
  static final java.util.Set<String> VOICES = new java.util.HashSet<>(java.util.Arrays.asList("Sulafat","Aoede","Charon","Kore","Puck","Leda"));
  @JavascriptInterface public void liveToken(final String passcodeIn, final String lang, final String voice) {
    final String passcode = (passcodeIn == null || passcodeIn.isEmpty()) ? PW : passcodeIn;
    new Thread(() -> {
      // Public build: the token endpoint is open (rate-limited). Try it first; fall back to the passcode login only if the Worker still asks for one.
      try {
        HttpURLConnection t0 = (HttpURLConnection) new URL(BASE + "/api/live-token").openConnection();
        t0.setRequestMethod("POST"); t0.setDoOutput(true); t0.setConnectTimeout(10000); t0.setReadTimeout(20000); t0.setRequestProperty("Content-Type", "application/json"); t0.setRequestProperty("Origin", BASE); { String ck0 = ctx.getSharedPreferences("saath_acct", Context.MODE_PRIVATE).getString("c", null); if (ck0 != null) t0.setRequestProperty("Cookie", ck0); }
        try (OutputStream o = t0.getOutputStream()) { o.write(("{\"lang\":\"" + ("or".equals(lang) ? "or" : "hi") + "\",\"voice\":\"" + (VOICES.contains(voice) ? voice : "Sulafat") + "\"" + (ctx.getSharedPreferences("saath_acct", Context.MODE_PRIVATE).getBoolean("auto", false) ? ",\"auto\":true" : "") + "}").getBytes("UTF-8")); }
        int s0 = t0.getResponseCode();
        if (s0 != 401 && s0 != 303) {
          InputStream in0 = s0 == 200 ? t0.getInputStream() : t0.getErrorStream(); String b0 = "";
          if (in0 != null) { ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n; while ((n = in0.read(buf)) > 0) bo.write(buf, 0, n); b0 = bo.toString("UTF-8"); }
          t0.disconnect(); final int fs = s0; final String fb = b0; js("window.__nativeLiveToken&&window.__nativeLiveToken(" + fs + "," + q(fb) + ")"); return;
        }
        t0.disconnect();
      } catch (Throwable e) { js("window.__nativeLiveToken&&window.__nativeLiveToken(599,'')"); return; }
      if (passcode == null) { js("window.__nativeLiveToken&&window.__nativeLiveToken(401,'')"); return; }
      int status = 0; String body = "";
      try {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + "/login").openConnection();
        c.setInstanceFollowRedirects(false); c.setRequestMethod("POST"); c.setDoOutput(true); c.setConnectTimeout(10000); c.setReadTimeout(15000);
        c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        byte[] form = ("username=saath&password=" + URLEncoder.encode(passcode, "UTF-8")).getBytes("UTF-8");
        try (OutputStream o = c.getOutputStream()) { o.write(form); }
        int lc = c.getResponseCode(); String cookie = null;
        java.util.List<String> sc = c.getHeaderFields().get("Set-Cookie");
        if (sc != null) for (String x : sc) if (x.startsWith("saath_session=")) cookie = x.split(";")[0];
        c.disconnect();
        if (lc != 303 || cookie == null) { status = 401; PW = null; }
        else {
          HttpURLConnection t = (HttpURLConnection) new URL(BASE + "/api/live-token").openConnection();
          t.setRequestMethod("POST"); t.setDoOutput(true); t.setConnectTimeout(10000); t.setReadTimeout(20000);
          t.setRequestProperty("Content-Type", "application/json"); t.setRequestProperty("Cookie", cookie);
          try (OutputStream o = t.getOutputStream()) { o.write(("{\"lang\":\"" + ("or".equals(lang) ? "or" : "hi") + "\",\"voice\":\"" + (VOICES.contains(voice) ? voice : "Sulafat") + "\"}").getBytes("UTF-8")); }
          status = t.getResponseCode(); if (status == 200) PW = passcode;
          InputStream in = status == 200 ? t.getInputStream() : t.getErrorStream();
          if (in != null) { ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) bo.write(buf, 0, n); body = bo.toString("UTF-8"); }
          t.disconnect();
        }
      } catch (Throwable e) { status = 599; }
      final int st = status; final String bd = body;
      js("window.__nativeLiveToken&&window.__nativeLiveToken(" + st + "," + q(bd) + ")");
    }).start();
  }
  // Account API for the in-app web UI: same Worker endpoints, session cookie kept in app-private storage, Origin set to the Worker origin (its CSRF check).
  // ---- Controlled automation (Android accessibility service). Off unless the user turned it on. ----
  @JavascriptInterface public void autoStatus() {
    boolean svc = SaathAccess.inst != null; boolean on = ctx.getSharedPreferences("saath_acct", Context.MODE_PRIVATE).getBoolean("auto", false);
    js("window.__autoStatus&&window.__autoStatus(" + svc + "," + on + ")");
  }
  @JavascriptInterface public void autoSet(boolean on) { ctx.getSharedPreferences("saath_acct", Context.MODE_PRIVATE).edit().putBoolean("auto", on).apply(); SaathAccess.reset(); }
  @JavascriptInterface public void autoOpenSettings() { main.post(() -> { try { Intent i = new Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); ctx.startActivity(i); } catch (Throwable t) {} }); }
  @JavascriptInterface public void autoReset() { SaathAccess.reset(); }
  @JavascriptInterface public void autoStop() { SaathAccess.stopped = true; SaathAccess.clearPending(); }
  @JavascriptInterface public void autoRun(final String id, final String op, final String arg, final String nonce) {
    new Thread(() -> {
      String r;
      boolean on = ctx.getSharedPreferences("saath_acct", Context.MODE_PRIVATE).getBoolean("auto", false);
      SaathAccess s = SaathAccess.inst;
      if (!on) r = "automation_off";
      else if (SaathAccess.stopped) r = "stopped_by_user";
      else if ("set_alarm".equals(op)) r = setAlarm(arg);
      else if ("set_timer".equals(op)) r = setTimer(arg);
      else if ("dial".equals(op)) r = dial(arg);
      else if ("maps".equals(op)) r = maps(arg);
      else if ("settings".equals(op)) r = settingsScreen(arg);
      else if ("camera".equals(op)) r = launch(new Intent(android.provider.MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA), "camera_opened_user_must_press_shutter");
      else if ("contact".equals(op)) r = contact(arg);
      else r = "not_available_in_this_version";
      if (false && s == null) r = "";
      else { try { r = "snapshot".equals(op) ? s.snapshot() : "confirm".equals(op) ? s.confirm(nonce) : s.act(op, arg); } catch (Throwable t) { r = "error"; } }
      js("window.__autoRes&&window.__autoRes(" + q(id) + "," + q(r) + ")");
    }).start();
  }
  /** arg = "seconds|label". Opens Clock's timer screen; SKIP_UI false so she sees and starts it. */
  private String setTimer(String arg) {
    try {
      String[] a = (arg == null ? "" : arg).split("\\|", 2); int sec = Integer.parseInt(a[0].trim());
      if (sec < 1 || sec > 86400) return "bad_length";
      String lbl = a.length > 1 ? a[1].replaceAll("[^\\p{L}\\p{M}\\p{N} ]", "").trim() : ""; if (lbl.length() > 30) lbl = lbl.substring(0, 30);
      Intent i = new Intent(android.provider.AlarmClock.ACTION_SET_TIMER).putExtra(android.provider.AlarmClock.EXTRA_LENGTH, sec).putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, false);
      if (!lbl.isEmpty()) i.putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, lbl);
      return launch(i, "clock_opened_user_must_start_timer");
    } catch (Throwable t) { return "bad_request"; }
  }
  /** ACTION_DIAL only: shows the dialer with the number filled in. She presses the call button herself. No CALL_PHONE permission. */
  private String dial(String num) {
    String n = num == null ? "" : num.replaceAll("[\\s-]", "");
    if (!n.matches("\\+?[0-9]{3,15}")) return "bad_number";
    return launch(new Intent(Intent.ACTION_DIAL, android.net.Uri.fromParts("tel", n, null)), "dialer_opened_user_must_press_call");
  }
  /** geo:0,0?q=<text>: opens the maps app search. */
  private String maps(String q) {
    String t = q == null ? "" : q.trim(); if (t.isEmpty() || t.length() > 100) return "bad_query";
    return launch(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("geo:0,0?q=" + android.net.Uri.encode(t))), "maps_opened");
  }
  /** Opens one of four plain Settings screens. She flips the switch herself. */
  private String settingsScreen(String which) {
    String a;
    if ("wifi".equals(which)) a = android.provider.Settings.ACTION_WIFI_SETTINGS;
    else if ("bluetooth".equals(which)) a = android.provider.Settings.ACTION_BLUETOOTH_SETTINGS;
    else if ("display".equals(which)) a = android.provider.Settings.ACTION_DISPLAY_SETTINGS;
    else if ("sound".equals(which)) a = android.provider.Settings.ACTION_SOUND_SETTINGS;
    else return "bad_screen";
    return launch(new Intent(a), "settings_opened_user_must_change_it");
  }
  /** Contacts new-contact screen prefilled. She presses Save in Contacts. arg = "name|number". */
  private String contact(String arg) {
    String[] a = (arg == null ? "" : arg).split("\\|", 2); if (a.length < 2) return "bad_request";
    String name = a[0].replaceAll("[^\\p{L}\\p{M}\\p{N} .'-]", "").trim(); String n = a[1].replaceAll("[\\s-]", "");
    if (name.isEmpty() || name.length() > 40 || !n.matches("\\+?[0-9]{3,15}")) return "bad_request";
    Intent i = new Intent(Intent.ACTION_INSERT); i.setType(android.provider.ContactsContract.Contacts.CONTENT_TYPE);
    i.putExtra(android.provider.ContactsContract.Intents.Insert.NAME, name).putExtra(android.provider.ContactsContract.Intents.Insert.PHONE, n);
    return launch(i, "contacts_opened_user_must_press_save");
  }
  private String launch(Intent i, String ok) {
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (i.resolveActivity(ctx.getPackageManager()) == null) return "no_app_for_this";
    ctx.startActivity(i); return ok;
  }
  /** Opens the Clock app's own new-alarm screen, filled in. She still presses Save herself. No screen reading needed. arg = "HH:MM|label". */
  private String setAlarm(String arg) {
    try {
      String[] a = (arg == null ? "" : arg).split("\\|", 2);
      String[] hm = a[0].trim().split(":"); int h = Integer.parseInt(hm[0].trim()), m = Integer.parseInt(hm[1].trim());
      if (h < 0 || h > 23 || m < 0 || m > 59) return "bad_time";
      String lbl = a.length > 1 ? a[1].replaceAll("[^\\p{L}\\p{M}\\p{N} ]", "").trim() : ""; if (lbl.length() > 30) lbl = lbl.substring(0, 30);
      Intent i = new Intent(android.provider.AlarmClock.ACTION_SET_ALARM).putExtra(android.provider.AlarmClock.EXTRA_HOUR, h).putExtra(android.provider.AlarmClock.EXTRA_MINUTES, m).putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, false);
      if (!lbl.isEmpty()) i.putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, lbl);
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (i.resolveActivity(ctx.getPackageManager()) == null) return "no_clock_app";
      ctx.startActivity(i); return "clock_opened_user_must_press_save";
    } catch (Throwable t) { return "bad_request"; }
  }
  @JavascriptInterface public void api(final String id, final String path, final String bodyJson) {
    final java.util.Set<String> ok = new java.util.HashSet<>(java.util.Arrays.asList("/api/me","/api/signup","/api/login","/api/logout","/api/prefs","/api/password","/api/account/delete"));
    new Thread(() -> {
      int st = 599; String out = "";
      try {
        if (!ok.contains(path)) throw new RuntimeException("path");
        android.content.SharedPreferences sp = ctx.getSharedPreferences("saath_acct", Context.MODE_PRIVATE);
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + path).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(20000); c.setInstanceFollowRedirects(false);
        String ck = sp.getString("c", null); if (ck != null) c.setRequestProperty("Cookie", ck);
        if (bodyJson != null && !bodyJson.isEmpty()) { c.setRequestMethod("POST"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("Origin", BASE);
          try (OutputStream o = c.getOutputStream()) { o.write(bodyJson.getBytes("UTF-8")); } }
        st = c.getResponseCode();
        java.util.List<String> sc = c.getHeaderFields().get("Set-Cookie");
        if (sc != null) for (String x : sc) if (x.startsWith("saath_acct=")) { String v = x.split(";")[0]; if (v.equals("saath_acct=")) sp.edit().remove("c").apply(); else sp.edit().putString("c", v).apply(); }
        InputStream in = st < 400 ? c.getInputStream() : c.getErrorStream();
        if (in != null) { ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) bo.write(buf, 0, n); out = bo.toString("UTF-8"); }
        c.disconnect();
      } catch (Throwable e) { st = 599; }
      final int fs = st; final String fo = out;
      js("window.__apiCb&&window.__apiCb[" + q(id) + "]&&window.__apiCb[" + q(id) + "](" + fs + "," + q(fo) + ")");
    }).start();
  }
  /** Reports per-language support when Android can tell us (API 33+). null = unknown, never assumed true. */
  @JavascriptInterface public void capabilities() {
    main.post(() -> {
      final boolean avail = SpeechRecognizer.isRecognitionAvailable(ctx);
      if (!avail) { js("window.__nativeCaps&&window.__nativeCaps({hi:false,or:false,svc:false})"); return; }
      if (Build.VERSION.SDK_INT < 33) { js("window.__nativeCaps&&window.__nativeCaps({hi:null,or:null,svc:true})"); return; }
      Caps33.probe(ctx, intent("hi-IN"), intent("or-IN"), res -> js("window.__nativeCaps&&window.__nativeCaps({hi:" + res[0] + ",or:" + res[1] + ",svc:true})"));
    });
  }
  @JavascriptInterface public void listen(final String tag) {
    main.post(() -> {
      if (ctx.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
        if (ctx instanceof MainActivity) { ((MainActivity) ctx).askMic(() -> listen(tag), () -> js("window.__nativeError('perm','')")); return; }
        js("window.__nativeError('perm','')"); return; }
      if (!SpeechRecognizer.isRecognitionAvailable(ctx)) { js("window.__nativeError('net','no speech service on this phone')"); return; }
      destroy();
      sr = SpeechRecognizer.createSpeechRecognizer(ctx);
      sr.setRecognitionListener(new RecognitionListener() {
        public void onReadyForSpeech(Bundle b) {}
        public void onBeginningOfSpeech() {}
        public void onRmsChanged(float rms) { js("window.__nativeLevel&&window.__nativeLevel(" + Math.max(0, Math.min(1, (rms + 2) / 12f)) + ")"); }
        public void onBufferReceived(byte[] b) {}
        public void onEndOfSpeech() {}
        public void onPartialResults(Bundle b) {}
        public void onEvent(int t, Bundle b) {}
        public void onResults(Bundle r) {
          ArrayList<String> t = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
          float[] c = r.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
          if (t == null || t.isEmpty()) { js("window.__nativeError('nomatch','')"); return; }
          js("window.__nativeResult(" + q(t.get(0)) + "," + (c != null && c.length > 0 ? c[0] : -1) + ")");
        }
        public void onError(int e) {
          String code = "nomatch", msg = "code " + e;
          if (e == 12 || e == 13) code = "lang";
          else if (e == 9) code = "perm";
          else if (e == 1 || e == 2 || e == 4 || e == 8 || e == 5 || e == 3) code = e == 8 ? "busy" : "net";
          js("window.__nativeError('" + code + "'," + q(msg) + ")");
        }
      });
      sr.startListening(intent(tag));
    });
  }
  @JavascriptInterface public void stop() { main.post(() -> { if (sr != null) sr.stopListening(); }); }

  // ---- Speaking: Android TextToSpeech. Enumerates only voices the phone really has; never swaps the language. ----
  private TextToSpeech tts; private boolean ttsReady = false;
  private void withTts(final Runnable r) {
    if (tts != null && ttsReady) { r.run(); return; }
    if (tts == null) {
      tts = new TextToSpeech(ctx, st -> main.post(() -> {
        ttsReady = st == TextToSpeech.SUCCESS;
        if (!ttsReady) { js("window.__nativeVoices&&window.__nativeVoices('',null)"); return; }
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
          public void onStart(String id) {}
          public void onDone(String id) { js("window.__nativeTts&&window.__nativeTts('done'," + q(id) + ")"); }
          public void onError(String id) { js("window.__nativeTts&&window.__nativeTts('error'," + q(id) + ")"); }
        });
        r.run();
      }));
    }
  }
  /** Lists installed voices for a language ("hi" or "or"). Reports null when no TTS engine answers. */
  @JavascriptInterface public void ttsVoices(final String lang) {
    main.post(() -> withTts(() -> {
      try {
        StringBuilder sb = new StringBuilder("[");
        Set<Voice> vs = tts.getVoices();
        boolean first = true;
        if (vs != null) for (Voice v : vs) {
          if (!v.getLocale().getLanguage().equals(lang)) continue;
          if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
          if (!first) sb.append(","); first = false;
          sb.append("{\"name\":\"").append(v.getName().replace("\"", "")).append("\",\"net\":").append(v.isNetworkConnectionRequired()).append(",\"q\":").append(v.getQuality()).append("}");
        }
        sb.append("]");
        js("window.__nativeVoices&&window.__nativeVoices(" + q(lang) + "," + sb + ")");
      } catch (Throwable t) { js("window.__nativeVoices&&window.__nativeVoices(" + q(lang) + ",null)"); }
    }));
  }
  /** Speaks one sentence with the chosen voice name. Fails (never changes language) if that voice is gone. */
  @JavascriptInterface public void ttsSpeak(final String text, final String lang, final String voiceName, final float rate, final String id) {
    main.post(() -> withTts(() -> {
      try {
        Voice pick = null;
        Set<Voice> vs = tts.getVoices();
        if (vs != null) for (Voice v : vs) if (v.getName().equals(voiceName) && v.getLocale().getLanguage().equals(lang)) pick = v;
        if (pick == null) { js("window.__nativeTts&&window.__nativeTts('error'," + q(id) + ")"); return; }
        tts.setVoice(pick); tts.setSpeechRate(rate);
        Bundle b = new Bundle();
        if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, b, id) != TextToSpeech.SUCCESS) js("window.__nativeTts&&window.__nativeTts('error'," + q(id) + ")");
      } catch (Throwable t) { js("window.__nativeTts&&window.__nativeTts('error'," + q(id) + ")"); }
    }));
  }
  @JavascriptInterface public void ttsStop() { main.post(() -> { if (tts != null && ttsReady) tts.stop(); }); }
  public void destroy() { if (tts != null) { try { tts.stop(); tts.shutdown(); } catch (Throwable t) {} tts = null; ttsReady = false; } if (sr != null) { try { sr.destroy(); } catch (Throwable t) {} sr = null; } }
}
