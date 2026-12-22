package local.musikapp;

import android.content.Context;
import android.content.Intent;
import androidx.media.session.MediaButtonReceiver;

/**
 * Tasten am Kopfhörer und Knöpfe der Benachrichtigung. Android schickt sie auch, wenn die App ganz geschlossen ist (sie
 * war die letzte, die gespielt hat). Der Empfänger aus androidx startet dann den Dienst des Media-Session-Plugins; ohne
 * Oberfläche zeigt der nie seine Benachrichtigung, und Android beendet die App mit einer Fehlermeldung. Darum nur
 * weitergeben, wenn der Dienst schon läuft.
 */
public class MediaButtons extends MediaButtonReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (VolumeKeysPlugin.hasSession()) super.onReceive(context, intent);
    }
}
