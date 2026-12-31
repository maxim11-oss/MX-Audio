// Lautstärketasten des Handys für ein anderes Gerät (android/.../VolumeKeysPlugin.java). Nur in der Android-App;
// am Desktop und im Browser tun alle Funktionen nichts. Im Vordergrund fängt die App die Tasten ab (captureVolumeKeys),
// im Hintergrund meldet sie die Benachrichtigung als entfernte Wiedergabe (setRemoteVolume).
import { Capacitor, registerPlugin } from '@capacitor/core';

const VolumeKeys = registerPlugin('VolumeKeys');
const inApp = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

// Schaltet das Abfangen der Tasten ein oder aus. Beim Wechsel in den Hintergrund endet es von selbst.
export const captureVolumeKeys = async (on) => {
  if (!inApp()) return;
  try {
    await VolumeKeys.setCapture({ on: !!on });
  } catch {
    // Ohne das Plugin (alte App-Version) bleiben die Tasten wie bisher
  }
};

// Im Hintergrund und bei ausgeschaltetem Bildschirm: Android regelt mit den Tasten und seinem Lautstärkeregler das
// andere Gerät statt des Handys, solange on gilt. volume ist dessen Lautstärke (0–1), damit der Regler stimmt.
// direct: { url, token, cover } für Befehle; dann schickt die App Lautstärke und die Knöpfe der Benachrichtigung selbst, auch
// wenn das Web im Hintergrund schläft (sonst kamen sie erst beim nächsten Öffnen am anderen Gerät an). cover ist die Adresse
// eines Covers mit {id}, für den nächsten Titel in der Benachrichtigung (ConnectDirect.java)
export const setRemoteVolume = async (on, volume, direct = null) => {
  if (!inApp()) return;
  try {
    await VolumeKeys.setRemote({ on: !!on, volume: remoteLevel(volume) / 100, ...(on && direct?.url && direct?.token ? { url: direct.url, token: direct.token, cover: direct.cover } : {}) });
  } catch {
    // Ohne die neue Methode (alte App-Version) bleiben die Tasten im Hintergrund beim Handy
  }
};

// Lautstärke 0–1 als ganze Stufe 0–100 für Android; ohne Wert die Mitte
export const remoteLevel = (volume) => (Number.isFinite(volume) ? Math.round(Math.min(1, Math.max(0, volume)) * 100) : 50);

// handler({ direction: 'up' | 'down' }) pro Tastendruck, auch beim Gedrückthalten. Liefert die Abmeldefunktion.
export const onVolumeKey = (handler) => listen('volumeKey', handler);

// handler({ volume }) mit 0–1, wenn jemand im Hintergrund den Lautstärkeregler von Android zieht
export const onVolumeSet = (handler) => listen('volumeSet', handler);

const listen = (event, handler) => {
  if (!inApp()) return () => {};
  let handle = null;
  let off = false;
  try {
    Promise.resolve(VolumeKeys.addListener(event, handler))
      .then((h) => {
        if (off) h?.remove?.();
        else handle = h;
      })
      .catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    off = true;
    try {
      handle?.remove?.();
    } catch {
      // schon abgemeldet
    }
    handle = null;
  };
};

// Schritt von 0,05 zwischen 0 und 1, auf zwei Nachkommastellen gerundet
export const stepVolume = (current, direction) => {
  const base = Number.isFinite(current) ? current : 0;
  const next = base + (direction === 'up' ? 0.05 : -0.05);
  return Math.round(Math.min(1, Math.max(0, next)) * 100) / 100;
};
