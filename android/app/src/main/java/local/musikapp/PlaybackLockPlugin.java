package local.musikapp;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.PowerManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Hält Prozessor und WLAN wach, solange Musik läuft. Ohne das schläft das Handy bei ausgeschaltetem
 * Bildschirm ein, die Musik stockt, und der nächste Titel lädt nicht mehr.
 */
@CapacitorPlugin(name = "PlaybackLock")
public class PlaybackLockPlugin extends Plugin {

    // Spätestens nach vier Stunden ohne neue Meldung gibt die App die Sperren von selbst frei
    private static final long TIMEOUT = 4 * 60 * 60 * 1000L;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    @Override
    @SuppressWarnings("deprecation")
    public void load() {
        Context context = getContext().getApplicationContext();
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (power != null) {
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Musikapp:Wiedergabe");
            wakeLock.setReferenceCounted(false);
        }
        WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Musikapp:Wiedergabe");
            wifiLock.setReferenceCounted(false);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("playing", false))) acquire();
        else release();
        call.resolve();
    }

    private void acquire() {
        if (wakeLock != null) wakeLock.acquire(TIMEOUT);
        if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
    }

    private void release() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    }

    @Override
    protected void handleOnDestroy() {
        release();
    }
}
