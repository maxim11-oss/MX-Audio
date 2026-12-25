package local.musikapp;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.OnBackPressedDispatcher;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Meldet dem Web den Weg des Fingers beim Zurückwischen (ab Android 14), damit die Seite ihm folgt (backMotion.js).
 *
 * Das Zurück selbst bleibt beim App-Plugin von Capacitor (Ereignis backButton): Dieser Empfänger liegt darüber und reicht
 * es weiter. Vor Android 14 und mit Zurück-Taste kommt nur das Zurück, ohne Weg.
 */
@CapacitorPlugin(name = "BackGesture")
public class BackGesturePlugin extends Plugin {

    /** Erst nach dem Laden aller Plugins aufrufen: Der zuletzt angemeldete Empfänger bekommt die Geste. */
    void listen() {
        OnBackPressedDispatcher dispatcher = getActivity().getOnBackPressedDispatcher();
        dispatcher.addCallback(getActivity(), new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackProgressed(BackEventCompat event) {
                JSObject data = new JSObject();
                data.put("progress", event.getProgress());
                data.put("edge", event.getSwipeEdge() == BackEventCompat.EDGE_RIGHT ? "right" : "left");
                notifyListeners("progress", data);
            }

            @Override
            public void handleOnBackCancelled() {
                notifyListeners("cancel", new JSObject());
            }

            @Override
            public void handleOnBackPressed() {
                setEnabled(false);
                dispatcher.onBackPressed();
                setEnabled(true);
            }
        });
    }
}
