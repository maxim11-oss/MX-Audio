package local.musikapp;

import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.support.v4.media.MediaBrowserCompat.MediaItem;
import android.support.v4.media.MediaDescriptionCompat;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.annotation.NonNull;
import androidx.media.MediaBrowserServiceCompat;
import androidx.media.utils.MediaConstants;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Android Auto: Das Auto verbindet sich mit diesem Dienst, blättert durch die Bibliothek (onLoadChildren) und steuert
 * die Wiedergabe über die Mediensitzung hier.
 *
 * Die Musik spielt in der WebView der App. Darum fragt der Dienst die Listen über AutoPlugin beim Web an und gibt
 * alle Befehle (Play, Weiter, „diesen Titel abspielen“, Sprachsuche) dorthin weiter. Das Web spiegelt umgekehrt Titel,
 * Cover und Stand in diese Sitzung (setNow/setState). Läuft die App nicht, zeigt das Auto einen Hinweis;
 * sobald sie startet, lädt es von selbst neu (appStarted).
 *
 * Eine eigene, feste Sitzung: Die des Media-Session-Plugins entsteht nur während der Wiedergabe neu, ein
 * MediaBrowserService braucht aber eine Sitzung für seine ganze Laufzeit.
 */
public class AutoBrowserService extends MediaBrowserServiceCompat {

    static final String ROOT = "root";
    private static final long ANSWER_MS = 10_000;
    private static final long ACTIONS = PlaybackStateCompat.ACTION_PLAY
        | PlaybackStateCompat.ACTION_PAUSE
        | PlaybackStateCompat.ACTION_PLAY_PAUSE
        | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
        | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
        | PlaybackStateCompat.ACTION_SEEK_TO
        | PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID
        | PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH;

    // Letzter gespiegelter Stand: gilt auch, wenn der Dienst erst später startet (nur im UI-Thread ändern)
    private static String title = "";
    private static String artist = "";
    private static String album = "";
    private static Bitmap artwork;
    private static long durationMs = 0;
    private static boolean playing = false;
    private static boolean hasTrack = false;
    private static long positionMs = 0;
    // Einmalige Meldung („Nichts gefunden zu …“), gilt bis zum nächsten Stand
    private static String notice = "";

    private static volatile AutoBrowserService instance;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private MediaSessionCompat session;
    private final Map<Integer, Result<List<MediaItem>>> pending = new HashMap<>();
    private int nextRequest = 1;
    // Ordner, die gerade nur den Hinweis zeigen
    private final Set<String> hinted = new HashSet<>();

    @Override
    public void onCreate() {
        super.onCreate();
        session = new MediaSessionCompat(this, "MXAudioAuto");
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                send("play", null, null);
            }

            @Override
            public void onPause() {
                send("pause", null, null);
            }

            @Override
            public void onStop() {
                send("pause", null, null);
            }

            @Override
            public void onSkipToNext() {
                send("nexttrack", null, null);
            }

            @Override
            public void onSkipToPrevious() {
                send("previoustrack", null, null);
            }

            @Override
            public void onSeekTo(long pos) {
                Bundle extras = new Bundle();
                extras.putDouble("seekTime", pos / 1000.0);
                send("seekto", null, extras);
            }

            @Override
            public void onPlayFromMediaId(String mediaId, Bundle extras) {
                send("playFromMediaId", mediaId, null);
            }

