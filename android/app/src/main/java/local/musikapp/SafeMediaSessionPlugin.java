package local.musikapp;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import android.util.Log;
import com.capgo.mediasession.MediaSessionPlugin;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Field;
import org.json.JSONObject;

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

    /**
     * Titel und Cover für Benachrichtigung, Sperrbildschirm und Android Auto. Das Cover wird hier im Thread der Plugins
     * entschlüsselt, der einen Aufruf nach dem anderen abarbeitet: Ein altes Cover kommt nie nach dem neuen Titel an.
     * Ohne Cover behält die Benachrichtigung das bisherige, bis das neue da ist; das Auto zeigt so lange keines.
     */
    @Override
    @PluginMethod
    public void setMetadata(PluginCall call) {
        String src = source(call.getArray("artwork"));
        Bitmap cover = decode(src);
        AutoBrowserService.setMeta(call.getString("title", ""), call.getString("artist", ""), call.getString("album", ""), cover, Zahl.ganz(call, "durationMs", 0));
        // Eine Adresse lädt das Plugin selbst aus dem Netz, das darf nicht auf den Haupt-Thread
        if (src.startsWith("http")) {
            super.setMetadata(call);
            return;
        }
        getBridge().executeOnMainThread(() -> {
            if (src.startsWith("data:") && putArtwork(cover)) call.getData().remove("artwork");
            super.setMetadata(call);
        });
    }

    /**
     * Knöpfe der Benachrichtigung, des Sperrbildschirms und am Kopfhörer. Läuft es auf einem anderen Gerät und ist die App im
     * Hintergrund, gehen sie ohne das Web dorthin: Schläft es, kämen sie erst beim nächsten Öffnen an.
     */
    @Override
    public void actionCallback(String action, JSObject data) {
        if (!VolumeKeysPlugin.press(action, data.optDouble("seekTime"))) super.actionCallback(action, data);
    }

    /** Das fertige Bild in das private Feld des Plugins. false: Es heißt anders, dann entschlüsselt das Plugin selbst */
    private boolean putArtwork(Bitmap cover) {
        try {
            Field field = MediaSessionPlugin.class.getDeclaredField("artwork");
            field.setAccessible(true);
            field.set(this, cover);
            return true;
        } catch (ReflectiveOperationException | RuntimeException err) {
            Log.w("MediaSession", "Cover geht den langsamen Weg", err);
            return false;
        }
    }

    /** Das erste Bild der Liste, leer ohne Cover */
    private static String source(JSArray artwork) {
        for (int i = 0; artwork != null && i < artwork.length(); i++) {
            JSONObject image = artwork.optJSONObject(i);
            if (image != null && image.has("src")) return image.optString("src");
        }
        return "";
    }

    /** Data-URL als Bild; null, wenn es keine ist oder das Bild kaputt */
    private static Bitmap decode(String src) {
        int comma = src.indexOf(',');
        if (!src.startsWith("data:") || comma < 0) return null;
        try {
            byte[] bytes = Base64.decode(src.substring(comma + 1), Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException err) {
            return null;
        }
    }
}
