package local.musikapp;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Sagt dem Web, welches Netz gerade läuft (web/src/unterwegs/network.js): „wifi“ heißt WLAN oder Kabel ohne Datengrenze,
 * „mobile“ Mobilfunk oder ein getaktetes WLAN (Hotspot eines anderen Handys), „none“ kein Netz. Was sich nicht sicher
 * einordnen lässt, heißt „unknown“ und gilt dort als Mobilfunk.
 *
 * „change“ kommt bei jeder neuen Art und bei jedem Wechsel auf ein anderes Netz (switched), auch im Hintergrund: Nach
 * einem Funkloch spielt die Musik damit bei gesperrtem Bildschirm gleich weiter.
 */
@CapacitorPlugin(name = "NetworkKind")
public class NetworkKindPlugin extends Plugin {

    private ConnectivityManager manager;
    private ConnectivityManager.NetworkCallback callback;
    private String kind = null;
    private Network current = null;

    @Override
    public void load() {
        manager = (ConnectivityManager) getContext().getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (manager == null) return;
        callback = new ConnectivityManager.NetworkCallback() {
            // Folgt auf jedes neue Netz und auf jede Änderung daran (Datengrenze, VPN)
            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
                changed(network, kindOf(capabilities));
            }

            @Override
            public void onLost(Network network) {
                changed(null, "none");
            }
        };
        try {
            manager.registerDefaultNetworkCallback(callback);
        } catch (RuntimeException error) {
            // Zu viele Anmeldungen im System: Dann antwortet nur get()
            callback = null;
        }
    }

    private void changed(Network network, String next) {
        boolean switched;
        synchronized (this) {
            switched = network != null && !network.equals(current);
            if (!switched && next.equals(kind)) return;
            current = network;
            kind = next;
        }
        notifyListeners("change", answer(next).put("switched", switched));
    }

    private static JSObject answer(String kind) {
        return new JSObject().put("kind", kind);
    }

    private static String kindOf(NetworkCapabilities found) {
        if (found == null) return "none";
        if (found.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "mobile";
        boolean local = found.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            || found.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
        // Ein VPN nennt meist auch das Netz darunter; sonst bleibt es unbekannt
        if (!local) return "unknown";
        return found.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ? "wifi" : "mobile";
    }

    @PluginMethod
    public void get(PluginCall call) {
        if (manager == null) {
            call.resolve(answer("unknown"));
            return;
        }
        try {
            Network active = manager.getActiveNetwork();
            call.resolve(answer(active == null ? "none" : kindOf(manager.getNetworkCapabilities(active))));
        } catch (RuntimeException error) {
            call.resolve(answer("unknown"));
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (manager != null && callback != null) manager.unregisterNetworkCallback(callback);
        callback = null;
    }
}
