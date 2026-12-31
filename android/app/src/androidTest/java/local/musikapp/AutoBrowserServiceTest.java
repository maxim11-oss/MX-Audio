package local.musikapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.app.SearchManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.provider.MediaStore;
import android.support.v4.media.MediaBrowserCompat;
import android.support.v4.media.MediaBrowserCompat.MediaItem;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaControllerCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.annotation.NonNull;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Android Auto ohne Auto: verbindet sich wie das Auto mit AutoBrowserService und blättert. Ohne laufende App kommt
 * der Hinweis, mit laufender App liefert das Web (native/auto.js) die vier Ordner der Startseite.
 */
@RunWith(AndroidJUnit4.class)
public class AutoBrowserServiceTest {

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    private MediaBrowserCompat connect() throws InterruptedException {
        AtomicReference<MediaBrowserCompat> browser = new AtomicReference<>();
        CountDownLatch connected = new CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            MediaBrowserCompat b = new MediaBrowserCompat(
                context,
                new ComponentName(context, AutoBrowserService.class),
                new MediaBrowserCompat.ConnectionCallback() {
                    @Override
                    public void onConnected() {
                        connected.countDown();
                    }
                },
                null
            );
            browser.set(b);
            b.connect();
        });
        assertTrue("Verbindung zum Dienst", connected.await(10, TimeUnit.SECONDS));
        return browser.get();
    }

    private List<MediaItem> children(MediaBrowserCompat browser, String parentId) throws InterruptedException {
        AtomicReference<List<MediaItem>> got = new AtomicReference<>();
        CountDownLatch loaded = new CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> browser.subscribe(parentId, new MediaBrowserCompat.SubscriptionCallback() {
            @Override
            public void onChildrenLoaded(@NonNull String id, @NonNull List<MediaItem> items) {
                got.set(new ArrayList<>(items));
                loaded.countDown();
            }
        }));
        assertTrue("Liste " + parentId, loaded.await(15, TimeUnit.SECONDS));
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> browser.unsubscribe(parentId));
        return got.get();
    }

    private static List<String> titles(List<MediaItem> items) {
        List<String> out = new ArrayList<>();
        for (MediaItem item : items) out.add(String.valueOf(item.getDescription().getTitle()));
        return out;
    }

    @Test
    public void ohneAppKommtDerHinweis() throws Exception {
        MediaBrowserCompat browser = connect();
        try {
            assertEquals(AutoBrowserService.ROOT, browser.getRoot());
            List<MediaItem> items = children(browser, AutoBrowserService.ROOT);
            assertEquals(List.of("Öffne MX Audio auf dem Handy"), titles(items));
            MediaControllerCompat controller = new MediaControllerCompat(context, browser.getSessionToken());
            PlaybackStateCompat state = controller.getPlaybackState();
            assertNotNull(state);
            assertEquals(PlaybackStateCompat.STATE_ERROR, state.getState());
            assertTrue("Auto darf aus Listen und per Sprache abspielen", (state.getActions() & PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID) != 0
                && (state.getActions() & PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH) != 0);
        } finally {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(browser::disconnect);
        }
    }

    // Nur mit angemeldetem Konto (im Emulator: Test-Jellyfin aus test/ui/fakeJellyfin.mjs), sonst übersprungen
    @Test
    public void playlistBlaetternUndAbspielen() throws Exception {
        try (ActivityScenario<MainActivity> ignored = ActivityScenario.launch(MainActivity.class)) {
            long end = System.currentTimeMillis() + 30_000;
            while (!AutoPlugin.ready() && System.currentTimeMillis() < end) Thread.sleep(250);
            assertTrue("Web hört auf das Auto", AutoPlugin.ready());
            MediaBrowserCompat browser = connect();
            try {
                List<MediaItem> playlists = children(browser, "playlists");
                assumeTrue("angemeldet und mit Playlists", !playlists.isEmpty() && !playlists.get(0).getMediaId().startsWith("retry:"));
                assertTrue(playlists.get(0).isBrowsable());
                List<MediaItem> tracks = children(browser, playlists.get(0).getMediaId());
                assertTrue("Playlist hat Titel", !tracks.isEmpty());
                MediaItem first = tracks.get(0);
                assertTrue(first.isPlayable());
                MediaControllerCompat controller = new MediaControllerCompat(context, browser.getSessionToken());
                controller.getTransportControls().playFromMediaId(first.getMediaId(), null);
                String want = String.valueOf(first.getDescription().getTitle());
                long until = System.currentTimeMillis() + 20_000;
                while (System.currentTimeMillis() < until) {
                    PlaybackStateCompat state = controller.getPlaybackState();
                    boolean titled = controller.getMetadata() != null && want.equals(controller.getMetadata().getDescription().getTitle() + "");
                    if (titled && state != null && state.getState() == PlaybackStateCompat.STATE_PLAYING) break;
                    Thread.sleep(250);
                }
                assertEquals(want, String.valueOf(controller.getMetadata().getDescription().getTitle()));
                assertEquals(PlaybackStateCompat.STATE_PLAYING, controller.getPlaybackState().getState());
                // Pause aus dem Auto kommt im Player an
                controller.getTransportControls().pause();
                until = System.currentTimeMillis() + 10_000;
                while (controller.getPlaybackState().getState() != PlaybackStateCompat.STATE_PAUSED && System.currentTimeMillis() < until) Thread.sleep(250);
                assertEquals(PlaybackStateCompat.STATE_PAUSED, controller.getPlaybackState().getState());
            } finally {
                InstrumentationRegistry.getInstrumentation().runOnMainSync(browser::disconnect);
            }
        }
    }

    // Das Auto war zuerst da: Der Hinweis verschwindet von selbst, sobald die App offen ist
    @Test
    public void hinweisVerschwindetWennDieAppOeffnet() throws Exception {
        MediaBrowserCompat browser = connect();
        try {
            LinkedBlockingQueue<List<String>> shown = new LinkedBlockingQueue<>();
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> browser.subscribe(AutoBrowserService.ROOT, new MediaBrowserCompat.SubscriptionCallback() {
                @Override
                public void onChildrenLoaded(@NonNull String id, @NonNull List<MediaItem> items) {
                    shown.add(titles(items));
                }
            }));
            assertEquals(List.of("Öffne MX Audio auf dem Handy"), shown.poll(15, TimeUnit.SECONDS));
            try (ActivityScenario<MainActivity> ignored = ActivityScenario.launch(MainActivity.class)) {
                assertEquals(List.of("Zuletzt gehört", "Lieblingssongs", "Playlists", "Alben"), shown.poll(30, TimeUnit.SECONDS));
            }
        } finally {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(browser::disconnect);
        }
    }

    // „Hey Google, spiel Stronger auf MX Audio“ bei geschlossener App. Nur mit angemeldetem Konto, sonst übersprungen
    @Test
    public void spracheOeffnetDieAppUndSpielt() throws Exception {
        MediaBrowserCompat browser = connect();
        MediaControllerCompat controller = new MediaControllerCompat(context, browser.getSessionToken());
        Intent intent = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
            .setClass(context, MainActivity.class)
            .putExtra(SearchManager.QUERY, "Stronger");
        try (ActivityScenario<MainActivity> ignored = ActivityScenario.launch(intent)) {
            long end = System.currentTimeMillis() + 30_000;
            while (!AutoPlugin.ready() && System.currentTimeMillis() < end) Thread.sleep(250);
            List<MediaItem> playlists = children(browser, "playlists");
            assumeTrue("angemeldet", !playlists.isEmpty() && !playlists.get(0).getMediaId().startsWith("retry:"));
            end = System.currentTimeMillis() + 20_000;
            while (controller.getPlaybackState().getState() != PlaybackStateCompat.STATE_PLAYING && System.currentTimeMillis() < end) Thread.sleep(250);
            assertEquals(PlaybackStateCompat.STATE_PLAYING, controller.getPlaybackState().getState());
            // Dauer kam als Integer und fiel auf 0 zurück (Zahl.java)
            assertTrue(controller.getMetadata().getLong(MediaMetadataCompat.METADATA_KEY_DURATION) > 0);
        } finally {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(browser::disconnect);
        }
    }

    @Test
    public void mitAppLiefertDasWebDieOrdner() throws Exception {
        try (ActivityScenario<MainActivity> ignored = ActivityScenario.launch(MainActivity.class)) {
            // Das Web lädt und meldet sich beim Plugin an
            long end = System.currentTimeMillis() + 30_000;
            while (!AutoPlugin.ready() && System.currentTimeMillis() < end) Thread.sleep(250);
            assertTrue("Web hört auf das Auto", AutoPlugin.ready());
            MediaBrowserCompat browser = connect();
            try {
                List<MediaItem> items = children(browser, AutoBrowserService.ROOT);
                assertEquals(List.of("Zuletzt gehört", "Lieblingssongs", "Playlists", "Alben"), titles(items));
                for (MediaItem item : items) assertTrue(item.isBrowsable());
            } finally {
                InstrumentationRegistry.getInstrumentation().runOnMainSync(browser::disconnect);
            }
        }
    }

    // Titel, Dauer und Cover kommen mit der Benachrichtigung (SafeMediaSessionPlugin); nur mit Text steht kein altes Cover da
    @Test
    public void autoZeigtDasCoverDesLetztenTitels() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            long end = System.currentTimeMillis() + 30_000;
            while (!AutoPlugin.ready() && System.currentTimeMillis() < end) Thread.sleep(250);
            assertTrue("Web hört auf das Auto", AutoPlugin.ready());
            Thread.sleep(1000);
            MediaBrowserCompat browser = connect();
            try {
                MediaControllerCompat controller = new MediaControllerCompat(context, browser.getSessionToken());
                String quick = BenachrichtigungTest.track("Rot", "#ff0000") + BenachrichtigungTest.track("Blau", "#0000ff");
                scenario.onActivity((activity) -> activity.getBridge().getWebView().evaluateJavascript(quick, null));
                Thread.sleep(2000);
                MediaMetadataCompat shown = controller.getMetadata();
                assertEquals("Blau", shown.getString(MediaMetadataCompat.METADATA_KEY_TITLE));
                assertEquals(240000, shown.getLong(MediaMetadataCompat.METADATA_KEY_DURATION));
                assertEquals(Color.BLUE, BenachrichtigungTest.middle(shown.getBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART)));
                String text = "Capacitor.nativePromise('MediaSession','setMetadata',{title:'Ohne',artist:'A',album:'B',artwork:[]});";
                scenario.onActivity((activity) -> activity.getBridge().getWebView().evaluateJavascript(text, null));
                Thread.sleep(500);
                assertEquals("Ohne", controller.getMetadata().getString(MediaMetadataCompat.METADATA_KEY_TITLE));
                assertEquals(Color.TRANSPARENT, BenachrichtigungTest.middle(controller.getMetadata().getBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART)));
            } finally {
                InstrumentationRegistry.getInstrumentation().runOnMainSync(browser::disconnect);
            }
        }
    }
}
