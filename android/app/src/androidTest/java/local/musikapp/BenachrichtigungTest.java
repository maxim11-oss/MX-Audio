package local.musikapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Benachrichtigung der Wiedergabe: Knöpfe und Stelle. Das Web meldet hier wie native/android.js, nur ohne Musik. */
@RunWith(AndroidJUnit4.class)
public class BenachrichtigungTest {

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Before
    public void erlauben() {
        // Schon erlaubt (adb install -g): UiAutomation nicht anfassen, das kann ein anderes Prüfwerkzeug belegen
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && context.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission(context.getPackageName(), "android.permission.POST_NOTIFICATIONS");
        }
    }

    private static void js(ActivityScenario<MainActivity> scenario, String code) {
        scenario.onActivity((activity) -> activity.getBridge().getWebView().evaluateJavascript(code, null));
    }

    private static String call(String method, String options) {
        return "Capacitor.nativePromise('MediaSession','" + method + "'," + options + ");";
    }

    private Notification shown() {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        for (StatusBarNotification entry : manager.getActiveNotifications()) {
            if (Notification.CATEGORY_TRANSPORT.equals(entry.getNotification().category)) return entry.getNotification();
        }
        return null;
    }

    private static ActivityScenario<MainActivity> open() throws InterruptedException {
        ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class);
        long end = System.currentTimeMillis() + 30_000;
        while (!AutoPlugin.ready() && System.currentTimeMillis() < end) Thread.sleep(250);
        assertTrue("Web ist da", AutoPlugin.ready());
        Thread.sleep(1000);
        return scenario;
    }

    // Wie beim ersten Titel nach dem Öffnen: Meldungen kommen, während sich der Dienst noch verbindet
    @Test
    public void knoepfeSindVonAnfangAnDa() throws Exception {
        try (ActivityScenario<MainActivity> scenario = open()) {
            for (int round = 1; round <= 15; round++) {
                js(scenario, call("setMetadata", "{title:'Eins',artist:'A',album:'B',artwork:[]}")
                    + call("setPlaybackState", "{playbackState:'playing'}")
                    + "for(let i=0;i<60;i++)setTimeout(()=>{" + call("setPlaybackState", "{playbackState:'playing'}") + call("setPositionState", "{duration:240,position:i/1000,playbackRate:1}") + "},i/2);");
                Thread.sleep(700);
                Notification notification = shown();
                assertNotNull("Benachrichtigung steht, Runde " + round, notification);
                assertEquals("Zurück, Pause, Weiter in Runde " + round, 3, notification.actions == null ? 0 : notification.actions.length);
                js(scenario, call("setPlaybackState", "{playbackState:'none'}"));
                Thread.sleep(300);
            }
        }
    }

    // Das Plugin gibt eine gleiche Stelle nicht weiter; darum weicht native/mediaFocus.js (createPosition) um 1 ms ab
    @Test
    public void naechsterTitelBeginntVorn() throws Exception {
        try (ActivityScenario<MainActivity> scenario = open()) {
            js(scenario, call("setPlaybackState", "{playbackState:'playing'}") + call("setPositionState", "{duration:240,position:0,playbackRate:1}"));
            Thread.sleep(2500);
            js(scenario, call("setPlaybackState", "{playbackState:'playing'}") + call("setPositionState", "{duration:240,position:0.001,playbackRate:1}"));
            Thread.sleep(300);
            MediaSession.Token token = shown().extras.getParcelable(Notification.EXTRA_MEDIA_SESSION);
            PlaybackState state = new MediaController(context, token).getPlaybackState();
            long now = state.getPosition() + android.os.SystemClock.elapsedRealtime() - state.getLastPositionUpdateTime();
            assertTrue("Stelle " + now + " ms", now < 1500);
            js(scenario, call("setPlaybackState", "{playbackState:'none'}"));
        }
    }

    /** Titel wie aus native/android.js: erst der Text, dann das Cover als Data-URL in einer Farbe */
    static String track(String title, String color) {
        return call("setMetadata", "{title:'" + title + "',artist:'A',album:'B',durationMs:240000,artwork:[]}")
            + "{const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.fillStyle='" + color + "';x.fillRect(0,0,512,512);"
            + call("setMetadata", "{title:'" + title + "',artist:'A',album:'B',durationMs:240000,artwork:[{src:c.toDataURL('image/png')}]}") + "}";
    }

    static int middle(Bitmap cover) {
        return cover == null ? Color.TRANSPARENT : cover.getPixel(cover.getWidth() / 2, cover.getHeight() / 2);
    }

    private MediaMetadata metadata() {
        MediaSession.Token token = shown().extras.getParcelable(Notification.EXTRA_MEDIA_SESSION);
        return new MediaController(context, token).getMetadata();
    }

    // Schnell weiter: Am Ende steht das Cover des letzten Titels. Ein kaputtes Bild nimmt das alte weg
    @Test
    public void coverGehoertZumLetztenTitel() throws Exception {
        try (ActivityScenario<MainActivity> scenario = open()) {
            js(scenario, call("setPlaybackState", "{playbackState:'playing'}"));
            Thread.sleep(700);
            for (int round = 0; round < 5; round++) js(scenario, track("Rot", "#ff0000") + track("Blau", "#0000ff"));
            Thread.sleep(2000);
            assertEquals("Blau", metadata().getString(MediaMetadata.METADATA_KEY_TITLE));
            assertEquals(Color.BLUE, middle(metadata().getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)));
            js(scenario, call("setMetadata", "{title:'Kaputt',artist:'A',album:'B',artwork:[{src:'data:image/png;base64,AAAA'}]}"));
            Thread.sleep(500);
            assertEquals("Kaputt", metadata().getString(MediaMetadata.METADATA_KEY_TITLE));
            assertEquals(Color.TRANSPARENT, middle(metadata().getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)));
            js(scenario, call("setPlaybackState", "{playbackState:'none'}"));
        }
    }

    // MX Connect im Hintergrund: Die Knöpfe gehen ohne das Web an das andere Gerät, und der neue Titel steht danach da. Das Web
    // meldet hier gar keine eigenen Aktionen, käme also nie an die Reihe.
    @Test
    public void knoepfeSteuernDasAndereGeraetImHintergrund() throws Exception {
        List<String> seen = Collections.synchronizedList(new ArrayList<>());
        try (ServerSocket server = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1")); ActivityScenario<MainActivity> scenario = open()) {
            Thread service = new Thread(() -> {
                while (!server.isClosed()) {
                    try (Socket socket = server.accept()) {
                        BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                        String first = in.readLine();
                        int length = 0;
                        for (String line = in.readLine(); line != null && !line.isEmpty(); line = in.readLine()) {
                            if (line.toLowerCase(Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(line.substring(15).trim());
                        }
                        char[] body = new char[length];
                        for (int n = 0; n < length; ) n += in.read(body, n, length - n);
                        if (first.startsWith("POST")) seen.add(first.split(" ")[1] + " " + new String(body));
                        String json = "{\"devices\":[{\"id\":\"geraet-0001\",\"name\":\"PC\",\"playing\":true,\"position\":7,\"duration\":240,\"track\":{\"name\":\"Zwei\",\"artist\":\"A\",\"album\":\"B\",\"imageId\":null}}]}";
                        socket.getOutputStream().write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + json.length() + "\r\nConnection: close\r\n\r\n" + json).getBytes(StandardCharsets.UTF_8));
                    } catch (IOException err) {
                        // Ende des Tests
                    }
                }
            });
            service.start();
            js(scenario, call("setMetadata", "{title:'Eins',artist:'A · PC',album:'B',artwork:[]}") + call("setPlaybackState", "{playbackState:'playing'}") + call("setPositionState", "{duration:240,position:5,playbackRate:1}"));
            js(scenario, "Capacitor.nativePromise('VolumeKeys','setRemote',{on:true,volume:0.5,url:'http://127.0.0.1:" + server.getLocalPort() + "/devices/geraet-0001/cmd',token:'probe'});");
            Thread.sleep(700);
            scenario.moveToState(Lifecycle.State.CREATED);
            MediaSession.Token token = shown().extras.getParcelable(Notification.EXTRA_MEDIA_SESSION);
            MediaController controller = new MediaController(context, token);
            controller.getTransportControls().pause();
            Thread.sleep(250);
            assertEquals(PlaybackState.STATE_PAUSED, controller.getPlaybackState().getState());
            controller.getTransportControls().skipToNext();
            Thread.sleep(1500);
            assertEquals(Arrays.asList("/devices/geraet-0001/cmd {\"name\":\"pause\"}", "/devices/geraet-0001/cmd {\"name\":\"next\"}"), new ArrayList<>(seen));
            assertEquals("Zwei", controller.getMetadata().getString(MediaMetadata.METADATA_KEY_TITLE));
            assertEquals("A · PC", controller.getMetadata().getString(MediaMetadata.METADATA_KEY_ARTIST));
            assertEquals(PlaybackState.STATE_PLAYING, controller.getPlaybackState().getState());
            scenario.moveToState(Lifecycle.State.RESUMED);
            js(scenario, "Capacitor.nativePromise('VolumeKeys','setRemote',{on:false});" + call("setPlaybackState", "{playbackState:'none'}"));
            Thread.sleep(300);
        }
    }
}
