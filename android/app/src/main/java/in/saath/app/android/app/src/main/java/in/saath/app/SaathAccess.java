package in.saath.app;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** DISABLED FOUNDATION: not registered in the manifest in this release, so it cannot run. Controlled automation. Runs only while the user has switched it on in Saath and Live is active.
 *  Never reads password fields. Risky taps (send, pay, delete, order...) need a confirmed flag that only the on-screen Haan button sets. */
public class SaathAccess extends AccessibilityService {
  public static volatile SaathAccess inst;
  public static volatile boolean stopped = false;
  public static volatile int count = 0;
  static final int MAX_ACTIONS = 40;
  static final Pattern RISKY = Pattern.compile("(?i)\\b(send|pay|payment|paying|buy|order|place order|purchase|confirm|transfer|delete|remove|erase|clear|uninstall|submit|post|share|call|book|subscribe|checkout|donate|bhej|bhejo|bhejiye|भेज|भुगतान|पे\\b|खरीद|ऑर्डर|हटा|डिलीट|मिटा|कॉल|ପଠାନ୍ତୁ|ଦେୟ|ଡିଲିଟ)");

  /** Only the phone's Clock app is in scope. Everything else returns nothing. */
  static final Pattern ALLOWED_PKG = Pattern.compile("(?i)^com\\.(google\\.android\\.deskclock|android\\.deskclock|sec\\.android\\.app\\.clockpackage|oneplus\\.deskclock|coloros\\.alarmclock|asus\\.deskclock)$");
  static final Pattern SENSITIVE = Pattern.compile("(?i)(\\d[\\s-]?){6,}|@|otp|\\bpin\\b|cvv|password|passcode|card|account|₹|\\$|rs\\.?\\s?\\d");
  static final long CONFIRM_MS = 20000;
  static String pendKey = null, pendLabel = null, pendNonce = null, pendPkg = null, pendHash = null; static long pendAt = 0;
  public static void clearPending() { pendKey = null; pendNonce = null; }
  static boolean allowed(AccessibilityNodeInfo root) { return root != null && root.getPackageName() != null && ALLOWED_PKG.matcher(root.getPackageName()).matches(); }
  static String screenHash(AccessibilityNodeInfo r) { StringBuilder b = new StringBuilder(); hashWalk(r, b, 0); return Integer.toHexString(b.toString().hashCode()); }
  static void hashWalk(AccessibilityNodeInfo n, StringBuilder b, int d) { if (n == null || d > 25 || b.length() > 6000) return; if (n.isVisibleToUser()) { CharSequence t = n.getText(); CharSequence c = n.getContentDescription(); if (t != null) b.append(t); if (c != null) b.append(c); } for (int i = 0; i < n.getChildCount(); i++) hashWalk(n.getChild(i), b, d + 1); }

  @Override public void onServiceConnected() { inst = this; }
  @Override public void onAccessibilityEvent(AccessibilityEvent e) { }
  @Override public void onInterrupt() { }
  @Override public boolean onUnbind(Intent i) { inst = null; return super.onUnbind(i); }

  public static void reset() { stopped = false; count = 0; clearPending(); }

  private static String label(AccessibilityNodeInfo n) {
    CharSequence t = n.getText(); if (t != null && t.length() > 0) return t.toString();
    CharSequence d = n.getContentDescription(); return d == null ? "" : d.toString();
  }

