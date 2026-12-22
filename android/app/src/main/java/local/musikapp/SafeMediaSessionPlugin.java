package local.musikapp;

import android.util.Log;
import com.capgo.mediasession.MediaSessionPlugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Das Media-Session-Plugin, ohne dass es die App beendet: Beginnt die Musik, während die App im Hintergrund ist (etwa
 * vom PC übergeben), verbietet Android ab Version 12 den Start des Vordergrunddienstes mit einer Ausnahme. Capacitor
 * macht daraus einen Absturz. Hier bekommt das Web stattdessen einen Fehler und versucht es beim Öffnen noch einmal
 * (native/mediaFocus.js, refused und reopened).
 */
@CapacitorPlugin(name = "MediaSession")
public class SafeMediaSessionPlugin extends MediaSessionPlugin {

    @Override
    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        try {
            super.setPlaybackState(call);
        } catch (IllegalStateException err) {
            // ForegroundServiceStartNotAllowedException (ab Android 12) ist eine IllegalStateException
            Log.w("MediaSession", "Benachrichtigung startet im Hintergrund nicht", err);
            call.reject("Im Hintergrund nicht erlaubt");
        }
    }
}
