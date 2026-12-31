package local.musikapp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.capgo.mediasession.MediaSessionService;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.function.Supplier;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Der direkte Weg zu einem anderen Gerät (MX Connect), ohne die Oberfläche: Im Hintergrund schläft das Web, Knöpfe der
 * Benachrichtigung und Lautstärke kamen dort erst beim nächsten Öffnen der App an. Hier gehen sie selbst an den
 * Vergleichsdienst, und die Benachrichtigung holt sich danach den neuen Stand (Titel, Cover, Pause, Stelle).
 *
 * Adresse und Zugang gibt das Web über VolumeKeysPlugin.setRemote mit, solange ein anderes Gerät gesteuert wird.
 */
final class ConnectDirect {

    private static final String TAG = "ConnectDirect";
    // So lange nach einem Knopf nachsehen: gleich, und noch einmal, falls das Gerät langsam war
    private static final long[] LOOK_AFTER = { 500, 2000 };
    // Am Ende des Titels kommt der nächste: kurz danach nachsehen
    private static final long NEXT_AFTER = 1500;

    private static final class Target {

        final String id;
        final String url;
        final String token;
        final String cover;

        Target(String url, String token, String cover) {
            this.url = url;
            this.token = token;
            this.cover = cover;
            this.id = deviceOf(url);
        }
    }

    private final Context context;
    private final Supplier<Object> service;
    private final Supplier<MediaSessionCompat> session;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final Runnable look = this::look;
    private final Runnable nextTitle = this::look;
    private volatile Target target;
    // Beim Gedrückthalten kommen viele Werte: nur der jüngste geht raus, ältere Aufträge verfallen
    private volatile int pendingLevel = -1;
    private PowerManager.WakeLock awake;
    private BroadcastReceiver screen;

    /** service und session: der laufende Dienst des Media-Session-Plugins und seine Sitzung, null ohne Benachrichtigung */
    ConnectDirect(Context context, Supplier<Object> service, Supplier<MediaSessionCompat> session) {
        this.context = context.getApplicationContext();
        this.service = service;
        this.session = session;
    }

    /** url: POST-Adresse für Befehle (…/devices/{id}/cmd); cover: Adresse eines Covers mit {id}. Ohne url oder token: aus */
    void set(String url, String token, String cover) {
        boolean usable = token != null && url != null && (url.startsWith("https://") || url.startsWith("http://")) && deviceOf(url) != null;
        target = usable ? new Target(url, token, cover) : null;
        main.post(() -> {
            listen(target != null);
            if (target == null) main.removeCallbacksAndMessages(null);
            else planNext();
        });
    }

    void close() {
        target = null;
        main.removeCallbacksAndMessages(null);
        main.post(() -> listen(false));
        net.shutdown();
    }

    /** Kennung des Geräts aus der Adresse für Befehle, null wenn sie anders aussieht */
    static String deviceOf(String url) {
        if (url == null || !url.endsWith("/cmd")) return null;
        String[] parts = url.split("/");
        return parts.length > 3 && "devices".equals(parts[parts.length - 3]) ? parts[parts.length - 2] : null;
    }

    /** Die Geräteliste zur Adresse für Befehle */
    static String listOf(String url) {
        return url.substring(0, url.lastIndexOf("/devices/")) + "/devices";
    }

    /** Knopf der Benachrichtigung als Befehl des Dienstes; null, wenn es ihn dort nicht gibt */
    static String commandOf(String action, double seekTime) {
        switch (action) {
            case "play":
            case "pause":
                return "{\"name\":\"" + action + "\"}";
            case "nexttrack":
                return "{\"name\":\"next\"}";
            case "previoustrack":
                return "{\"name\":\"previous\"}";
            case "seekto":
                return Double.isNaN(seekTime) || seekTime < 0 ? null : String.format(Locale.ROOT, "{\"name\":\"seek\",\"arg\":%.3f}", seekTime);
            default:
                return null;
        }
    }

