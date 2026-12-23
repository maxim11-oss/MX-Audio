package local.musikapp;

import android.app.Activity;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.MotionEvent;
import android.view.Window;
import android.view.WindowManager;

/**
 * Flüssiges Wischen: Viele Handys lassen Web-Apps bei 60 Bildern pro Sekunde, auch wenn der Bildschirm 90 oder 120 kann.
 * Solange man die App berührt und kurz danach (Nachrollen, Seitenwechsel), bittet das Fenster um die höchste Bildrate. In Ruhe
 * entscheidet wieder Android: Der Player bleibt lange offen, und 120 Hz im Stand kosten nur Akku.
 * Es bleibt eine Bitte. Stellt man das Handy auf 60 Hz oder spart es Strom, gilt das.
 */
final class SmoothTouch {
    /** Etwas länger als das längste Nachrollen */
    private static final long REST_MS = 4000;

    private final Activity activity;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable rest = () -> ask(0);

    SmoothTouch(Activity activity) {
        this.activity = activity;
    }

    void touched(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            handler.removeCallbacks(rest);
            ask(best());
        } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            handler.removeCallbacks(rest);
            handler.postDelayed(rest, REST_MS);
        }
    }

    void stop() {
        handler.removeCallbacks(rest);
        ask(0);
    }

    private float best() {
        Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? activity.getDisplay() : activity.getWindowManager().getDefaultDisplay();
        if (display == null) return 0;
        Display.Mode now = display.getMode();
        Display.Mode[] modes = display.getSupportedModes();
        int[] widths = new int[modes.length];
        int[] heights = new int[modes.length];
        float[] rates = new float[modes.length];
        for (int i = 0; i < modes.length; i++) {
            widths[i] = modes[i].getPhysicalWidth();
            heights[i] = modes[i].getPhysicalHeight();
            rates[i] = modes[i].getRefreshRate();
        }
        return fastest(now.getPhysicalWidth(), now.getPhysicalHeight(), widths, heights, rates);
    }

    /** Höchste Bildrate in derselben Auflösung; 0, wenn es nichts über 60 gibt und Android entscheiden soll. */
    static float fastest(int width, int height, int[] widths, int[] heights, float[] rates) {
        float best = 0;
        for (int i = 0; i < rates.length; i++) {
            if (widths[i] == width && heights[i] == height && rates[i] > best) best = rates[i];
        }
        return best > 61 ? best : 0;
    }

    private void ask(float rate) {
        Window window = activity.getWindow();
        WindowManager.LayoutParams params = window.getAttributes();
        if (params.preferredRefreshRate == rate) return;
        params.preferredRefreshRate = rate;
        window.setAttributes(params);
    }
}
