package local.musikapp;

import android.graphics.Bitmap;

/** Minuten der Woche, darüber das Cover des meistgehörten Songs */
public class StatsWidgetCover extends StatsWidget {

    @Override
    Bitmap paint(StatsWidgetPainter painter) {
        return painter.coverOnTop();
    }
}
