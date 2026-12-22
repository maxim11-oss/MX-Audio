package local.musikapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.net.wifi.WifiManager;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Hält Prozessor und WLAN wach, solange Musik läuft. Ohne das schläft das Handy bei ausgeschaltetem
 * Bildschirm ein, die Musik stockt, und der nächste Titel lädt nicht mehr.
 *
 * Solange Musik läuft, meldet es dem Web außerdem mit „noisy“, wenn der Kopfhörer abgezogen wird oder Bluetooth abreißt.
 * Chrome hält dann selbst an, die WebView nicht: Die Musik spielte laut über den Lautsprecher weiter.
 */
@CapacitorPlugin(name = "PlaybackLock")
public class PlaybackLockPlugin extends Plugin {

    // Spätestens nach vier Stunden ohne neue Meldung gibt die App die Sperren von selbst frei
    private static final long TIMEOUT = 4 * 60 * 60 * 1000L;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private BroadcastReceiver noisy;

    @Override
    @SuppressWarnings("deprecation")
    public void load() {
        Context context = getContext().getApplicationContext();
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (power != null) {
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MXAudio:Wiedergabe");
            wakeLock.setReferenceCounted(false);
        }
        WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "MXAudio:Wiedergabe");
            wifiLock.setReferenceCounted(false);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("playing", false))) acquire();
        else if (Boolean.TRUE.equals(call.getBoolean("hold", false))) linger();
        else release();
        call.resolve();
    }

    // Nach dem Anhalten bleibt der Prozessor noch drei Minuten wach: Wer in der Benachrichtigung wieder auf
    // Wiedergabe tippt, soll nicht auf eine eingeschlafene App treffen. Danach gibt das Handy ihn frei.
    private static final long LINGER = 3 * 60 * 1000L;

    private boolean lingering = false;

    private synchronized void listenNoisy() {
        if (noisy != null) return;
        noisy = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                notifyListeners("noisy", new JSObject());
            }
        };
        ContextCompat.registerReceiver(
            getContext().getApplicationContext(),
            noisy,
            new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    private synchronized void ignoreNoisy() {
        if (noisy == null) return;
        getContext().getApplicationContext().unregisterReceiver(noisy);
        noisy = null;
    }

    private void linger() {
        ignoreNoisy();
        // Wiederholte Meldungen im Pausenzustand dürfen die drei Minuten nicht verlängern
        if (!lingering && wakeLock != null) {
            if (wakeLock.isHeld()) wakeLock.release();
            wakeLock.acquire(LINGER);
            lingering = true;
        }
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    }

    private void acquire() {
        listenNoisy();
        lingering = false;
        if (wakeLock != null) wakeLock.acquire(TIMEOUT);
        if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
    }

    private void release() {
        ignoreNoisy();
        lingering = false;
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    }

    @Override
    protected void handleOnDestroy() {
        release();
    }
}
