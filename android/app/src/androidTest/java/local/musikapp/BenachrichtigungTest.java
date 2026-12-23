package local.musikapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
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
}
