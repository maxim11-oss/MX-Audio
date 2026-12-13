package local.musikapp;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.text.TextPaint;
import android.text.TextUtils;
import androidx.core.content.res.ResourcesCompat;
import java.text.NumberFormat;
import java.util.Locale;

/**
 * Zeichnet die beiden Widgets als Bild. Ein Widget darf nur wenige fertige Bausteine benutzen; als Bild sitzen
 * Schrift der App, beschnittenes Cover und Balken genau wie im Entwurf. Maße in dp, wie bei den anderen Widgets des
 * Geräts: Auf größeren Feldern bleiben Schrift und Ränder gleich groß, Cover und Balken bekommen den Platz.
 */
final class StatsWidgetPainter {

    /** Kleiner als das (dp) wird alles zusammen verkleinert */
    private static final float SMALLEST = 170f;
    private static final int PANEL = 0xFF121212;
    private static final int RAISED = 0xFF282828;
    private static final int BAR = 0xFF4A4A4A;
    private static final int INK = 0xFFFFFFFF;
    private static final int DIM = 0xFFB3B3B3;

    private final Context context;
    private final StatsWidgetData data;
    private final Bitmap cover;
    private final Bitmap bitmap;
    private final Canvas canvas;
    private final float scale;
    /** Größe der Fläche in den Punkten von oben */
    private final float width;
    private final float height;
    private final Typeface regular;
    private final Typeface semibold;
    private final Typeface bold;

