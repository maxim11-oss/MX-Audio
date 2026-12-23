package local.musikapp;

import android.content.Intent;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.MotionEvent;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private final SmoothTouch smooth = new SmoothTouch(this);

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlaybackLockPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(OfflineStorePlugin.class);
        registerPlugin(AppIconPlugin.class);
        registerPlugin(VolumeKeysPlugin.class);
        registerPlugin(ShareImagePlugin.class);
        registerPlugin(StatsWidgetPlugin.class);
        registerPlugin(AutoPlugin.class);
        registerPlugin(ScreenshotPlugin.class);
        super.onCreate(savedInstanceState);
        // Ersetzt das Plugin gleichen Namens aus dem Paket: Es würde die App beenden, wenn Musik im Hintergrund beginnt
        getBridge().registerPlugin(SafeMediaSessionPlugin.class);
        // Der nächste Titel startet von selbst, auch wenn die App gerade im Hintergrund läuft
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        // Nicht noch einmal, wenn Android die Oberfläche nur wiederherstellt
        if (savedInstanceState == null) AutoPlugin.voiceSearch(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        AutoPlugin.voiceSearch(intent);
    }

    @Override
    public void onPause() {
        // Nur im Vordergrund steuern die Tasten ein anderes Gerät; das Web schaltet es danach wieder ein
        VolumeKeysPlugin.release();
        smooth.stop();
        super.onPause();
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        smooth.touched(event);
        return super.dispatchTouchEvent(event);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if ((code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN)
                && VolumeKeysPlugin.isCapturing()) {
            // Drücken und Wiederholen beim Gedrückthalten melden, Loslassen nur verschlucken
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                VolumeKeysPlugin.report(code == KeyEvent.KEYCODE_VOLUME_UP ? "up" : "down");
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