    /** Schickt die Lautstärke (0–100). false: kein direkter Weg bekannt, das Web soll es tun */
    boolean volume(int level) {
        Target to = target;
        if (to == null) return false;
        pendingLevel = level;
        return run(() -> {
            int value = pendingLevel;
            if (value < 0) return;
            pendingLevel = -1;
            send(to, String.format(Locale.ROOT, "{\"name\":\"setVolume\",\"arg\":%.2f}", value / 100.0));
        });
    }

    /** Ein Knopf der Benachrichtigung. false: kein direkter Weg bekannt, das Web soll es tun */
    boolean press(String action, double seekTime) {
        Target to = target;
        String command = to == null ? null : commandOf(action, seekTime);
        if (command == null) return false;
        stayAwake();
        boolean taken = run(() -> send(to, command));
        if (!taken) return false;
        main.post(() -> {
            // Der Knopf springt sofort um, der echte Stand folgt
            if ("play".equals(action)) show(null, true, -1, -1);
            else if ("pause".equals(action)) show(null, false, -1, -1);
            else if ("seekto".equals(action)) show(null, null, seekTime, -1);
            for (long wait : LOOK_AFTER) main.postDelayed(look, wait);
        });
        return true;
    }

    private boolean run(Runnable job) {
        try {
            net.execute(job);
            return true;
        } catch (RejectedExecutionException err) {
            return false;
        }
    }

    // Kopfhörertaste bei ausgeschaltetem Bildschirm: Ohne Sperre schläft der Prozessor wieder ein, bevor der Befehl raus ist
    private void stayAwake() {
        if (awake == null) {
            PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (power == null) return;
            awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MXAudio:Fernbedienung");
            awake.setReferenceCounted(false);
        }
        awake.acquire(10_000);
    }

