package local.musikapp;

import android.Manifest;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.os.Process;
import android.util.Log;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

/**
 * Wer die Bibliothek über AutoBrowserService sehen und steuern darf. Der Dienst muss für das Auto offen stehen, damit
 * könnte ihn aber jede App auf dem Handy benutzen. Erlaubt sind die eigene App, das System und mitgelieferte Apps
 * (Android Auto, Google, Bluetooth), nachinstallierte Google-Apps mit Googles Unterschrift und Apps mit dem Recht zur
 * Mediensteuerung.
 */
final class AutoClients {

    // Android Auto ist erst ab Android 10 Teil des Systems, davor (und im Emulator) wird es nachinstalliert.
    // Paket und SHA-256 des Zertifikats aus Googles Beispiel UAMP (allowed_media_browser_callers.xml), bei
    // Android Auto auch die Testschlüssel von Google
    static final String[][] KNOWN = {
        { "com.google.android.projection.gearhead", "1975b2f17177bc89a5dff31f9e64a6cae281a53dc1d1d59b1d147fe1c82afa00" },
        { "com.google.android.projection.gearhead", "70811a3eacfd2e83e18da9bfede52df16ce91f2e69a44d21f18ab66991130771" },
        { "com.google.android.projection.gearhead", "fdb00c43dbde8b51cb312aa81d3b5fa17713adb94b28f598d77f8eb89daceedf" },
        { "com.google.android.projection.gearhead", "1ca8dcc0bed3cbd872d2cb791200c0292ca9975768a82d676b8b424fb65b5295" },
        { "com.google.android.wearable.app", "85cd5973541be6f477d847a0bcc6aa2527684b819cd5968529664cb07157b6fe" },
        { "com.google.android.googlequicksearchbox", "f0fd6c5b410f25cb25c3b53346c8972fae30f8ee7411df910480ad6b2d60db83" },
        { "com.google.android.carassistant", "74b6fbf710e8d90d44d340125889b42306a62c4379d0e5a66220e3a68abf90e2" },
    };

    private AutoClients() {}

    static boolean allowed(Context context, String name, int uid) {
        PackageManager manager = context.getPackageManager();
        String[] owned = manager.getPackagesForUid(uid);
        // Der Name kommt vom Anrufer: Er muss wirklich zu dessen Kennung gehören
        boolean genuine = owned != null && Arrays.asList(owned).contains(name);
        boolean ok = decide(uid, Process.myUid(), genuine && (isSystem(manager, name) || isSigned(manager, name)),
            context.checkPermission(Manifest.permission.MEDIA_CONTENT_CONTROL, -1, uid) == PackageManager.PERMISSION_GRANTED);
        if (!ok) Log.w("MXAuto", "Verbindung abgelehnt: " + name);
        return ok;
    }

    /** trusted: mitgeliefert oder von Google unterschrieben, und der Name stimmt */
    static boolean decide(int uid, int ownUid, boolean trusted, boolean mayControl) {
        return uid == ownUid || uid % 100_000 < Process.FIRST_APPLICATION_UID || trusted || mayControl;
    }

    private static boolean isSystem(PackageManager manager, String name) {
        try {
            return (manager.getApplicationInfo(name, 0).flags & ApplicationInfo.FLAG_SYSTEM) != 0;
        } catch (PackageManager.NameNotFoundException err) {
            return false;
        }
    }

    private static boolean isSigned(PackageManager manager, String name) {
        for (String[] known : KNOWN) {
            if (known[0].equals(name) && hasCertificate(manager, name, bytes(known[1]))) return true;
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    static boolean hasCertificate(PackageManager manager, String name, byte[] sha256) {
        // Kennt auch gewechselte Schlüssel
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return manager.hasSigningCertificate(name, sha256, PackageManager.CERT_INPUT_SHA256);
        }
        try {
            PackageInfo info = manager.getPackageInfo(name, PackageManager.GET_SIGNATURES);
            // Mehrere Unterschriften: nicht eindeutig, also nicht vertrauen
            Signature[] signatures = info.signatures;
            return signatures != null && signatures.length == 1
                && Arrays.equals(sha256, MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray()));
        } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException err) {
            return false;
        }
    }

    static byte[] bytes(String hex) {
        byte[] out = new byte[hex.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        return out;
    }
}
