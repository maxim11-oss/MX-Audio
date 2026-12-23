package local.musikapp;

import android.util.Log;
import com.capgo.mediasession.MediaSessionPlugin;
import com.getcapacitor.JSArray;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Das Media-Session-Plugin, ohne dass es die App beendet: Beginnt die Musik, während die App im Hintergrund ist (etwa
 * vom PC übergeben), verbietet Android ab Version 12 den Start des Vordergrunddienstes mit einer Ausnahme. Capacitor
 * macht daraus einen Absturz. Hier bekommt das Web stattdessen einen Fehler und versucht es beim Öffnen noch einmal
 * (native/mediaFocus.js, refused und reopened).
 *
 * Außerdem laufen die Meldungen auf dem Haupt-Thread, auf dem sich auch der Dienst verbindet. Kamen sie vom Thread der
 * Plugins mitten in die Verbindung, rechnete der Dienst seine Knöpfe aus, bevor er sie kannte: Die Benachrichtigung
 * stand dann ohne Zurück, Pause und Weiter da, bis man einmal anhielt.
 */
@CapacitorPlugin(name = "MediaSession")
public class SafeMediaSessionPlugin extends MediaSessionPlugin {

    @Override
    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            try {
                super.setPlaybackState(call);
            } catch (IllegalStateException err) {
                // ForegroundServiceStartNotAllowedException (ab Android 12) ist eine IllegalStateException
                Log.w("MediaSession", "Benachrichtigung startet im Hintergrund nicht", err);
                call.reject("Im Hintergrund nicht erlaubt");
            }
        });
    }

    @Override
    @PluginMethod
    public void setPositionState(PluginCall call) {
        getBridge().executeOnMainThread(() -> super.setPositionState(call));
    }

    @Override
    @PluginMethod
    public void setMetadata(PluginCall call) {
        // Eine Adresse lädt das Plugin selbst aus dem Netz, das darf nicht auf den Haupt-Thread
        if (loadsFromNet(call.getArray("artwork"))) super.setMetadata(call);
        else getBridge().executeOnMainThread(() -> super.setMetadata(call));
    }

    private static boolean loadsFromNet(JSArray artwork) {
        for (int i = 0; artwork != null && i < artwork.length(); i++) {
            if (artwork.optJSONObject(i) != null && artwork.optJSONObject(i).optString("src").startsWith("http")) return true;
        }
        return false;
    }
}
