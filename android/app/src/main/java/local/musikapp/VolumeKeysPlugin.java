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
 *
 * Direkt senden (Maxim 18.12.): Im Hintergrund schläft das Web, die Meldungen an die Listener blieben liegen und das
 * andere Gerät änderte die Lautstärke erst beim nächsten Öffnen der App. Gibt das Web mit setRemote eine Adresse und
 * einen Zugang mit, schickt das Plugin den Befehl setVolume selbst an den Vergleichsdienst (ConnectDirect) und meldet dem
 * Web nichts, damit beim Öffnen nichts doppelt ankommt. Die Knöpfe der Benachrichtigung gehen denselben Weg (press).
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

    // Direkter Weg zum anderen Gerät, solange eines gesteuert wird
    private ConnectDirect direct;

    @Override
    public void load() {
        direct = new ConnectDirect(getContext(), this::findService, this::findSession);
        instance = this;
    }

    @PluginMethod
    public void setCapture(PluginCall call) {
        capture = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    /** on: ein anderes Gerät wird gesteuert; volume: dessen Lautstärke 0–1; url, token, cover: der direkte Weg dorthin. */
    @PluginMethod
    public void setRemote(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Double volume = call.getDouble("volume");
        int level = volume == null || volume.isNaN() ? 50 : clamp((int) Math.round(volume * 100));
        direct.set(on ? call.getString("url") : null, call.getString("token"), call.getString("cover"));
        main.post(() -> {
            remoteOn = on;
            remoteLevel = level;
            attempts = 0;
            applyRemote();
        });
        call.resolve();
    }

    /** Läuft der Dienst mit der Benachrichtigung? Nur dann haben Medientasten einen Empfänger (MediaButtons). */
    static boolean hasSession() {
        VolumeKeysPlugin plugin = instance;
        return plugin != null && plugin.findSession() != null;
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
                    int level = clamp(getCurrentVolume() + (up ? STEP : -STEP));
                    setCurrentVolume(level);
                    if (!direct.volume(level)) report(up ? "up" : "down");
                }

                @Override
                public void onSetVolumeTo(int volume) {
                    int level = clamp(volume);
                    setCurrentVolume(level);
                    if (!direct.volume(level)) reportLevel(level);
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
    private Object findService() {
        try {
            PluginHandle handle = getBridge().getPlugin("MediaSession");
            Object plugin = handle == null ? null : handle.getInstance();
            return plugin == null ? null : read(plugin, "service");
        } catch (Throwable err) {
            return missing(err);
        }
    }

    private MediaSessionCompat findSession() {
        Object service = findService();
        if (service == null) return null;
        try {
            Object session = read(service, "mediaSession");
            return session instanceof MediaSessionCompat ? (MediaSessionCompat) session : null;
        } catch (Throwable err) {
            return missing(err);
        }
    }

    private <T> T missing(Throwable err) {
        if (!warned) Log.w(TAG, "Mediensitzung nicht gefunden, Lautstärketasten im Hintergrund bleiben am Handy", err);
        warned = true;
        return null;
    }

    private static Object read(Object owner, String name) throws ReflectiveOperationException {
        // Das Feld kann in der Oberklasse liegen (SafeMediaSessionPlugin erbt vom Plugin)
        for (Class<?> type = owner.getClass(); type != null; type = type.getSuperclass()) {
            try {
                Field field = type.getDeclaredField(name);
                field.setAccessible(true);
                return field.get(owner);
            } catch (NoSuchFieldException err) {
                // eine Klasse höher suchen
            }
        }
        throw new NoSuchFieldException(name);
    }

    /**
     * Ein Knopf der Benachrichtigung, während ein anderes Gerät gesteuert wird. Nur im Hintergrund: Vorn ist das Web wach
     * und zeigt den neuen Stand sofort überall. false: Das Web soll es tun.
     */
    static boolean press(String action, double seekTime) {
        VolumeKeysPlugin plugin = instance;
        return plugin != null && !plugin.inFront && plugin.direct.press(action, seekTime);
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

    // Vom Öffnen bis die App nicht mehr zu sehen ist
    private volatile boolean inFront = true;

    @Override
    protected void handleOnStart() {
        inFront = true;
    }

    @Override
    protected void handleOnStop() {
        inFront = false;
    }

    @Override
    protected void handleOnDestroy() {
        // Startet die App sofort wieder, hat sich die neue Oberfläche vielleicht schon eingetragen
        if (instance == this) {
            capture = false;
            instance = null;
        }
        main.removeCallbacks(retry);
        remoteOn = false;
        applyRemote();
        direct.close();
    }
}