    StatsWidgetPainter(Context context, StatsWidgetData data, int widthPx, int heightPx) {
        this.context = context;
        this.data = data;
        cover = StatsWidgetData.cover(context);
        bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888);
        canvas = new Canvas(bitmap);
        float density = Math.min(context.getResources().getDisplayMetrics().density, StatsWidget.MAX_DENSITY);
        scale = Math.min(density, Math.min(widthPx, heightPx) / SMALLEST);
        width = widthPx / scale;
        height = heightPx / scale;
        regular = font(R.font.instrument_sans_regular, Typeface.DEFAULT);
        semibold = font(R.font.instrument_sans_semibold, Typeface.DEFAULT_BOLD);
        bold = font(R.font.instrument_sans_bold, Typeface.DEFAULT_BOLD);
        canvas.scale(scale, scale);
        canvas.drawColor(PANEL);
    }

    private Typeface font(int id, Typeface fallback) {
        try {
            Typeface face = ResourcesCompat.getFont(context, id);
            return face != null ? face : fallback;
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    /** Ecken wie die anderen Widgets des Geräts (ab Android 12), in echten Pixeln */
    private float corner() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return context.getResources().getDimension(android.R.dimen.system_app_widget_background_radius);
        }
        return 22 * context.getResources().getDisplayMetrics().density;
    }

    /** Zum Schluss die Ecken durchsichtig machen (ausradieren statt beschneiden: Beschnittene Kanten sind gezackt) */
    private Bitmap finish() {
        float radius = corner() / scale;
        Path corners = new Path();
        corners.setFillType(Path.FillType.EVEN_ODD);
        corners.addRect(-1, -1, width + 1, height + 1, Path.Direction.CW);
        corners.addRoundRect(new RectF(0, 0, width, height), radius, radius, Path.Direction.CW);
        Paint eraser = new Paint(Paint.ANTI_ALIAS_FLAG);
        eraser.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
        canvas.drawPath(corners, eraser);
        return bitmap;
    }

    /** 5b: Cover über die ganze Breite, darunter Minuten und Song */
    Bitmap coverOnTop() {
        if (data.week == null) return hint();
        float split = height - 78;
        drawCover(0, 0, width, split, 0);
        TextPaint number = digits(32);
        TextPaint unit = text(semibold, 12, INK);
        String minutes = minutes();
        String unitText = data.weeksAgo() == 0 ? "Minuten" : age();
        float room = width - 28;
        // Fünfstellige Minuten (oder „letzte Woche“ daneben): Zahl kleiner statt abgeschnitten
        shrink(number, minutes, room - 5 - unit.measureText(unitText));
        float baseline = split + 35;
        canvas.drawText(minutes, 13, baseline, number);
        canvas.drawText(unitText, 13 + number.measureText(minutes) + 5, baseline, unit);
        songLine(14, split + 60, room);
        return finish();
    }

    /** 5d: Minuten, ein Balken je Tag, unten der Song mit kleinem Cover */
    Bitmap weekDays() {
        if (data.week == null) return hint();
        float room = width - 28;
        TextPaint number = digits(38);
        String minutes = minutes();
        shrink(number, minutes, room);
        canvas.drawText(minutes, 13, 43, number);
        canvas.drawText("Minuten " + (data.weeksAgo() == 0 ? "diese Woche" : age()), 14, 62, text(regular, 12, DIM));

        float songTop = height - 14 - 36;
        bars(14, 76, room, Math.max(16, songTop - 16 - 76));

        if (data.plays <= 0) {
            canvas.drawText("Noch nichts gehört", 14, songTop + 23, text(regular, 12, DIM));
            return finish();
        }
        drawCover(14, songTop, 14 + 36, songTop + 36, 4);
        TextPaint name = text(semibold, 14, INK);
        float left = 14 + 36 + 10;
        canvas.drawText(cut(data.song, name, width - 14 - left), left, songTop + 15, name);
        canvas.drawText(times(), left, songTop + 31, text(regular, 12, DIM));
        return finish();
    }

    /** Was das Widget zeigt, für die Sprachausgabe */
    String spoken() {
        if (data.week == null) return "MX Audio: noch keine Statistik";
        String spoken = minutes() + " Minuten " + (data.weeksAgo() == 0 ? "diese Woche" : age());
        return data.plays > 0 ? spoken + ", meistgehört: " + data.song + ", " + times() : spoken;
    }

    private void bars(float left, float top, float room, float tall) {
        long most = 1;
        for (long day : data.days) most = Math.max(most, day);
        // Der grüne Balken ist heute; stammen die Zahlen aus einer alten Woche, gibt es darin kein Heute
        int today = data.weeksAgo() == 0 ? StatsWidgetData.today() : -1;
        float gap = 5;
        float wide = (room - 6 * gap) / 7;
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        for (int i = 0; i < 7; i++) {
            float high = Math.max(3, tall * data.days[i] / most);
            float x = left + i * (wide + gap);
            paint.setColor(i == today ? data.accent : BAR);
            canvas.drawRoundRect(new RectF(x, top + tall - high, x + wide, top + tall), 2, 2, paint);
        }
    }

    private void songLine(float left, float baseline, float room) {
        TextPaint dim = text(regular, 13, DIM);
        if (data.plays <= 0) {
            canvas.drawText("Noch nichts gehört", left, baseline, dim);
            return;
        }
        TextPaint ink = text(regular, 13, INK);
        String times = " " + times();
        String name = cut(data.song, ink, room - dim.measureText(times));
        canvas.drawText(name, left, baseline, ink);
        canvas.drawText(times, left + ink.measureText(name), baseline, dim);
    }

    /** Vor der ersten Auswertung oder nach dem Abmelden */
    private Bitmap hint() {
        canvas.drawText("MX Audio", 14, height - 56, text(bold, 17, INK));
        TextPaint dim = text(regular, 12, DIM);
        canvas.drawText("Einmal öffnen, dann steht", 14, height - 35, dim);
        canvas.drawText("hier deine Woche.", 14, height - 19, dim);
        return finish();
    }

    /** Das Cover füllt die Fläche, was übersteht, fällt gleichmäßig weg (die Mitte bleibt) */
    private void drawCover(float left, float top, float right, float bottom, float radius) {
        RectF target = new RectF(left, top, right, bottom);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        if (cover == null || data.plays <= 0) {
            paint.setColor(RAISED);
        } else {
            float zoom = Math.max(target.width() / cover.getWidth(), target.height() / cover.getHeight());
            Matrix place = new Matrix();
            place.setScale(zoom, zoom);
            place.postTranslate(target.centerX() - cover.getWidth() * zoom / 2, target.centerY() - cover.getHeight() * zoom / 2);
            BitmapShader shader = new BitmapShader(cover, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            shader.setLocalMatrix(place);
            paint.setShader(shader);
        }
        canvas.drawRoundRect(target, radius, radius, paint);
    }

    private String minutes() {
        return NumberFormat.getIntegerInstance(Locale.GERMANY).format(Math.round(data.seconds / 60.0));
    }

    private String times() {
        return data.plays + "-mal";
    }

    private String age() {
        int weeks = data.weeksAgo();
        return weeks == 1 ? "letzte Woche" : "vor " + weeks + " Wochen";
    }

    private static TextPaint text(Typeface face, float size, int color) {
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
        paint.setTypeface(face);
        paint.setTextSize(size);
        paint.setColor(color);
        return paint;
    }

    /** Die große Zahl: gleich breite Ziffern, eng gesetzt */
    private TextPaint digits(float size) {
        TextPaint paint = text(bold, size, INK);
        paint.setLetterSpacing(-0.035f);
        paint.setFontFeatureSettings("tnum");
        return paint;
    }

    private static void shrink(TextPaint paint, String text, float room) {
        float wide = paint.measureText(text);
        if (wide > room) paint.setTextSize(paint.getTextSize() * room / wide);
    }

    private static String cut(String text, TextPaint paint, float room) {
        return TextUtils.ellipsize(text, paint, room, TextUtils.TruncateAt.END).toString();
    }
}
