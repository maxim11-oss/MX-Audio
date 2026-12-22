package local.musikapp;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.util.Log;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Lädt eine neue Version der App herunter und öffnet danach die Installation. Android fragt dabei selbst
 * nach, ob die App installiert werden darf; ganz ohne Antippen geht es außerhalb des Play Store nicht.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final String FILE_NAME = "Musikapp-Update.apk";

    private volatile long downloadId = -1;
    private BroadcastReceiver receiver;
    // Nur im UI-Thread: Ist die App zu sehen, und wartet eine geladene Version auf ihre Rückkehr?
    private boolean visible = true;
    private boolean waiting = false;

    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Ungültige Adresse für das Update.");
            return;
        }
        Context context = getContext();
        File file = updateFile();
        if (file.exists()) file.delete();

        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url))
            .setTitle("MX-Audio-Update")
            .setDescription(call.getString("version", ""))
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, FILE_NAME);
        DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) {
            call.reject("Das Handy kann gerade nichts herunterladen.");
            return;
        }
        listen(manager);
        // Ein zweiter Anlauf ersetzt den ersten: Sonst landet er unter anderem Namen, und die alte Datei wird installiert
        long earlier = downloadId;
        downloadId = -1;
        if (earlier != -1) manager.remove(earlier);
        downloadId = manager.enqueue(request);
        call.resolve();
    }

    private File updateFile() {
        return new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), FILE_NAME);
    }

    // Wenn der Download fertig ist: Installation öffnen, sonst der Oberfläche den Fehler melden
    private void listen(DownloadManager manager) {
        if (receiver != null) return;
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (id != downloadId) return;
                boolean ok = false;
                try (Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(id))) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        ok = status == DownloadManager.STATUS_SUCCESSFUL;
                    }
                }
                JSObject result = new JSObject();
                result.put("ok", ok);
                if (ok) {
                    try {
                        // Aus dem Hintergrund lässt Android keine Fenster öffnen, die Installation käme nie
                        if (visible) openInstaller();
                        else waiting = true;
                    } catch (Exception e) {
                        result.put("ok", false);
                    }
                }
                notifyListeners("finished", result);
            }
        };
        ContextCompat.registerReceiver(
            getContext(),
            receiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED
        );
    }

    @Override
    protected void handleOnPause() {
        visible = false;
    }

    @Override
    protected void handleOnResume() {
        visible = true;
        if (!waiting) return;
        waiting = false;
        try {
            openInstaller();
        } catch (Exception e) {
            Log.w("AppUpdate", "Installation lässt sich nicht öffnen", e);
        }
    }

    private void openInstaller() {
        Context context = getContext();
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", updateFile());
        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }

    @Override
    protected void handleOnDestroy() {
        if (receiver != null) {
            try {
                getContext().unregisterReceiver(receiver);
            } catch (IllegalArgumentException e) {
                // schon abgemeldet
            }
            receiver = null;
        }
    }
}
