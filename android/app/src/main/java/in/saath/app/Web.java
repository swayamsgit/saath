package in.saath.app;

import android.content.Context;
import android.webkit.*;
import java.io.InputStream;

/** WebView that serves the bundled guide from assets on a private https origin. No network needed. */
public class Web {
  public static final String ORIGIN = "https://saath.invalid";
  public static WebView make(Context c) {
    WebView w = new WebView(c);
    WebSettings s = w.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false); s.setSupportZoom(false);
    s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    w.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(final PermissionRequest r) {
        boolean ours = r.getOrigin() != null && r.getOrigin().toString().startsWith(ORIGIN);
        if (!ours) { r.deny(); return; }
        if (c.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
          r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); return; }
        // Not granted yet: ask the user now and answer the WebView request with the result, so one tap on Start can both ask and begin.
        if (c instanceof MainActivity) ((MainActivity) c).askMic(
          () -> r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}), r::deny);
        else r.deny();
      }
    });
    w.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        if (!r.getUrl().toString().startsWith(ORIGIN)) return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null);
        String path = r.getUrl().getPath(); if (path == null || path.equals("/")) path = "/index.html";
        try {
          InputStream in = c.getAssets().open("public" + path);
          String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".png") ? "image/png" : path.endsWith(".jpg") ? "image/jpeg" : path.endsWith(".woff") ? "font/woff" : path.endsWith(".json") ? "application/json" : path.endsWith(".mp3") ? "audio/mpeg" : "application/octet-stream";
          return new WebResourceResponse(mime, "utf-8", in);
        } catch (Exception e) { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null); }
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !r.getUrl().toString().startsWith(ORIGIN); }
    });
    return w;
  }
}
