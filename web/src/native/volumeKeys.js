// Lautstärketasten des Handys für ein anderes Gerät (android/.../VolumeKeysPlugin.java). Nur in der Android-App
// und nur im Vordergrund; am Desktop und im Browser tun alle Funktionen nichts.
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

// handler({ direction: 'up' | 'down' }) pro Tastendruck, auch beim Gedrückthalten. Liefert die Abmeldefunktion.
export const onVolumeKey = (handler) => {
  if (!inApp()) return () => {};
  let handle = null;
  let off = false;
  try {
    Promise.resolve(VolumeKeys.addListener('volumeKey', handler))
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