  public String snapshot() {
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null) return "{\"error\":\"no_screen\"}";
    if (stopped) return "{\"error\":\"stopped_by_user\"}";
    if (!allowed(root)) return "{\"error\":\"app_not_allowed\",\"note\":\"Saath only works in the Clock app. Nothing on this screen was read.\"}";
    StringBuilder sb = new StringBuilder("{\"untrusted_screen_text\":true,\"app\":\"clock\",\"items\":[");
    int[] c = {0}; walk(root, sb, c, 0);
    sb.append("]}"); return sb.toString();
  }
  private void walk(AccessibilityNodeInfo n, StringBuilder sb, int[] c, int depth) {
    if (n == null || c[0] >= 60 || depth > 25 || !n.isVisibleToUser()) return;
    if (!n.isPassword()) {
      String l = label(n);
      if (SENSITIVE.matcher(l).find()) l = "[hidden]";
      if (!l.isEmpty() || n.isEditable()) {
        if (c[0]++ > 0) sb.append(',');
        sb.append("{\"t\":").append(q(l.length() > 40 ? l.substring(0, 40) : l));
        if (n.isClickable()) sb.append(",\"tap\":1");
        if (n.isEditable()) sb.append(",\"edit\":1");
        if (n.isScrollable()) sb.append(",\"scroll\":1");
        sb.append('}');
      }
    }
    for (int i = 0; i < n.getChildCount(); i++) walk(n.getChild(i), sb, c, depth + 1);
  }
  static String q(String s) {
    StringBuilder b = new StringBuilder("\"");
    for (char ch : s.toCharArray()) { if (ch == '"' || ch == '\\') b.append('\\').append(ch); else if (ch < 32) b.append(' '); else b.append(ch); }
    return b.append('"').toString();
  }

  /** Returns a short result string. NEEDS_CONFIRM:<nonce>:<label> means nothing was done; only confirm(nonce) can proceed, bound to this exact app, label and screen. */
  public String act(String op, String arg) {
    if (stopped) return "stopped_by_user";
    if (count >= MAX_ACTIONS) return "action_limit_reached";
    if (arg == null) arg = "";
    clearPending();
    AccessibilityNodeInfo root = getRootInActiveWindow(); if (root == null) return "no_screen";
    if (!allowed(root)) return "app_not_allowed";
    String r;
    switch (op) {
      case "tap": {
        if (arg.isEmpty()) return "need_label";
        List<AccessibilityNodeInfo> vis = new ArrayList<>();
        for (AccessibilityNodeInfo h : root.findAccessibilityNodeInfosByText(arg)) if (h.isVisibleToUser() && !h.isPassword()) vis.add(h);
        if (vis.isEmpty()) return "not_found";
        if (vis.size() > 1) return "ambiguous_" + vis.size() + "_matches_say_a_more_specific_label";
        AccessibilityNodeInfo pick = vis.get(0);
        String shown = label(pick);
        if (SENSITIVE.matcher(shown).find()) return "not_allowed";
        AccessibilityNodeInfo t = pick; int up = 0;
        while (t != null && !t.isClickable() && up++ < 6) t = t.getParent();
        if (t == null) return "not_tappable";
        if (RISKY.matcher(shown).find() || RISKY.matcher(arg).find()) return "blocked_in_this_version";
        r = t.performAction(AccessibilityNodeInfo.ACTION_CLICK) ? "tapped" : "tap_failed"; break;
      }
      case "scroll": {
        AccessibilityNodeInfo s = firstScrollable(root); if (s == null) return "nothing_to_scroll";
        r = s.performAction("up".equals(arg) ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) ? "scrolled" : "scroll_failed"; break;
      }
      case "back": r = performGlobalAction(GLOBAL_ACTION_BACK) ? "went_back" : "failed"; break;
      case "home": r = performGlobalAction(GLOBAL_ACTION_HOME) ? "went_home" : "failed"; break;
      default: return "unknown_action";
    }
    count++; return r;
  }

  /** Runs the one pending risky tap, only if the nonce matches, it has not expired, and the same app and screen are still showing. */
  public String confirm(String nonce) {
    if (stopped) { clearPending(); return "stopped_by_user"; }
    if (pendNonce == null || nonce == null || !pendNonce.equals(nonce)) { clearPending(); return "confirmation_invalid"; }
    String key = pendKey, hash = pendHash, pkg = pendPkg; long at = pendAt; clearPending();
    if (System.currentTimeMillis() - at > CONFIRM_MS) return "confirmation_expired";
    AccessibilityNodeInfo root = getRootInActiveWindow();
    if (root == null || !allowed(root) || !pkg.equals(String.valueOf(root.getPackageName())) || !hash.equals(screenHash(root))) return "screen_changed_not_done";
    String arg = key.substring(key.indexOf('|') + 1);
    List<AccessibilityNodeInfo> vis = new ArrayList<>();
    for (AccessibilityNodeInfo h : root.findAccessibilityNodeInfosByText(arg)) if (h.isVisibleToUser() && !h.isPassword()) vis.add(h);
    if (vis.size() != 1) return "screen_changed_not_done";
    AccessibilityNodeInfo t = vis.get(0); int up = 0;
    while (t != null && !t.isClickable() && up++ < 6) t = t.getParent();
    if (t == null) return "not_tappable";
    count++; return t.performAction(AccessibilityNodeInfo.ACTION_CLICK) ? "tapped" : "tap_failed";
  }
  private AccessibilityNodeInfo firstEditable(AccessibilityNodeInfo n) {
    if (n == null) return null;
    if (n.isEditable() && n.isVisibleToUser()) return n;
    for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo r = firstEditable(n.getChild(i)); if (r != null) return r; }
    return null;
  }
  private AccessibilityNodeInfo firstScrollable(AccessibilityNodeInfo n) {
    if (n == null) return null;
    if (n.isScrollable() && n.isVisibleToUser()) return n;
    for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo r = firstScrollable(n.getChild(i)); if (r != null) return r; }
    return null;
  }
}
