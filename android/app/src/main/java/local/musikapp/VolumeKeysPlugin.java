package local.musikapp;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lässt die Lautstärketasten des Handys ein anderes Gerät regeln (wie bei Spotify Connect). Solange das Web
 * das Abfangen eingeschaltet hat, schluckt MainActivity die Tasten und meldet sie hierher; die Systemlautstärke
 * bleibt unverändert. Standard ist aus.
 */
@CapacitorPlugin(name = "VolumeKeys")
public class VolumeKeysPlugin extends Plugin {

    // Die Activity fragt die Tasten im UI-Thread ab, das Web setzt den Schalter von einem anderen Thread
    private static volatile boolean capture = false;
    private static volatile VolumeKeysPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void setCapture(PluginCall call) {
        capture = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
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

    @Override
    protected void handleOnDestroy() {
        capture = false;
        instance = null;
    }
}
