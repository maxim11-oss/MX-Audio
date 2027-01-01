// Welches Netz läuft gerade? 'wifi' (WLAN oder Kabel, ohne Datengrenze), 'mobile' (Mobilfunk oder ein Hotspot mit
// Datengrenze), 'none' oder 'unknown'.
//
// In der Android-App antwortet NetworkKindPlugin.java aus dem System: navigator.connection.type braucht im WebView eine
// Berechtigung, die der App bis 0.10.32 fehlte, und kennt keine getakteten WLANs. Im Browser bleibt navigator.connection.
import { stored } from '../player/storage.js';

export const NETWORK = 'app:network';
const KINDS = ['wifi', 'mobile', 'none'];
// So lange darf die erste Antwort des Systems auf sich warten lassen; danach gilt „unbekannt“
const FIRST_MS = 1000;

const phone = () => Boolean(globalThis.window?.Capacitor?.isNativePlatform?.());
// Nur beim Entwickeln im Browser: tut so, als liefe die App am Handy im Mobilnetz (Oberflächentests)
export const pretendMobile = () => Boolean(import.meta.env?.DEV) && stored('musikapp.forceMobile', false) === true;

function fromBrowser() {
  const connection = globalThis.navigator?.connection;
  if (globalThis.navigator?.onLine === false) return 'none';
  const type = connection?.type;
  if (type === 'wifi' || type === 'ethernet') return 'wifi';
  if (type === 'cellular') return 'mobile';
  return type === 'none' ? 'none' : 'unknown';
}

let known = null;
let ready = null;
function learn(answer) {
  const next = KINDS.includes(answer?.kind) ? answer.kind : 'unknown';
  const changed = next !== known || answer?.switched === true;
  known = next;
  if (changed) window.dispatchEvent(new CustomEvent(NETWORK, { detail: next }));
}

const announce = () => window.dispatchEvent(new CustomEvent(NETWORK, { detail: networkKind() }));
function start() {
  if (!phone()) {
    globalThis.navigator?.connection?.addEventListener?.('change', announce);
    if (pretendMobile()) window.addEventListener('app:pretend-network', announce);
    return Promise.resolve();
  }
  const answer = import('@capacitor/core')
    .then(({ registerPlugin }) => {
      const plugin = registerPlugin('NetworkKind');
      // Fehlt der native Teil, bleibt das Netz unbekannt
      plugin.addListener('change', learn)?.catch?.(() => {});
      return plugin.get();
    })
    .then(learn)
    .catch(() => (known ??= 'unknown'));
  return Promise.race([answer, new Promise((resolve) => setTimeout(resolve, FIRST_MS))]);
}

// Erst beim ersten Aufruf anmelden; fertig, sobald das System geantwortet hat (höchstens FIRST_MS)
export const networkReady = () => (ready ??= start());

export function networkKind() {
  if (pretendMobile()) return stored('musikapp.forceNetwork', 'mobile');
  networkReady();
  return phone() ? (known ?? 'unknown') : fromBrowser();
}
