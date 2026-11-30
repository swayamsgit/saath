package in.saath.app;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.view.*;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;
import android.os.Handler;
import android.os.Looper;

/** Floating Saath bubble. Tap = open or close the guide card. The card is the same guide; the user does every tap in other apps. */
public class OverlayService extends Service implements Bridge.Host {
  private WindowManager wm; private View bubble; private FrameLayout panel; private WebView web; private Bridge bridge;
  private WindowManager.LayoutParams bp; private String lang = "hi";
  private View removeZone; private boolean removing; private final Handler hd = new Handler(Looper.getMainLooper());

  @Override public IBinder onBind(Intent i) { return null; }

  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

  @Override public int onStartCommand(Intent in, int f, int id) {
    if (in != null && "stop".equals(in.getAction())) { stopSelf(); return START_NOT_STICKY; }
    if (in != null && in.getStringExtra("lang") != null) lang = in.getStringExtra("lang");
    String ch = "saath";
    NotificationManager nm = getSystemService(NotificationManager.class);
    nm.createNotificationChannel(new NotificationChannel(ch, "Saath bubble", NotificationManager.IMPORTANCE_LOW));
    Notification n = new Notification.Builder(this, ch).setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle("Saath chal raha hai").setContentText("Band karne ke liye 'Band karein' dabaiye.")
      .addAction(new Notification.Action.Builder(null, "Band karein", PendingIntent.getService(this, 9, new Intent(this, OverlayService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build()).build();
    if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE); else startForeground(1, n);
    if (bubble == null) show();
    return START_NOT_STICKY;
  }

  private void show() {
    wm = getSystemService(WindowManager.class);
    int type = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
    // bubble
    ImageView b = new ImageView(this); b.setImageResource(R.drawable.ic_bubble); b.setScaleType(ImageView.ScaleType.FIT_CENTER); b.setPadding(dp(9), dp(9), dp(9), dp(9));
    GradientDrawable g = new GradientDrawable(); g.setShape(GradientDrawable.OVAL); g.setColor(0xFF1A1714); g.setStroke(dp(3), 0xFFF2C230); b.setBackground(g);
    bubble = b;
    bp = new WindowManager.LayoutParams(dp(64), dp(64), type, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT);
    bp.gravity = Gravity.TOP | Gravity.START; bp.x = dp(12); bp.y = dp(220);
    final Runnable lp = () -> { removing = true; b.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); showRemoveZone(); };
    b.setOnTouchListener(new View.OnTouchListener() {
      int sx, sy; float tx, ty; boolean moved;
      public boolean onTouch(View v, MotionEvent e) {
        switch (e.getAction()) {
          case MotionEvent.ACTION_DOWN:
            sx = bp.x; sy = bp.y; tx = e.getRawX(); ty = e.getRawY(); moved = false;
            hd.postDelayed(lp, 550); return true;
          case MotionEvent.ACTION_MOVE:
            if (Math.abs(e.getRawX() - tx) > dp(6) || Math.abs(e.getRawY() - ty) > dp(6)) moved = true;
            if (moved) { bp.x = sx + (int) (e.getRawX() - tx); bp.y = sy + (int) (e.getRawY() - ty); wm.updateViewLayout(bubble, bp); }
            if (removing) hlRemoveZone(e.getRawX(), e.getRawY());
            return true;
          case MotionEvent.ACTION_UP:
            hd.removeCallbacks(lp);
            if (removing) {
              boolean drop = overRemoveZone(e.getRawX(), e.getRawY());
              hideRemoveZone(); removing = false;
              if (drop) { stopSelf(); return true; }
            } else if (!moved) { v.performClick(); togglePanel(); }
            return true;
          case MotionEvent.ACTION_CANCEL: hd.removeCallbacks(lp); hideRemoveZone(); removing = false; return true;
        }
        return false;
      }
    });
    wm.addView(bubble, bp);
  }

  // Long-press drag target: drop the bubble here to take it off screen. The in-app "Dusre apps ke upar Saath dikhaiye" button brings it back.
  private void showRemoveZone() {
    if (removeZone != null) return;
    TextView z = new TextView(this); z.setText("\u2715"); z.setTextSize(20); z.setTextColor(0xFFF2C230); z.setGravity(Gravity.CENTER);
    GradientDrawable rg = new GradientDrawable(); rg.setShape(GradientDrawable.OVAL); rg.setColor(0xFF7B1E2E); rg.setStroke(dp(3), 0xFFF2C230);
    z.setBackground(rg);
    WindowManager.LayoutParams zp = new WindowManager.LayoutParams(dp(72), dp(72), WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSLUCENT);
    zp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL; zp.y = dp(36);
    removeZone = z;
    try { wm.addView(removeZone, zp); } catch (Exception e) { removeZone = null; }
  }
  private boolean overRemoveZone(float x, float y) {
    if (removeZone == null) return false;
    int[] loc = new int[2]; removeZone.getLocationOnScreen(loc);
    float cx = loc[0] + removeZone.getWidth() / 2f, cy = loc[1] + removeZone.getHeight() / 2f;
    return Math.hypot(x - cx, y - cy) < dp(72);
  }
  private void hlRemoveZone(float x, float y) {
    if (removeZone != null) removeZone.setAlpha(overRemoveZone(x, y) ? 1f : 0.75f);
  }
  private void hideRemoveZone() {
    if (removeZone == null) return;
    try { wm.removeView(removeZone); } catch (Exception e) {}
    removeZone = null;
  }

  private void togglePanel() {
    if (panel != null) { closePanel(); return; }
    int type = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
    panel = new FrameLayout(this);
    web = Web.make(this); bridge = new Bridge(this, web, this);
    web.addJavascriptInterface(bridge, "SaathNative");
    web.setBackgroundColor(Color.TRANSPARENT);
    panel.addView(web, new FrameLayout.LayoutParams(-1, -1));
    int w = getResources().getDisplayMetrics().widthPixels - dp(20);
    WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, dp(340), type, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
    p.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL; p.y = dp(14);
    web.loadUrl(Web.ORIGIN + "/index.html?mode=overlay&lang=" + lang);
    wm.addView(panel, p);
  }
  private void closePanel() {
    if (panel == null) return;
    try { web.evaluateJavascript("try{Live.on&&Live.stop('')}catch(e){}", null); } catch (Throwable t) {}
    bridge.destroy(); wm.removeView(panel); web.destroy(); panel = null; web = null;
  }
  @Override public void startOverlay(String l) {}
  @Override public void closeOverlay() { closePanel(); }
  @Override public void onDestroy() { closePanel(); hideRemoveZone(); if (bubble != null) { wm.removeView(bubble); bubble = null; } super.onDestroy(); }
}
