package local.musikapp;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlaybackLockPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(OfflineStorePlugin.class);
        registerPlugin(AppIconPlugin.class);
        super.onCreate(savedInstanceState);
        // Der nächste Titel startet von selbst, auch wenn die App gerade im Hintergrund läuft
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
    }
}
