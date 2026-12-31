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

    /** Was die Widgets zuletzt gezeichnet haben, mit dem Wochentag: Heute ist hervorgehoben */
    private String drawn;

    /** placed: liegt ein Widget auf dem Startbildschirm; coverId: welches Cover schon gespeichert ist */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("placed", StatsWidget.placed(getContext()));
        result.put("coverId", StatsWidgetData.coverId(getContext()));
        call.resolve(result);
    }

    /** cover fehlt: das gespeicherte Cover gilt weiter. coverId leer: kein Cover. Gezeichnet wird nur, was sich geändert hat */
    @PluginMethod
    public void set(PluginCall call) {
        Context context = getContext().getApplicationContext();
        String week = call.getString("week");
        if (week == null) {
            call.reject("Woche fehlt");
            return;
        }
        String cover = call.getString("cover");
        call.getData().remove("cover");
        String next = StatsWidgetData.today() + call.getData().toString();
        if (cover == null && next.equals(drawn)) {
            call.resolve();
            return;
        }
        int accent;
        try {
            accent = Color.parseColor(call.getString("accent", "#1ed760"));
        } catch (IllegalArgumentException e) {
            accent = 0xFF1ED760;
        }
        drawn = null;
        try {
            String coverId = call.getString("coverId", "");
            if (coverId.isEmpty() || cover != null) StatsWidgetData.saveCover(context, coverId, cover);
            StatsWidgetData.save(context, week, call.getInt("seconds", 0), call.getString("days", ""), call.getString("song", ""), call.getInt("plays", 0), accent);
            StatsWidget.refreshAll(context);
            drawn = next;
        } catch (Exception e) {
            call.reject("Widget nicht aktualisiert: " + e.getMessage());
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        Context context = getContext().getApplicationContext();
        drawn = null;
        StatsWidgetData.clear(context);
        StatsWidget.refreshAll(context);
        call.resolve();
    }
}
