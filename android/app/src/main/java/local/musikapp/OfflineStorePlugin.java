package local.musikapp;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;

/**
 * Der Ordner "MX Audio" im Speicher des Geräts: Kopien der heruntergeladenen Titel und die Liste dazu. Er liegt
 * außerhalb der App und überlebt deshalb das Löschen und Neuinstallieren. Dafür braucht die App einmal den
 * Zugriff auf alle Dateien (Android-Einstellung "Zugriff auf alle Dateien", ab Android 11).
 */
@CapacitorPlugin(name = "OfflineStore")
public class OfflineStorePlugin extends Plugin {

    private File root() {
        return new File(Environment.getExternalStorageDirectory(), "MX Audio");
    }

    private boolean granted() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager();
    }

    // Nur Pfade unterhalb des Ordners; ".." und fremde Ordner gibt es nicht
    private File resolve(String name) throws IOException {
        if (name == null || name.isEmpty()) throw new IOException("Kein Name");
        File file = new File(root(), name);
        String base = root().getCanonicalPath() + File.separator;
        if (!file.getCanonicalPath().startsWith(base)) throw new IOException("Ungültiger Pfad");
        return file;
    }

    private void ready(File parent) throws IOException {
        if (!parent.exists() && !parent.mkdirs()) throw new IOException("Ordner lässt sich nicht anlegen");
        // Keine Medienscanner: Die Dateien sollen nicht in der Galerie und in fremden Musik-Apps auftauchen
        File marker = new File(root(), ".nomedia");
        if (!marker.exists()) marker.createNewFile();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", granted());
        result.put("path", root().getAbsolutePath());
        call.resolve(result);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception first) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } catch (Exception second) {
                call.reject("Die Einstellung lässt sich nicht öffnen.");
                return;
            }
        }
        call.resolve();
    }

    // Hängt ein Stück (Base64) an die Datei an; truncate beginnt sie neu
    @PluginMethod
    public void append(PluginCall call) {
        if (!granted()) {
            call.reject("Kein Zugriff auf den Speicher");
            return;
        }
        try {
            File file = resolve(call.getString("name"));
            ready(file.getParentFile());
            byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            try (FileOutputStream out = new FileOutputStream(file, !Boolean.TRUE.equals(call.getBoolean("truncate", false)))) {
                out.write(bytes);
            }
            call.resolve();
        } catch (IOException | IllegalArgumentException ex) {
            call.reject(ex.getMessage() == null ? "Schreiben fehlgeschlagen" : ex.getMessage());
        }
    }

    // Liest length Bytes ab offset als Base64; size ist die ganze Dateigröße
    @PluginMethod
    public void read(PluginCall call) {
        if (!granted()) {
            call.reject("Kein Zugriff auf den Speicher");
            return;
        }
        try {
            File file = resolve(call.getString("name"));
            if (!file.isFile()) {
                call.reject("Nicht vorhanden");
                return;
            }
            long offset = Zahl.ganz(call, "offset", 0);
            int length = call.getInt("length", 1 << 20);
            byte[] buffer = new byte[(int) Math.max(0, Math.min(length, file.length() - offset))];
            try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
                in.seek(offset);
                in.readFully(buffer);
            }
            JSObject result = new JSObject();
            result.put("data", Base64.encodeToString(buffer, Base64.NO_WRAP));
            result.put("size", file.length());
            call.resolve(result);
        } catch (IOException ex) {
            call.reject(ex.getMessage() == null ? "Lesen fehlgeschlagen" : ex.getMessage());
        }
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        if (!granted()) {
            call.reject("Kein Zugriff auf den Speicher");
            return;
        }
        try {
            File file = resolve(call.getString("name"));
            ready(file.getParentFile());
            // Erst in eine Nebendatei, dann umbenennen: Ein Abbruch lässt die alte Liste ganz
            File temp = new File(file.getPath() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(temp, false)) {
                out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            }
            if (!temp.renameTo(file)) {
                file.delete();
                if (!temp.renameTo(file)) throw new IOException("Umbenennen fehlgeschlagen");
            }
            call.resolve();
        } catch (IOException ex) {
            call.reject(ex.getMessage() == null ? "Schreiben fehlgeschlagen" : ex.getMessage());
        }
    }

    @PluginMethod
    public void readText(PluginCall call) {
        JSObject result = new JSObject();
        if (!granted()) {
            call.resolve(result);
            return;
        }
        try {
            File file = resolve(call.getString("name"));
            if (file.isFile()) {
                ByteArrayOutputStream collected = new ByteArrayOutputStream();
                byte[] buffer = new byte[16384];
                try (FileInputStream in = new FileInputStream(file)) {
                    int n;
                    while ((n = in.read(buffer)) > 0) collected.write(buffer, 0, n);
                }
                result.put("text", collected.toString("UTF-8"));
            }
            call.resolve(result);
        } catch (IOException ex) {
            call.resolve(result);
        }
    }

    // Namen und Größen der Dateien in einem Unterordner
    @PluginMethod
    public void list(PluginCall call) {
        JSObject result = new JSObject();
        JSArray files = new JSArray();
        if (granted()) {
            try {
                File dir = resolve(call.getString("dir", "Audio"));
                File[] entries = dir.listFiles();
                if (entries != null) {
                    for (File entry : entries) {
                        if (!entry.isFile()) continue;
                        JSObject item = new JSObject();
                        item.put("name", entry.getName());
                        item.put("size", entry.length());
                        files.put(item);
                    }
                }
            } catch (IOException ex) {
                // Ohne Ordner ist die Liste leer
            }
        }
        result.put("files", files);
        call.resolve(result);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        if (granted()) {
            try {
                File file = resolve(call.getString("name"));
                if (file.isFile()) file.delete();
            } catch (IOException ex) {
                // Was nicht da ist, muss nicht gelöscht werden
            }
        }
        call.resolve();
    }

    // Ordner leeren (Alle löschen)
    @PluginMethod
    public void wipe(PluginCall call) {
        if (granted()) {
            File[] entries = root().listFiles();
            if (entries != null) {
                for (File entry : entries) {
                    if (entry.isDirectory()) {
                        File[] inner = entry.listFiles();
                        if (inner != null) for (File file : inner) file.delete();
                    }
                    if (!entry.getName().equals(".nomedia")) entry.delete();
                }
            }
        }
        call.resolve();
    }
}
