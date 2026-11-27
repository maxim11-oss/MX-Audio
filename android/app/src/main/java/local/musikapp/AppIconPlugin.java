package local.musikapp;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Wechselt die Farbe des App-Icons. Android kann ein Icon nicht zur Laufzeit umfärben: Jede Farbe ist ein
 * eigener Eintrag im App-Menü (activity-alias im Manifest), von denen immer genau einer eingeschaltet ist.
 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    // Kennung aus web/src/appIcons.js und Name des Eintrags; die erste Zeile ist ab Werk an
    private static final String[][] ICONS = { { "orange", "IconOrange" }, { "blau", "IconBlau" } };

    private ComponentName component(String alias) {
        return new ComponentName(getContext().getPackageName(), "local.musikapp." + alias);
    }

    @PluginMethod
    public void get(PluginCall call) {
        PackageManager manager = getContext().getPackageManager();
        String id = ICONS[0][0];
        for (String[] icon : ICONS) {
            if (manager.getComponentEnabledSetting(component(icon[1])) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                id = icon[0];
            }
        }
        JSObject result = new JSObject();
        result.put("id", id);
        call.resolve(result);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String id = call.getString("id", "");
        String chosen = null;
        for (String[] icon : ICONS) {
            if (icon[0].equals(id)) chosen = icon[1];
        }
        if (chosen == null) {
            call.reject("Unbekanntes Icon");
            return;
        }
        Context context = getContext();
        PackageManager manager = context.getPackageManager();
        // Erst den neuen Eintrag einschalten, dann die anderen aus: So ist nie keiner da
        manager.setComponentEnabledSetting(component(chosen), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (String[] icon : ICONS) {
            if (!icon[1].equals(chosen)) {
                manager.setComponentEnabledSetting(component(icon[1]), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            }
        }
        call.resolve();
    }
}