    // Bildschirm an: Auf dem Sperrbildschirm soll stehen, was dort wirklich läuft
    private void listen(boolean on) {
        if (on == (screen != null)) return;
        if (!on) {
            context.unregisterReceiver(screen);
            screen = null;
            return;
        }
        screen = new BroadcastReceiver() {
            @Override
            public void onReceive(Context from, Intent intent) {
                look();
            }
        };
        ContextCompat.registerReceiver(context, screen, new IntentFilter(Intent.ACTION_SCREEN_ON), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    // ── Stand holen und zeigen ──
    private void look() {
        Target from = target;
        if (from == null) return;
        run(() -> {
            try {
                String answer = request(listOf(from.url), from.token, null);
                JSONObject device = find(new JSONObject(answer).optJSONArray("devices"), from.id);
                if (device == null || device.isNull("track")) return;
                main.post(() -> {
                    if (target == from) apply(from, device);
                });
            } catch (Exception err) {
                Log.w(TAG, "Stand des anderen Geräts nicht geholt", err);
            }
        });
    }

    private static JSONObject find(JSONArray devices, String id) {
        for (int i = 0; devices != null && i < devices.length(); i++) {
            JSONObject device = devices.optJSONObject(i);
            if (device != null && id.equals(device.optString("id"))) return device;
        }
        return null;
    }

    private void apply(Target from, JSONObject device) {
        JSONObject track = device.optJSONObject("track");
        if (track == null) return;
        String title = track.optString("name");
        String artist = track.optString("artist");
        String name = device.optString("name");
        String line = artist.isEmpty() ? name : name.isEmpty() ? artist : artist + " · " + name;
        // Hat das Web den Titel schon gezeigt, bleibt sein Cover
        boolean fresh = !title.equals(shownTitle());
        show(fresh ? new String[] { title, line, track.optString("album") } : null, device.optBoolean("playing"), device.optDouble("position", 0), device.optDouble("duration", 0));
        planNext();
        if (fresh) loadCover(from, title, track.isNull("imageId") ? null : track.optString("imageId"));
    }

    private void loadCover(Target from, String title, String image) {
        String address = image == null ? null : image.startsWith("https://") ? image : from.cover == null ? null : from.cover.replace("{id}", image);
        run(() -> {
            Bitmap cover = address == null ? null : picture(address);
            main.post(() -> {
                if (!title.equals(shownTitle())) return;
                MediaSessionService to = running();
                if (to == null) return;
                to.setArtwork(cover);
                to.update();
            });
        });
    }

    private MediaSessionService running() {
        Object found = service.get();
        return found instanceof MediaSessionService ? (MediaSessionService) found : null;
    }

    private String shownTitle() {
        MediaSessionCompat shown = session.get();
        MediaMetadataCompat data = shown == null ? null : shown.getController().getMetadata();
        return data == null ? null : data.getString(MediaMetadataCompat.METADATA_KEY_TITLE);
    }

    private PlaybackStateCompat shownState() {
        MediaSessionCompat shown = session.get();
        return shown == null ? null : shown.getController().getPlaybackState();
    }

    private static long positionOf(PlaybackStateCompat state) {
        boolean runs = state.getState() == PlaybackStateCompat.STATE_PLAYING;
        return state.getPosition() + (runs ? SystemClock.elapsedRealtime() - state.getLastPositionUpdateTime() : 0);
    }

    /** Nur auf dem Haupt-Thread. null oder negativ: bleibt, wie es ist; Zeiten in Sekunden */
    private void show(String[] text, Boolean playing, double position, double duration) {
        MediaSessionService to = running();
        PlaybackStateCompat before = shownState();
        if (to == null || before == null) return;
        if (text != null) {
            to.setTitle(text[0]);
            to.setArtist(text[1]);
            to.setAlbum(text[2]);
        }
        if (duration > 0) to.setDuration(Math.round(duration * 1000));
        // Ohne neue Stelle an der jetzigen bleiben, sonst springt der Balken auf die zuletzt gemeldete zurück
        to.setPosition(position >= 0 ? Math.round(position * 1000) : positionOf(before));
        if (playing != null) to.setPlaybackState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED);
        to.update();
    }

    // Kurz nach dem Ende des laufenden Titels nachsehen. Weckt das Handy nicht: Schläft es, holt es der Bildschirm nach
    private void planNext() {
        main.removeCallbacks(nextTitle);
        PlaybackStateCompat state = shownState();
        MediaSessionCompat shown = session.get();
        MediaMetadataCompat data = shown == null ? null : shown.getController().getMetadata();
        long duration = data == null ? 0 : data.getLong(MediaMetadataCompat.METADATA_KEY_DURATION);
        if (state == null || duration <= 0 || state.getState() != PlaybackStateCompat.STATE_PLAYING) return;
        main.postDelayed(nextTitle, Math.max(0, duration - positionOf(state)) + NEXT_AFTER);
    }

    // ── Netz ──
    private static void send(Target to, String command) {
        try {
            request(to.url, to.token, command);
        } catch (Exception err) {
            Log.w(TAG, "Befehl an das andere Gerät nicht gesendet", err);
        }
    }

    private static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(address).openConnection();
        http.setConnectTimeout(5000);
        http.setReadTimeout(8000);
        http.setInstanceFollowRedirects(false);
        return http;
    }

    private static String request(String address, String token, String body) throws IOException {
        HttpURLConnection http = open(address);
        try {
            http.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                http.setRequestMethod("POST");
                http.setDoOutput(true);
                http.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = http.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = http.getResponseCode();
            if (status >= 300) throw new IOException("Antwort " + status);
            try (InputStream in = http.getInputStream()) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] part = new byte[8192];
                for (int n = in.read(part); n >= 0; n = in.read(part)) all.write(part, 0, n);
                return new String(all.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            http.disconnect();
        }
    }

    private static Bitmap picture(String address) {
        HttpURLConnection http = null;
        try {
            http = open(address);
            try (InputStream in = http.getInputStream()) {
                return BitmapFactory.decodeStream(in);
            }
        } catch (IOException err) {
            Log.w(TAG, "Cover nicht geladen", err);
            return null;
        } finally {
            if (http != null) http.disconnect();
        }
    }
}
