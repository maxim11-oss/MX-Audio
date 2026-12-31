package local.musikapp;

import android.app.SearchManager;
import android.content.Intent;
import android.os.Bundle;
import android.provider.MediaStore;
import android.support.v4.media.MediaBrowserCompat.MediaItem;
import android.support.v4.media.MediaDescriptionCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Brücke zwischen Android Auto (AutoBrowserService) und dem Player im Web (web/src/native/auto.js).
 *
 * Ereignisse ans Web:  children { requestId, parentId }   command { action, value?, seekTime?, search? }
 * Vom Web:             children({ requestId, items })   setState({ playing, hasTrack, positionMs })
 *                      started() (das Web hört zu)
 *                      say({ message }) kurze Meldung im Auto, etwa „Nichts gefunden“
 * Titel und Cover kommen mit der Benachrichtigung (SafeMediaSessionPlugin).
 */
@CapacitorPlugin(name = "Auto")
public class AutoPlugin extends Plugin {

    // MediaStore.Audio.Playlists.ENTRY_CONTENT_TYPE, dort als veraltet markiert
    private static final String PLAYLIST_TYPE = "vnd.android.cursor.item/playlist";
    private static volatile AutoPlugin instance;
    // Sprachsuche, die die App geöffnet hat, bis das Web zuhört
    private static Bundle voice;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) {
            instance = null;
            AutoBrowserService.appClosed();
        }
        super.handleOnDestroy();
    }

    // Das Web läuft und hört zu (erst dann kann es Listen liefern und Befehle ausführen)
    static boolean ready() {
        AutoPlugin plugin = instance;
        return plugin != null && plugin.hasListeners("children");
    }

    static void askChildren(int requestId, String parentId) {
        AutoPlugin plugin = instance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("requestId", requestId);
        data.put("parentId", parentId);
        plugin.notifyListeners("children", data);
    }

    static boolean command(String action, String value, Bundle extras) {
        AutoPlugin plugin = instance;
        if (plugin == null || !plugin.hasListeners("command")) return false;
        JSObject data = new JSObject();
        data.put("action", action);
        if (value != null) data.put("value", value);
        if (extras != null && extras.containsKey("seekTime")) data.put("seekTime", extras.getDouble("seekTime"));
        if ("playFromSearch".equals(action)) data.put("search", search(extras));
        plugin.notifyListeners("command", data);
        return true;
    }

    // Was die Sprachsuche verstanden hat: focus ist artist, album, playlist, song oder leer (dann zählt der ganze Satz)
    private static JSObject search(Bundle extras) {
        JSObject search = new JSObject();
        if (extras == null) return search;
        String focus = extras.getString(MediaStore.EXTRA_MEDIA_FOCUS, "");
        if (MediaStore.Audio.Artists.ENTRY_CONTENT_TYPE.equals(focus)) search.put("focus", "artist");
        else if (MediaStore.Audio.Albums.ENTRY_CONTENT_TYPE.equals(focus)) search.put("focus", "album");
        else if (PLAYLIST_TYPE.equals(focus)) search.put("focus", "playlist");
        else if ("vnd.android.cursor.item/audio".equals(focus)) search.put("focus", "song");
        search.put("artist", extras.getString(MediaStore.EXTRA_MEDIA_ARTIST, ""));
        search.put("album", extras.getString(MediaStore.EXTRA_MEDIA_ALBUM, ""));
        search.put("title", extras.getString(MediaStore.EXTRA_MEDIA_TITLE, ""));
        search.put("playlist", extras.getString("android.intent.extra.playlist", ""));
        return search;
    }

    /** Der Assistent öffnet die App mit einer Suche: ans Web geben, beim Kaltstart erst, wenn es zuhört (started). */
    static synchronized void voiceSearch(Intent intent) {
        if (intent == null || !MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH.equals(intent.getAction())) return;
        // Aus der Liste der letzten Apps kommt dieselbe Anfrage noch einmal
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        voice = intent.getExtras() == null ? new Bundle() : intent.getExtras();
        if (ready()) flushVoice();
    }

    private static synchronized void flushVoice() {
        if (voice != null && command("playFromSearch", voice.getString(SearchManager.QUERY, ""), voice)) voice = null;
    }

    @PluginMethod
    public void started(PluginCall call) {
        flushVoice();
        AutoBrowserService.appStarted();
        call.resolve();
    }

    @PluginMethod
    public void say(PluginCall call) {
        AutoBrowserService.say(call.getString("message", ""));
        call.resolve();
    }

    @PluginMethod
    public void children(PluginCall call) {
        Integer requestId = call.getInt("requestId");
        JSArray list = call.getArray("items", new JSArray());
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject entry = list.optJSONObject(i);
            if (entry == null || entry.optString("id").isEmpty()) continue;
            MediaDescriptionCompat description = new MediaDescriptionCompat.Builder()
                .setMediaId(entry.optString("id"))
                .setTitle(entry.optString("title"))
                .setSubtitle(entry.optString("subtitle"))
                .build();
            int flags = entry.optBoolean("playable") ? MediaItem.FLAG_PLAYABLE : MediaItem.FLAG_BROWSABLE;
            items.add(new MediaItem(description, flags));
        }
        if (requestId != null) AutoBrowserService.answer(requestId, items);
        call.resolve();
    }

    @PluginMethod
    public void setState(PluginCall call) {
        AutoBrowserService.setState(
            Boolean.TRUE.equals(call.getBoolean("playing", false)),
            Boolean.TRUE.equals(call.getBoolean("hasTrack", false)),
            Zahl.ganz(call, "positionMs", 0)
        );
        call.resolve();
    }
}
