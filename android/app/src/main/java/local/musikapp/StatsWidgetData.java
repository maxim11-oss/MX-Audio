package local.musikapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Calendar;

/**
 * Der letzte Stand der Wochenstatistik für die Widgets auf dem Startbildschirm. Die App schreibt ihn
 * (StatsWidgetPlugin, web/src/native/statsWidget.js), die Widgets lesen ihn: Sie laufen auch, wenn die App zu ist, und
 * fragen selbst nie bei Jellyfin nach.
 */
final class StatsWidgetData {

    private static final String PREFS = "stats-widget";
    private static final String COVER = "stats-widget-cover";

    /** Montag der Woche, zu der die Zahlen gehören (JJJJ-MM-TT); null: noch keine Zahlen */
    final String week;
    final long seconds;
    /** Sekunden je Tag, Montag zuerst */
    final long[] days = new long[7];
    /** Meistgehörter Song der Woche, leer ohne Wiedergaben */
    final String song;
    final int plays;
    final int accent;

    private StatsWidgetData(SharedPreferences prefs) {
        week = prefs.getString("week", null);
        seconds = prefs.getLong("seconds", 0);
        String[] parts = prefs.getString("days", "").split(",");
        for (int i = 0; i < days.length && i < parts.length; i++) {
            try {
                days[i] = Long.parseLong(parts[i]);
            } catch (NumberFormatException e) {
                days[i] = 0;
            }
        }
        song = prefs.getString("song", "");
        plays = prefs.getInt("plays", 0);
        accent = prefs.getInt("accent", 0xFF1ED760);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static StatsWidgetData load(Context context) {
        return new StatsWidgetData(prefs(context));
    }

    static void save(Context context, String week, long seconds, String days, String song, int plays, int accent) {
        prefs(context)
            .edit()
            .putString("week", week)
            .putLong("seconds", seconds)
            .putString("days", days)
            .putString("song", song)
            .putInt("plays", plays)
            .putInt("accent", accent)
            .apply();
    }

    /** Kennung des gespeicherten Covers: Die App schickt das Bild nur, wenn es ein anderes ist */
    static String coverId(Context context) {
        return new File(context.getFilesDir(), COVER).exists() ? prefs(context).getString("coverId", "") : "";
    }

    /** base64: das Bild oder null, dann verschwindet das Cover */
    static void saveCover(Context context, String id, String base64) throws IOException {
        File file = new File(context.getFilesDir(), COVER);
        if (base64 == null || base64.isEmpty()) {
            file.delete();
            prefs(context).edit().remove("coverId").apply();
            return;
        }
        // Erst daneben schreiben, dann umbenennen: Ein Widget, das gerade zeichnet, sieht nie ein halbes Bild
        File fresh = new File(context.getFilesDir(), COVER + ".neu");
        try (FileOutputStream out = new FileOutputStream(fresh)) {
            out.write(Base64.decode(base64, Base64.DEFAULT));
        }
        if (!fresh.renameTo(file)) throw new IOException("Cover nicht gespeichert");
        prefs(context).edit().putString("coverId", id).apply();
    }

    /** Das Cover oder null */
    static Bitmap cover(Context context) {
        File file = new File(context.getFilesDir(), COVER);
        return file.exists() ? BitmapFactory.decodeFile(file.getPath()) : null;
    }

    /** Nach dem Abmelden: nichts vom alten Konto stehen lassen */
    static void clear(Context context) {
        new File(context.getFilesDir(), COVER).delete();
        prefs(context).edit().clear().apply();
    }

    /** Wie viele Wochen die Zahlen alt sind: 0 ist diese Woche, 1 die letzte */
    int weeksAgo() {
        if (week == null) return 0;
        Calendar then = Calendar.getInstance();
        try {
            then.clear();
            then.set(Integer.parseInt(week.substring(0, 4)), Integer.parseInt(week.substring(5, 7)) - 1, Integer.parseInt(week.substring(8, 10)), 12, 0);
        } catch (RuntimeException e) {
            return 0;
        }
        Calendar monday = Calendar.getInstance();
        monday.add(Calendar.DAY_OF_MONTH, -today());
        monday.set(Calendar.HOUR_OF_DAY, 12);
        // Gerundet, damit die Zeitumstellung keine Woche verschluckt
        double weeks = (monday.getTimeInMillis() - then.getTimeInMillis()) / (7.0 * 24 * 60 * 60 * 1000);
        return (int) Math.max(0, Math.round(weeks));
    }

    /** Wochentag heute, Montag ist 0 */
    static int today() {
        return (Calendar.getInstance().get(Calendar.DAY_OF_WEEK) + 5) % 7;
    }
}
