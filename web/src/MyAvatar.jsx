import { useEffect, useSyncExternalStore } from 'react';
import { api, friendly } from './api.js';
import { notice } from './toast.js';
import { forget, storeText, storedText } from './player/storage.js';
import { initial } from './util.js';
import { afterFirstScreenDelay } from './startGate.js';

// Das eigene Profilbild. Es liegt bei Jellyfin am Konto (server/music.js, /music/profile/image); hier steht der
// Stand für alle Stellen der Oberfläche. Das zuletzt geladene Bild bleibt im Browser, damit es sofort da ist und
// auch offline sichtbar bleibt. Ohne Bild zeigt jede Stelle den Anfangsbuchstaben des Namens.

const KEY = 'musikapp.avatar';
const SIDE = 256;

const remembered = () => storedText(KEY) || null;
// Ohne Speicher gilt das Bild bis zum Neustart
const remember = (src) => (src ? storeText(KEY, src) : forget(KEY));

let state = { src: remembered(), busy: false };
let started = false;
const listeners = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
};
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const snapshot = () => state;

function load() {
  if (started) return;
  started = true;
  // Das gemerkte Bild steht schon da: Der Abgleich hat Zeit bis nach dem ersten Bildschirm
  afterFirstScreenDelay(300)
    .then(() => api('/music/profile/image'))
    .then((res) => {
      remember(res?.data || null);
      set({ src: res?.data || null });
    })
    .catch(() => {
      // Ohne Verbindung bleibt das gemerkte Bild; später noch einmal versuchen (etwa direkt nach dem Start am Tablet)
      started = false;
      setTimeout(load, 8000);
    });
}

// { src, busy }; startet beim ersten Gebrauch das Laden
export function useMyAvatar() {
  useEffect(load, []);
  return useSyncExternalStore(subscribe, snapshot);
}

// Bild mittig quadratisch zuschneiden, auf 256 Pixel verkleinern, als JPEG (Data-URL)
async function crop(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Das Bild lässt sich nicht öffnen.'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('Das Bild lässt sich nicht öffnen.');
    const out = Math.min(side, SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function setMyAvatar(file) {
  set({ busy: true });
  try {
    const src = await crop(file);
    await api('/music/profile/image', { method: 'POST', body: { data: src } });
    remember(src);
    set({ src, busy: false });
    notice('Profilbild gespeichert');
  } catch (err) {
    set({ busy: false });
    notice(friendly(err, 'Das Profilbild ließ sich nicht speichern.'), 3500);
  }
}

export async function removeMyAvatar() {
  set({ busy: true });
  try {
    await api('/music/profile/image', { method: 'DELETE' });
    remember(null);
    set({ src: null, busy: false });
    notice('Profilbild entfernt');
  } catch (err) {
    set({ busy: false });
    notice(friendly(err, 'Das Profilbild ließ sich nicht entfernen.'), 3500);
  }
}

// Öffnet die Dateiauswahl (am Handy und Tablet die Fotoauswahl); die Wahl wird gleich gespeichert
export function pickMyAvatar() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.hidden = true;
  const done = () => input.remove();
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    done();
    if (file) setMyAvatar(file);
  });
  input.addEventListener('cancel', done);
  document.body.appendChild(input);
  input.click();
}

// Die Bilder der anderen Konten dieses Servers: je Konto einmal geladen und von allen Stellen geteilt, nach zehn
// Minuten beim nächsten Anzeigen erneut (so kommt ein neues Bild ohne Neustart an)
const FRESH = 10 * 60 * 1000;
const others = new Map(); // Kennung -> { src, at }
const watching = new Set();
const watch = (fn) => {
  watching.add(fn);
  return () => watching.delete(fn);
};

function loadOther(id) {
  const known = others.get(id);
  if (known && Date.now() - known.at < FRESH) return;
  const src = known?.src || null;
  others.set(id, { src, at: Date.now() });
  afterFirstScreenDelay(600)
    .then(() => api(`/music/profile/image?user=${encodeURIComponent(id)}`))
    .then((res) => others.set(id, { src: res?.data || null, at: Date.now() }))
    // Gescheitert: beim nächsten Anzeigen noch einmal versuchen
    .catch(() => others.set(id, { src, at: 0 }))
    .finally(() => watching.forEach((fn) => fn()));
}

// Das Bild eines Kontos als Data-URL, sonst null
export function useUserImage(id) {
  useEffect(() => {
    if (id) loadOther(id);
  }, [id]);
  return useSyncExternalStore(watch, () => others.get(id)?.src || null);
}

// Der runde Platzhalter oder das Bild; className/Größe regeln die Stellen selbst wie beim übrigen .avatar
export function MyAvatar({ name, className = '' }) {
  const { src } = useMyAvatar();
  return (
    <span className={`avatar${className ? ` ${className}` : ''}`} aria-hidden="true">
      {src ? <img src={src} alt="" draggable="false" /> : initial(name)}
    </span>
  );
}
