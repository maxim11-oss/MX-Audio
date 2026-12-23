package local.musikapp;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.HandlerThread;
import android.provider.MediaStore;
import android.util.Log;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bildschirmfotos, die in der App entstehen, wandern in den Ordner Bilder/MX Audio und heißen vorne „MX Audio“. So
 * findet sie eine Fotosicherung (etwa Immich) am Ordner oder am Namen. Aus, bis man es in den Einstellungen anschaltet.
 *
 * Android speichert das Foto selbst, immer in seinen eigenen Ordner; die App verschiebt es danach. Verschoben wird der
 * Eintrag der Galerie, das Foto behält also seine Adresse, und „Bearbeiten“ und „Teilen“ aus der Vorschau gehen weiter.
 * Dafür braucht es den Zugriff auf alle Dateien (wie OfflineStorePlugin).
 */
@CapacitorPlugin(name = "Screenshots")
public class ScreenshotPlugin extends Plugin {

    static final String FOLDER = Environment.DIRECTORY_PICTURES + "/MX Audio/";
    static final String PREFIX = "MX Audio ";
    // So weit dürfen Aufnahme und Eintrag in der Galerie auseinanderliegen
    private static final long NEAR_MS = 15_000;
    // Erst nach der kleinen Vorschau von Android verschieben
    private static final long WAIT_MS = 5_000;

    private HandlerThread thread;
    private Handler worker;
    private ContentObserver observer;
    private Object captureCallback;
    // Wann zuletzt in der App fotografiert wurde (ab Android 14 von Android gemeldet, davor: solange die App vorn ist)
    private volatile long captured;
    private volatile boolean visible;

    private final Runnable sweep = this::sweep;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("screenshots", Context.MODE_PRIVATE);
    }

    private boolean on() {
        return prefs().getBoolean("on", false);
    }

    private static boolean granted() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager();
    }

    private JSObject state() {
        JSObject result = new JSObject();
        result.put("on", on());
        result.put("granted", granted());
        return result;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void set(PluginCall call) {
        prefs().edit().putBoolean("on", Boolean.TRUE.equals(call.getBoolean("on", false))).apply();
        call.resolve(state());
    }

    @Override
    public void load() {
        thread = new HandlerThread("screenshots");
        thread.start();
        worker = new Handler(thread.getLooper());
        observer = new ContentObserver(worker) {
            @Override
            public void onChange(boolean selfChange) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE && visible) captured = System.currentTimeMillis();
                later();
            }
        };
        getContext().getContentResolver().registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, observer);
    }

    @Override
    protected void handleOnStart() {
        visible = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) Capture.register(this);
    }

    @Override
    protected void handleOnStop() {
        visible = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) Capture.unregister(this);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().getContentResolver().unregisterContentObserver(observer);
        thread.quitSafely();
    }

    private void later() {
        if (!on() || captured == 0) return;
        worker.removeCallbacks(sweep);
        worker.postDelayed(sweep, WAIT_MS);
    }

    // Neue Einträge aus dem Bildschirmfoto-Ordner, die zur gemeldeten Aufnahme passen
    private void sweep() {
        long at = captured;
        if (at == 0 || !on() || !granted()) return;
        ContentResolver resolver = getContext().getContentResolver();
        Uri images = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        String[] columns = { MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.DATE_ADDED };
        String where = MediaStore.Images.Media.RELATIVE_PATH + " LIKE '%creenshot%' AND "
            + MediaStore.Images.Media.IS_PENDING + " = 0 AND "
            + MediaStore.Images.Media.DATE_ADDED + " BETWEEN ? AND ?";
        String[] range = { String.valueOf((at - NEAR_MS) / 1000), String.valueOf((at + NEAR_MS) / 1000) };
        try (Cursor found = resolver.query(images, columns, where, range, null)) {
            while (found != null && found.moveToNext()) {
                move(resolver, ContentUris.withAppendedId(images, found.getLong(0)), found.getString(1));
            }
        } catch (RuntimeException e) {
            Log.w("Screenshots", "Galerie nicht lesbar", e);
        }
    }

    private static void move(ContentResolver resolver, Uri image, String name) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.RELATIVE_PATH, FOLDER);
        values.put(MediaStore.Images.Media.DISPLAY_NAME, name.startsWith(PREFIX) ? name : PREFIX + name);
        try {
            resolver.update(image, values, null, null);
        } catch (RuntimeException e) {
            // Bleibt dann, wo Android es abgelegt hat
            Log.w("Screenshots", "Nicht verschoben", e);
        }
    }

    // Eigene Klasse: Ältere Android-Versionen kennen den Rückruf nicht und dürfen ihn gar nicht erst laden
    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private static final class Capture {

        static void register(ScreenshotPlugin plugin) {
            if (plugin.captureCallback != null) return;
            Activity activity = plugin.getActivity();
            Activity.ScreenCaptureCallback callback = () -> {
                plugin.captured = System.currentTimeMillis();
                plugin.later();
            };
            try {
                activity.registerScreenCaptureCallback(activity.getMainExecutor(), callback);
                plugin.captureCallback = callback;
            } catch (RuntimeException e) {
                Log.w("Screenshots", "Android meldet keine Aufnahmen", e);
            }
        }

        static void unregister(ScreenshotPlugin plugin) {
            if (plugin.captureCallback == null) return;
            plugin.getActivity().unregisterScreenCaptureCallback((Activity.ScreenCaptureCallback) plugin.captureCallback);
            plugin.captureCallback = null;
        }
    }
}
