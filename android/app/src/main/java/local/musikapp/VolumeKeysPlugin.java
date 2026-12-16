package local.musikapp;

import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.support.v4.media.session.MediaSessionCompat;
import android.util.Log;
import androidx.media.VolumeProviderCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Field;

/**
 * Lässt die Lautstärketasten des Handys ein anderes Gerät regeln (wie bei Spotify Connect).
 *
 * Im Vordergrund: Solange das Web das Abfangen eingeschaltet hat, schluckt MainActivity die Tasten und meldet sie
 * hierher; die Systemlautstärke bleibt unverändert. Standard ist aus.
 *
 * Im Hintergrund und bei ausgeschaltetem Bildschirm gibt Android die Tasten nicht an die App, sondern an die aktive
 * Mediensitzung. Darum meldet setRemote die Sitzung des Media-Session-Plugins (Benachrichtigung mit dem Titel des
 * anderen Geräts) als „entfernte Wiedergabe“ mit eigener Lautstärke 0–100. Android zeigt dann seinen Lautstärkeregler
 * für dieses Gerät und schickt Tasten und Regler hierher statt an den Lautsprecher des Handys.
 */
@CapacitorPlugin(name = "VolumeKeys")
public class VolumeKeysPlugin extends Plugin {

    private static final String TAG = "VolumeKeys";
    // Ein Tastendruck ändert die Lautstärke um 5 von 100, wie stepVolume im Web
    private static final int STEP = 5;
    // Die Sitzung entsteht erst, wenn das Media-Session-Plugin seinen Dienst gebunden hat: so lange erneut versuchen
    private static final long RETRY_MS = 500;
    private static final int RETRIES = 40;

    // Die Activity fragt die Tasten im UI-Thread ab, das Web setzt den Schalter von einem anderen Thread
    private static volatile boolean capture = false;
    private static volatile VolumeKeysPlugin instance;

    // Ab hier nur im UI-Thread
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean remoteOn = false;
    private int remoteLevel = 50;
    private int attempts = 0;
    private boolean warned = false;
    private MediaSessionCompat boundSession;
    private VolumeProviderCompat provider;
    private final Runnable retry = this::applyRemote;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void setCapture(PluginCall call) {
        capture = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    /** on: ein anderes Gerät wird gesteuert; volume: dessen Lautstärke 0–1. */
    @PluginMethod
    public void setRemote(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Double volume = call.getDouble("volume");
        int level = volume == null || volume.isNaN() ? 50 : clamp((int) Math.round(volume * 100));
        main.post(() -> {
            remoteOn = on;
            remoteLevel = level;
            attempts = 0;
            applyRemote();
        });
        call.resolve();
    }

    private void applyRemote() {
        main.removeCallbacks(retry);
        MediaSessionCompat session = findSession();
        if (session == null) {
            // Der Dienst startet erst mit dem Stand „spielt“ in der Benachrichtigung
            if (remoteOn && attempts++ < RETRIES) main.postDelayed(retry, RETRY_MS);
            return;
        }
        if (remoteOn) {
            if (provider != null && boundSession == session) {
                provider.setCurrentVolume(remoteLevel);
                return;
            }
            provider = new VolumeProviderCompat(VolumeProviderCompat.VOLUME_CONTROL_ABSOLUTE, 100, remoteLevel) {
                @Override
                public void onAdjustVolume(int direction) {
                    if (direction != AudioManager.ADJUST_RAISE && direction != AudioManager.ADJUST_LOWER) return;
                    boolean up = direction == AudioManager.ADJUST_RAISE;
                    // Der Regler von Android bewegt sich sofort mit, der echte Stand kommt danach vom Web
                    setCurrentVolume(clamp(getCurrentVolume() + (up ? STEP : -STEP)));
                    report(up ? "up" : "down");
                }

                @Override
                public void onSetVolumeTo(int volume) {
                    int level = clamp(volume);
                    setCurrentVolume(level);
                    reportLevel(level);
                }
            };
            session.setPlaybackToRemote(provider);
            boundSession = session;
        } else if (boundSession != null) {
            // Nur die Sitzung zurückstellen, die wir umgestellt haben; eine neue Sitzung ist ohnehin lokal
            if (boundSession == session) session.setPlaybackToLocal(AudioManager.STREAM_MUSIC);
            boundSession = null;
            provider = null;
        }
    }

    // Die Sitzung des Media-Session-Plugins (@capgo/capacitor-media-session): Sie liegt in privaten Feldern
    // (MediaSessionPlugin.service, MediaSessionService.mediaSession). Ohne sie bleibt alles wie bisher.
    private MediaSessionCompat findSession() {
        try {
            PluginHandle handle = getBridge().getPlugin("MediaSession");
            Object plugin = handle == null ? null : handle.getInstance();
            if (plugin == null) return null;
            Object service = read(plugin, "service");
            if (service == null) return null;
            Object session = read(service, "mediaSession");
            return session instanceof MediaSessionCompat ? (MediaSessionCompat) session : null;
        } catch (Throwable err) {
            if (!warned) Log.w(TAG, "Mediensitzung nicht gefunden, Lautstärketasten im Hintergrund bleiben am Handy", err);
            warned = true;
            return null;
        }
    }

    private static Object read(Object owner, String name) throws ReflectiveOperationException {
        Field field = owner.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field.get(owner);
    }

    private static int clamp(int level) {
        return Math.max(0, Math.min(100, level));
    }

    /** Wird von MainActivity beim Wechsel in den Hintergrund aufgerufen: bis zum nächsten on=true normal. */
    static void release() {
        capture = false;
    }

    static boolean isCapturing() {
        return capture && instance != null;
    }

    /** Meldet einen Tastendruck ("up" oder "down") an das Web. */
    static void report(String direction) {
        VolumeKeysPlugin plugin = instance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("direction", direction);
        plugin.notifyListeners("volumeKey", data);
    }

    /** Meldet einen am Regler von Android gewählten Wert (0–100) an das Web. */
    static void reportLevel(int level) {
        VolumeKeysPlugin plugin = instance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("volume", level / 100.0);
        plugin.notifyListeners("volumeSet", data);
    }

    @Override
    protected void handleOnDestroy() {
        capture = false;
        instance = null;
        main.removeCallbacks(retry);
        remoteOn = false;
        applyRemote();
    }
}
