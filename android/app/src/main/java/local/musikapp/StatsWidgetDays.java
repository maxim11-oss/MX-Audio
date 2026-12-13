package local.musikapp;

import android.graphics.Bitmap;

/** Minuten der Woche mit einem Balken je Tag, darunter der meistgehörte Song */
public class StatsWidgetDays extends StatsWidget {

    @Override
    Bitmap paint(StatsWidgetPainter painter) {
        return painter.weekDays();
    }
}
