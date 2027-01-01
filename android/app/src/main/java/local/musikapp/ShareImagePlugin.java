package local.musikapp;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Bilder aus der App teilen oder in der Galerie speichern (Statistik als Bilder, web/src/StatStory.jsx). Die WebView kann
 * weder Links herunterladen noch navigator.share mit Dateien, darum hier nativ. Das Bild kommt als Base64-PNG.
 */
@CapacitorPlugin(name = "ShareImage")
public class ShareImagePlugin extends Plugin {

    private static byte[] bytes(PluginCall call) {
        String data = call.getString("data", "");
        int comma = data.indexOf(',');
        return Base64.decode(comma >= 0 ? data.substring(comma + 1) : data, Base64.DEFAULT);
    }

    private static String name(PluginCall call) {
        String name = call.getString("name", "MX Audio.png").replaceAll("[\\\\/:*?\"<>|]", "_");
        return name.endsWith(".png") ? name : name + ".png";
    }

    /** Öffnet das Teilen-Menü von Android (Instagram-Story, WhatsApp, …) mit dem Bild aus dem Cache-Ordner */
    @PluginMethod
    public void share(PluginCall call) {
        try {
            Context context = getContext();
            File folder = new File(context.getCacheDir(), "share");
            folder.mkdirs();
            File file = new File(folder, name(call));
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes(call));
            }
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType("image/png")
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, call.getString("title", "Teilen"));
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Teilen ging nicht: " + e.getMessage());
        }
    }

    /** Öffnet das Teilen-Menü von Android mit einem Link (web/src/ShareLink.jsx) */
    @PluginMethod
    public void shareUrl(PluginCall call) {
        try {
            String title = call.getString("title", "MX Audio");
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, call.getString("url", ""))
                .putExtra(Intent.EXTRA_SUBJECT, title)
                .putExtra(Intent.EXTRA_TITLE, title);
            Intent chooser = Intent.createChooser(send, "Link teilen");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Teilen ging nicht: " + e.getMessage());
        }
    }

    /** Legt das Bild in der Galerie unter Bilder/MX Audio ab (ab Android 10 ohne Berechtigung) */
    @PluginMethod
    public void save(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Speichern geht erst ab Android 10. Teilen klappt trotzdem.");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, name(call));
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/MX Audio");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) {
            call.reject("Die Galerie hat das Bild nicht angenommen.");
            return;
        }
        try (OutputStream out = resolver.openOutputStream(uri)) {
            out.write(bytes(call));
        } catch (Exception e) {
            resolver.delete(uri, null, null);
            call.reject("Speichern ging nicht: " + e.getMessage());
            return;
        }
        values.clear();
        values.put(MediaStore.Images.Media.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        call.resolve();
    }
}
