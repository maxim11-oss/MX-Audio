// Kurzes Vibrieren als Rückmeldung bei Gesten und Knöpfen. Nur in der Android-App (Handy und Tablet) oder bei Handy-Breite;
// am PC und ohne Vibrationsmotor passiert nichts. Einzige Stelle, die navigator.vibrate anfasst.
import { isNative } from './api.js';
import { isNarrow } from './narrow.js';

export function tap(ms = 10) {
  try {
    if (isNative || isNarrow()) navigator.vibrate?.(ms);
  } catch {
    /* ohne Vibration weiter */
  }
}
