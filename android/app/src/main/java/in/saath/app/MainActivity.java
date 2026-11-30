package in.saath.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.WebView;

public class MainActivity extends Activity implements Bridge.Host {
  private WebView web; private Bridge bridge; private String pendingLang;
  private Runnable micGranted, micDenied;
  /** One runtime mic ask shared by the WebView permission request and the speech recogniser. */
  public void askMic(Runnable granted, Runnable denied) {
    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) { granted.run(); return; }
    micGranted = granted; micDenied = denied;
    requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 5);
  }
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED)
      requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO, android.Manifest.permission.POST_NOTIFICATIONS}, 1);
    web = Web.make(this); bridge = new Bridge(this, web, this);
    web.addJavascriptInterface(bridge, "SaathNative");
    setContentView(web);
    web.loadUrl(Web.ORIGIN + "/index.html?mode=app");
  }
  @Override public void startOverlay(String lang) {
    if (!Settings.canDrawOverlays(this)) {
      pendingLang = lang;
      startActivityForResult(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())), 2);
      return;
    }
    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
      pendingLang = lang; requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 3); return; // microphone service type needs the permission first
    }
    Intent i = new Intent(this, OverlayService.class).putExtra("lang", lang);
    startForegroundService(i);
    moveTaskToBack(true);
  }
  @Override public void onRequestPermissionsResult(int rq, String[] p, int[] r) {
    if (rq == 3 && r.length > 0 && r[0] == android.content.pm.PackageManager.PERMISSION_GRANTED && pendingLang != null) startOverlay(pendingLang);
    if (rq == 5) {
      boolean ok = r.length > 0 && r[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
      Runnable cb = ok ? micGranted : micDenied; micGranted = micDenied = null;
      if (cb != null) cb.run();
    }
  }
  @Override public void closeOverlay() { stopService(new Intent(this, OverlayService.class)); }
  @Override protected void onActivityResult(int rq, int rs, Intent d) {
    if (rq == 2 && Settings.canDrawOverlays(this) && pendingLang != null) startOverlay(pendingLang);
  }
  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
  @Override protected void onStop() { try { web.evaluateJavascript("try{Live.on&&Live.stop('Mic band: app peeche gaya.')}catch(e){}", null); } catch (Throwable t) {} super.onStop(); }
  @Override protected void onDestroy() { bridge.destroy(); web.destroy(); super.onDestroy(); }
}
