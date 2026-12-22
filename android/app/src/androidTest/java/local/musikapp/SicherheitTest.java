package local.musikapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Environment;
import android.os.Process;
import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.security.MessageDigest;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Wer den Auto-Dienst nutzen darf (AutoClients), welche Dateien der FileProvider hergibt und dass nichts gesichert wird. */
@RunWith(AndroidJUnit4.class)
public class SicherheitTest {

    private static final String AUTO = "com.google.android.projection.gearhead";
    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Test
    public void fremdeKennungUndGeborgterNameNicht() {
        assertFalse(AutoClients.allowed(context, "com.fremd", 19_998));
        assertFalse(AutoClients.allowed(context, AUTO, 19_998));
        assertTrue(AutoClients.allowed(context, context.getPackageName(), Process.myUid()));
    }

    @Test
    public void zertifikatWirdErkannt() throws Exception {
        PackageManager manager = context.getPackageManager();
        byte[] own = MessageDigest.getInstance("SHA-256").digest(
            manager.getPackageInfo(context.getPackageName(), PackageManager.GET_SIGNATURES).signatures[0].toByteArray());
        assertTrue(AutoClients.hasCertificate(manager, context.getPackageName(), own));
        assertFalse(AutoClients.hasCertificate(manager, context.getPackageName(), AutoClients.bytes(AutoClients.KNOWN[0][1])));
    }

    // Nur wo Android Auto installiert ist
    @Test
    public void echtesAndroidAutoDarf() {
        PackageManager manager = context.getPackageManager();
        int uid = -1;
        try {
            uid = manager.getApplicationInfo(AUTO, 0).uid;
        } catch (PackageManager.NameNotFoundException err) {
            // nicht installiert
        }
        assumeTrue("Android Auto ist installiert", uid != -1);
        assertTrue(AutoClients.allowed(context, AUTO, uid));
        boolean signed = false;
        for (String[] known : AutoClients.KNOWN) {
            if (known[0].equals(AUTO)) signed |= AutoClients.hasCertificate(manager, AUTO, AutoClients.bytes(known[1]));
        }
        assertTrue("auch nachinstalliert, allein an der Unterschrift erkannt", signed);
    }

    @Test
    public void nurUpdatesUndGeteilteBilderSindFreigegeben() {
        String authority = context.getPackageName() + ".fileprovider";
        assertNotNull(FileProvider.getUriForFile(context, authority, new File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Musikapp-Update.apk")));
        assertNotNull(FileProvider.getUriForFile(context, authority, new File(context.getCacheDir(), "share/Bild.png")));
        assertThrows(IllegalArgumentException.class, () -> FileProvider.getUriForFile(context, authority, new File(Environment.getExternalStorageDirectory(), "DCIM/a.jpg")));
        assertThrows(IllegalArgumentException.class, () -> FileProvider.getUriForFile(context, authority, new File(context.getCacheDir(), "a")));
    }

    @Test
    public void keineSicherung() {
        assertEquals(0, context.getApplicationInfo().flags & ApplicationInfo.FLAG_ALLOW_BACKUP);
    }
}
