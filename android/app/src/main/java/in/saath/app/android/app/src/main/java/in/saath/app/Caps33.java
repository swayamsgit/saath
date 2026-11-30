package in.saath.app;

import android.content.Context;
import android.content.Intent;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.SpeechRecognizer;
import android.annotation.TargetApi;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** API 33+ only. Asks the phone's recogniser which languages it lists. A "false" here only warns; it never blocks listening. */
@TargetApi(33)
final class Caps33 {
  static void probe(Context ctx, Intent hi, Intent or, Consumer<boolean[]> out) {
    final boolean[] ok = new boolean[2]; final int[] left = {2};
    one(ctx, hi, "hi", 0, ok, left, out);
    one(ctx, or, "or", 1, ok, left, out);
  }
  private static void one(Context ctx, Intent i, String key, int idx, boolean[] ok, int[] left, Consumer<boolean[]> out) {
    try {
      SpeechRecognizer p = SpeechRecognizer.createSpeechRecognizer(ctx);
      p.checkRecognitionSupport(i, ctx.getMainExecutor(), new RecognitionSupportCallback() {
        @Override public void onSupportResult(RecognitionSupport s) {
          List<String> all = new ArrayList<>();
          all.addAll(s.getInstalledOnDeviceLanguages()); all.addAll(s.getSupportedOnDeviceLanguages()); all.addAll(s.getOnlineLanguages());
          for (String l : all) if (l.equals(key + "-IN") || l.equals(key)) ok[idx] = true;
          fin(left, ok, out); p.destroy();
        }
        @Override public void onError(int e) { fin(left, ok, out); p.destroy(); }
      });
    } catch (Throwable t) { fin(left, ok, out); }
  }
  private static void fin(int[] left, boolean[] ok, Consumer<boolean[]> out) { if (--left[0] == 0) out.accept(ok); }
}
