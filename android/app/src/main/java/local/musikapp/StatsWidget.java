package local.musikapp;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.util.Calendar;

/**
 * Widgets mit der Hörstatistik der Woche, 2 mal 2 Felder. Zwei Ausführungen, jede ein eigener Eintrag in der
 * Widget-Auswahl: StatsWidgetCover (Cover oben) und StatsWidgetDays (Wochentage). Antippen öffnet die Statistik.
 */
public abstract class StatsWidget extends AppWidgetProvider {

    /** Adresse, mit der die App die Statistik öffnet (web/src/native/statsWidget.js) */
    static final Uri STATS = Uri.parse("mxaudio://statistik");

    // Erst bei Bedarf anlegen: Als festes Feld würde die Oberklasse beim Laden auf ihre eigenen Unterklassen warten
    private static StatsWidget[] kinds() {
        return new StatsWidget[] { new StatsWidgetCover(), new StatsWidgetDays() };
    }

    /** Schärfer lohnt nicht und kostet nur Speicher */
    static final float MAX_DENSITY = 3;

    abstract Bitmap paint(StatsWidgetPainter painter);

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) show(context, manager, id);
        if (ids.length > 0) wakeAtMidnight(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        show(context, manager, id);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(midnight(context, new int[0]));
    }

    private void show(Context context, AppWidgetManager manager, int id) {
        // Die App zeichnet im Thread der Plugins, Wecker und Startbildschirm im Haupt-Thread: nacheinander, damit nie ein
        // alter Stand zuletzt ankommt
        synchronized (StatsWidget.class) {
            draw(context, manager, id);
        }
    }

    private void draw(Context context, AppWidgetManager manager, int id) {
        Bundle options = manager.getAppWidgetOptions(id);
        StatsWidgetData data = StatsWidgetData.load(context);
        Bitmap cover = StatsWidgetData.cover(context);
        // Für beide Ausrichtungen ein passendes Bild; der Startbildschirm wechselt beim Drehen selbst. Quer gelten die
        // größte Breite und die kleinste Höhe, hochkant umgekehrt
        RemoteViews wide = views(context, data, cover, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH), options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT));
        RemoteViews tall = views(context, data, cover, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT));
        manager.updateAppWidget(id, new RemoteViews(wide, tall));
    }

    private RemoteViews views(Context context, StatsWidgetData data, Bitmap cover, int widthDp, int heightDp) {
        float density = context.getResources().getDisplayMetrics().density;
        StatsWidgetPainter painter = new StatsWidgetPainter(context, data, cover, pixels(widthDp, density), pixels(heightDp, density));
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.stats_widget);
        views.setImageViewBitmap(R.id.stats_widget_image, paint(painter));
        views.setContentDescription(R.id.stats_widget_image, painter.spoken());
        Intent open = new Intent(Intent.ACTION_VIEW, STATS, context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        views.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return views;
    }

    /** Manche Startbildschirme nennen keine Größe (0). Nach oben begrenzt, weil ein Widget nur wenige MB Bild haben darf */
    private static int pixels(int dp, float density) {
        return Math.round(Math.min(dp > 0 ? Math.max(dp, 80) : 170, 420) * Math.min(density, MAX_DENSITY));
    }

    /** Um Mitternacht neu zeichnen (neuer Tag, montags neue Woche). Weckt das Gerät nicht, es reicht beim nächsten Aufwachen */
    private void wakeAtMidnight(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Calendar next = Calendar.getInstance();
        next.add(Calendar.DAY_OF_MONTH, 1);
        next.set(Calendar.HOUR_OF_DAY, 0);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 5);
        alarms.set(AlarmManager.RTC, next.getTimeInMillis(), midnight(context, ids(context, getClass())));
    }

    private PendingIntent midnight(Context context, int[] ids) {
        Intent update = new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE, null, context, getClass()).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        return PendingIntent.getBroadcast(context, 0, update, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int[] ids(Context context, Class<?> kind) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, kind));
    }

    /** Liegt mindestens ein Widget auf dem Startbildschirm? */
    static boolean placed(Context context) {
        for (StatsWidget kind : kinds()) if (ids(context, kind.getClass()).length > 0) return true;
        return false;
    }

    /** Alle Widgets mit dem neuen Stand zeichnen, gleich hier und nicht im Haupt-Thread */
    static void refreshAll(Context context) {
        for (StatsWidget kind : kinds()) kind.onUpdate(context, AppWidgetManager.getInstance(context), ids(context, kind.getClass()));
    }
}
