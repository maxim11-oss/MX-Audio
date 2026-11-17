// Kurzes Vibrieren als Rückmeldung bei Gesten und Knöpfen. Nur in der Android-App (Handy und Tablet) oder bei Handy-Breite;
// am PC und ohne Vibrationsmotor passiert nichts. Einzige Stelle, die navigator.vibrate anfasst.
import { isNative } from './api.js';

const phone = () => isNative || window.matchMedia('(max-width: 760px)').matches;

export function tap(ms = 10) {
  try {
    if (phone()) navigator.vibrate?.(ms);
  } catch {
    /* ohne Vibration weiter */
  }
}
