// Widgets auf dem Startbildschirm von Android (android/.../StatsWidget.java). Sie fragen selbst nie bei Jellyfin nach,
// sondern zeigen, was die App ihnen hier zuletzt gegeben hat: beim Start, nach jedem gehörten Titel und beim Verlassen.
import { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { api, cover } from '../api.js';
import { recordError } from '../errorLog.js';
import { localImage } from '../offline.js';
import { openStats } from '../statsLink.js';
import { currentAccent, visibleAccent } from '../theme.js';
import { widgetWeek } from '../widgetWeek.js';
import { jellyfinSession } from './files.js';

const StatsWidget = registerPlugin('StatsWidget');
// Nach dem Start: Die Statistik der Woche rechnet server/music.js nach 7 s ohnehin vor, danach kostet sie nichts mehr
const START_MS = 9000;
// Die Statistik merkt sich ihr Ergebnis eine Minute (social/stats.js). Früher gefragt, fehlte der eben gehörte Titel
const HEARD_MS = 65000;
const COVER_PX = 480;

async function image(id) {
  const src = localImage(id, COVER_PX) || cover(id, COVER_PX, true);
  if (!src) return null;
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Cover: ${res.status}`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || null);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// always: auch ohne Widget auf dem Startbildschirm, damit ein neues gleich Zahlen hat
async function refresh(always = false) {
  if (!jellyfinSession()) return StatsWidget.clear();
  const { placed, coverId } = await StatsWidget.status();
  if (!placed && !always) return undefined;
  const week = widgetWeek(await api('/music/stats?range=7'));
  // In der Zwischenzeit abgemeldet: Das alte Konto soll nicht wieder auftauchen
  if (!jellyfinSession()) return StatsWidget.clear();
  const accent = currentAccent();
  const data = { ...week, accent: accent ? visibleAccent(accent) : '#1ed760' };
  if (week.coverId && week.coverId !== coverId) {
    // Ohne Bild lieber keins als das vom vorigen Song; beim nächsten Mal wird es wieder versucht
    data.cover = await image(week.coverId).catch(() => null);
    if (!data.cover) Object.assign(data, { coverId: '', cover: undefined });
  }
  return StatsWidget.set(data);
}

// Nie zwei Läufe gleichzeitig: Kommt währenddessen eine weitere Meldung, folgt genau einer
let running = null;
let again = false;
function update(always) {
  if (running) {
    again = true;
    return;
  }
  running = refresh(always)
    .catch((err) => recordError('Widget', err))
    .finally(() => {
      running = null;
      if (!again) return;
      again = false;
      update();
    });
}

setTimeout(() => update(true), START_MS);

let heard = 0;
window.addEventListener('app:heard', () => {
  if (heard) return;
  heard = setTimeout(() => {
    heard = 0;
    update();
  }, HEARD_MS);
});
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && update());

// Antippen des Widgets. Startet es die App erst, hebt Capacitor die Adresse auf, bis hier jemand zuhört
App.addListener('appUrlOpen', ({ url }) => {
  if (!url?.startsWith('mxaudio://statistik')) return;
  // Was über der Seite liegt (großer Player, Einstellungen, Menüs), schließt sich wie mit der Zurück-Taste (android.js)
  for (const dialog of [...document.querySelectorAll('dialog[open]')].reverse()) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
  }
  window.dispatchEvent(new CustomEvent('app:close-panel', { cancelable: true }));
  openStats();
});
