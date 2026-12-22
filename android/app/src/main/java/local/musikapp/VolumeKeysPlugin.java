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
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
 * einen Zugang mit, schickt das Plugin den Befehl setVolume selbst an den Vergleichsdienst (der letzte Wert gewinnt)
 * und meldet dem Web nichts, damit beim Öffnen nichts doppelt ankommt.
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

    // Direkter Weg zum Vergleichsdienst (POST …/devices/{id}/cmd); null: über das Web wie bisher
    private volatile String commandUrl;
    private volatile String commandToken;
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    // Beim Gedrückthalten kommen viele Werte: nur der jüngste geht raus, ältere Aufträge verfallen
    private volatile int pendingLevel = -1;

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
        String url = call.getString("url");
        String token = call.getString("token");
        boolean direct = on && url != null && token != null && (url.startsWith("https://") || url.startsWith("http://"));
        commandUrl = direct ? url : null;
        commandToken = direct ? token : null;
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
                    if (!sendDirect(level)) report(up ? "up" : "down");
                }

                @Override
                public void onSetVolumeTo(int volume) {
                    int level = clamp(volume);
                    setCurrentVolume(level);
                    if (!sendDirect(level)) reportLevel(level);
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

    /** Schickt die Lautstärke selbst an das andere Gerät. false: kein direkter Weg bekannt, das Web soll es tun. */
    private boolean sendDirect(int level) {
        String url = commandUrl;
        String token = commandToken;
        if (url == null || token == null) return false;
        pendingLevel = level;
        net.execute(() -> {
            int value = pendingLevel;
            if (value < 0) return;
            pendingLevel = -1;
            post(url, token, value);
        });
        return true;
    }

    private static void post(String address, String token, int level) {
        HttpURLConnection http = null;
        try {
            http = (HttpURLConnection) new URL(address).openConnection();
            http.setRequestMethod("POST");
            http.setConnectTimeout(5000);
            http.setReadTimeout(8000);
            http.setInstanceFollowRedirects(false);
            http.setDoOutput(true);
            http.setRequestProperty("Content-Type", "application/json");
            http.setRequestProperty("Authorization", "Bearer " + token);
            byte[] body = String.format(Locale.ROOT, "{\"name\":\"setVolume\",\"arg\":%.2f}", level / 100.0).getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = http.getOutputStream()) {
                out.write(body);
            }
            int status = http.getResponseCode();
            if (status >= 300) Log.w(TAG, "Lautstärke an das andere Gerät: Antwort " + status);
        } catch (Exception err) {
            Log.w(TAG, "Lautstärke an das andere Gerät nicht gesendet", err);
        } finally {
            if (http != null) http.disconnect();
        }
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
        // Startet die App sofort wieder, hat sich die neue Oberfläche vielleicht schon eingetragen
        if (instance == this) {
            capture = false;
            instance = null;
        }
        main.removeCallbacks(retry);
        remoteOn = false;
        commandUrl = null;
        commandToken = null;
        applyRemote();
        net.shutdown();
    }
}
