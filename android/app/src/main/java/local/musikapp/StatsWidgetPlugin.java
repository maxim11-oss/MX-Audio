package local.musikapp;

import android.content.Context;
import android.graphics.Color;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Reicht die Wochenstatistik aus der Oberfläche an die Widgets weiter (web/src/native/statsWidget.js) */
@CapacitorPlugin(name = "StatsWidget")
public class StatsWidgetPlugin extends Plugin {

    /** placed: liegt ein Widget auf dem Startbildschirm; coverId: welches Cover schon gespeichert ist */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("placed", StatsWidget.placed(getContext()));
        result.put("coverId", StatsWidgetData.coverId(getContext()));
        call.resolve(result);
    }

    /** cover fehlt: das gespeicherte Cover gilt weiter. coverId leer: kein Cover */
    @PluginMethod
    public void set(PluginCall call) {
        Context context = getContext();
        String week = call.getString("week");
        if (week == null) {
            call.reject("Woche fehlt");
            return;
        }
        int accent;
        try {
            accent = Color.parseColor(call.getString("accent", "#1ed760"));
        } catch (IllegalArgumentException e) {
            accent = 0xFF1ED760;
        }
        try {
            String coverId = call.getString("coverId", "");
            String cover = call.getString("cover");
            if (coverId.isEmpty() || cover != null) StatsWidgetData.saveCover(context, coverId, cover);
            StatsWidgetData.save(context, week, call.getInt("seconds", 0), call.getString("days", ""), call.getString("song", ""), call.getInt("plays", 0), accent);
        } catch (Exception e) {
            call.reject("Widget nicht aktualisiert: " + e.getMessage());
            return;
        }
        StatsWidget.refreshAll(context);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        StatsWidgetData.clear(getContext());
        StatsWidget.refreshAll(getContext());
        call.resolve();
    }
}