            @Override
            public void onPlayFromSearch(String query, Bundle extras) {
                send("playFromSearch", query == null ? "" : query, extras);
            }
        });
        setSessionToken(session.getSessionToken());
        instance = this;
        applyMeta();
        applyState();
    }

    @Override
    public void onDestroy() {
        instance = null;
        for (Result<List<MediaItem>> result : pending.values()) result.sendResult(new ArrayList<>());
        pending.clear();
        session.setActive(false);
        session.release();
        super.onDestroy();
    }

    @Override
    public BrowserRoot onGetRoot(@NonNull String clientPackageName, int clientUid, Bundle rootHints) {
        if (!AutoClients.allowed(this, clientPackageName, clientUid)) return null;
        // Android fragt nach einem Neustart nach dem zuletzt gehörten Titel; ohne offene App kann hier nichts spielen
        if (rootHints != null && rootHints.getBoolean(BrowserRoot.EXTRA_RECENT)) return null;
        session.setActive(true);
        Bundle extras = new Bundle();
        // Listen statt Kacheln, wie in der App
        extras.putBoolean("android.media.browse.CONTENT_STYLE_SUPPORTED", true);
        extras.putInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", 1);
        extras.putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", 1);
        return new BrowserRoot(ROOT, extras);
    }

    @Override
    public void onLoadChildren(@NonNull String parentId, @NonNull Result<List<MediaItem>> result) {
        if (!AutoPlugin.ready()) {
            hinted.add(parentId);
            result.sendResult(closedHint());
            applyState();
            return;
        }
        result.detach();
        int id = nextRequest++;
        pending.put(id, result);
        AutoPlugin.askChildren(id, parentId);
        // Antwortet das Web nicht, bekommt das Auto einen Hinweis statt eines ewigen Ladekreises
        main.postDelayed(() -> finish(id, hint("retry:" + parentId, "Deine Musik ist gerade nicht erreichbar", "Noch einmal versuchen")), ANSWER_MS);
    }

    private List<MediaItem> closedHint() {
        return hint("closed", "Öffne MX Audio auf dem Handy", "Danach erscheint hier deine Bibliothek");
    }

    private static List<MediaItem> hint(String id, String title, String subtitle) {
        List<MediaItem> items = new ArrayList<>();
        MediaDescriptionCompat hint = new MediaDescriptionCompat.Builder().setMediaId(id).setTitle(title).setSubtitle(subtitle).build();
        items.add(new MediaItem(hint, MediaItem.FLAG_BROWSABLE));
        return items;
    }

    private void send(String action, String value, Bundle extras) {
        if (!AutoPlugin.command(action, value, extras)) applyState();
    }

    // ── Vom Plugin (beliebiger Thread) ──

    static void answer(int requestId, List<MediaItem> items) {
        main.post(() -> {
            AutoBrowserService service = instance;
            if (service != null) service.finish(requestId, items);
        });
    }

    private void finish(int requestId, List<MediaItem> items) {
        Result<List<MediaItem>> result = pending.remove(requestId);
        if (result != null) result.sendResult(items);
    }

    /** Die App ist jetzt offen: Ordner mit dem Hinweis neu laden lassen und den Fehler wegnehmen. */
    static void appStarted() {
        main.post(() -> {
            AutoBrowserService service = instance;
            if (service == null) return;
            List<String> stale = new ArrayList<>(service.hinted);
            service.hinted.clear();
            for (String id : stale) service.notifyChildrenChanged(id);
            service.applyState();
        });
    }

    /** Die App wurde beendet: Hier spielt nichts mehr, das Auto soll es nicht weiter behaupten. */
    static void appClosed() {
        main.post(() -> {
            playing = false;
            hasTrack = false;
            positionMs = 0;
            notice = "";
            AutoBrowserService service = instance;
            if (service != null) service.applyState();
        });
    }

    static void say(String message) {
        main.post(() -> {
            notice = message;
            AutoBrowserService service = instance;
            if (service != null) service.applyState();
        });
    }

    static void setMeta(String newTitle, String newArtist, String newAlbum, Bitmap newArtwork, long newDuration) {
        main.post(() -> {
            title = newTitle;
            artist = newArtist;
            album = newAlbum;
            artwork = newArtwork;
            durationMs = newDuration;
            AutoBrowserService service = instance;
            if (service != null) service.applyMeta();
        });
    }

    static void setArtwork(String forTitle, Bitmap newArtwork) {
        main.post(() -> {
            // Ein neuerer Titel hat inzwischen übernommen
            if (!forTitle.equals(title)) return;
            artwork = newArtwork;
            AutoBrowserService service = instance;
            if (service != null) service.applyMeta();
        });
    }

    static void setState(boolean newPlaying, boolean newHasTrack, long newPosition) {
        main.post(() -> {
            playing = newPlaying;
            hasTrack = newHasTrack;
            positionMs = newPosition;
            notice = "";
            AutoBrowserService service = instance;
            if (service != null) service.applyState();
        });
    }

    private void applyMeta() {
        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs);
        if (artwork != null) meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork);
        session.setMetadata(meta.build());
    }

    private void applyState() {
        PlaybackStateCompat.Builder state = new PlaybackStateCompat.Builder().setActions(ACTIONS);
        if (!AutoPlugin.ready()) {
            // Im Stand zeigt das Auto dazu einen Knopf, der die App auf dem Handy öffnet
            Bundle open = new Bundle();
            open.putString(MediaConstants.PLAYBACK_STATE_EXTRAS_KEY_ERROR_RESOLUTION_ACTION_LABEL, "Öffnen");
            open.putParcelable(MediaConstants.PLAYBACK_STATE_EXTRAS_KEY_ERROR_RESOLUTION_ACTION_INTENT,
                PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE));
            state.setExtras(open);
            state.setState(PlaybackStateCompat.STATE_ERROR, 0, 0)
                .setErrorMessage(PlaybackStateCompat.ERROR_CODE_APP_ERROR, "Öffne MX Audio auf dem Handy");
        } else if (!hasTrack) {
            state.setState(PlaybackStateCompat.STATE_NONE, 0, 0);
        } else {
            state.setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED, positionMs, playing ? 1f : 0f);
        }
        // Läuft etwas, bleibt der Stand und die Meldung erscheint nur kurz; sonst steht sie anstelle des Players
        if (AutoPlugin.ready() && !notice.isEmpty()) {
            if (!hasTrack) state.setState(PlaybackStateCompat.STATE_ERROR, 0, 0);
            state.setErrorMessage(PlaybackStateCompat.ERROR_CODE_APP_ERROR, notice);
        }
        session.setPlaybackState(state.build());
    }
}
