// Abbild der Startseite: Beim Öffnen der App steht ein JavaScript von rund 600 KB zwischen Fenster und erstem Bild.
// Damit der Bildschirm nicht so lange leer bleibt, speichert die App das fertige HTML der Startseite (hier) und zeichnet
// es beim nächsten Start sofort (Skript in index.html, vor dem Modul), noch bevor React geladen ist. Das Abbild liegt
// in #mx-snap über der Seite, lässt Klicks durch (pointer-events: none), nimmt keinen Fokus (inert, aria-hidden) und
// verschwindet im selben Frame, in dem React den ersten Bildschirm hat (startGate.js), spätestens nach 3 s.
// Es gilt nur, wenn Build, Fenstergröße, Farbschema und Reiter zum Stand beim Speichern passen (siehe index.html).

import { afterFirstScreen, afterFirstScreenIn, firstScreenReached } from './startGate.js';

export const META_KEY = 'musikapp.snap';
export const HTML_KEY = 'musikapp.snap.html';
// Grenze für das gespeicherte HTML (Zeichen)
export const MAX_CHARS = 300000;
// Durchsichtiges Bild für Cover außerhalb des Sichtbereichs (sie brauchen im Abbild keine Daten)
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
// Was gespeichert und beim Start verglichen wird: Einstellungen, die das Aussehen der Startseite ändern
const LOOK_KEYS = ['musikapp.theme', 'musikapp.accent', 'musikapp.coverColors', 'musikapp.sidebar'];

// Kennung des Builds: die Dateien der Seite (Modul und Stylesheets, mit Hash im Namen). Dasselbe Rezept steht in index.html.
export function buildId(doc = document) {
  return [...doc.querySelectorAll('script[type=module],link[rel=stylesheet]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).join();
}

export function lookKey(storage = localStorage) {
  return LOOK_KEYS.map((key) => storage.getItem(key)).join('|');
}

const inDev = () => import.meta.env?.DEV === true;
const native = () => Boolean(window.Capacitor?.isNativePlatform?.());

// Liegt etwas über der Startseite oder ist etwas eingegeben? Dann kein Abbild (es soll nur zeigen, was ohnehin da war).
export function coveredOrTyped(doc = document) {
  if (doc.documentElement.classList.contains('np-open')) return true;
  if (doc.querySelector('dialog[open], [role=dialog], [role=listbox], [role=menu]:not([popover]), :popover-open, [aria-modal=true], .offline-bar, .eb')) return true;
  const known = (e) => e.id === 'root' || e.id === 'mx-snap' || /^(SCRIPT|STYLE|LINK|NOSCRIPT)$/.test(e.tagName) || (e.classList.contains('video-host') && !e.firstElementChild);
  if ([...doc.body.children].some((e) => !known(e))) return true;
  const active = doc.activeElement;
  if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return true;
  // Nur Textfelder zählen: Die Schieberegler der Player-Leiste (Lautstärke, Stelle) haben immer einen Wert
  const typed = (e) => e.tagName === 'TEXTAREA' || /^(text|search|email|url|tel|password|number)$/.test(e.type);
  return [...doc.querySelectorAll('#root input, #root textarea')].some((e) => typed(e) && e.value !== '');
}

// Ort eines Elements im unverschobenen Zustand (so beginnt die Startseite nach dem Neustart: alles oben, links)
function placeOf(element) {
  const box = element.getBoundingClientRect();
  let x = box.left;
  let y = box.top;
  for (let p = element.parentElement; p; p = p.parentElement) {
    x += p.scrollLeft;
    y += p.scrollTop;
  }
  return { x, y, w: box.width, h: box.height };
}

// Das Abbild als Text, oder null, wenn es nicht taugt (zu groß, Bilder, die sich nicht merken lassen)
export function captureHtml() {
  const root = document.getElementById('root');
  if (!root) return null;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const clone = root.cloneNode(true);
  // Außerhalb des Sichtbereichs genügt ein durchsichtiges Bild; sichtbare Bilder müssen sich über die Adresse laden lassen
  const live = root.querySelectorAll('img');
  const copy = clone.querySelectorAll('img');
  for (let i = 0; i < live.length; i++) {
    const at = placeOf(live[i]);
    const seen = at.w > 0 && at.h > 0 && at.x < width && at.y < height && at.x + at.w > 0 && at.y + at.h > 0;
    if (!seen) {
      copy[i].removeAttribute('srcset');
      copy[i].setAttribute('src', PIXEL);
    } else if (/^blob:/.test(live[i].currentSrc || live[i].src)) {
      return null;
    }
  }
  clone.querySelectorAll('script, iframe, video, audio, object, embed, source, track').forEach((e) => e.remove());
  // Nur, was bei der Übergabe auch in der echten Seite schon steht: Die rechte Spalte (Läuft gerade) und die Live-Reihe
  // der Freunde laden ihre Daten erst danach. Stünden sie fertig im Abbild, sähe man bei der Übergabe kurz weniger und
  // dann wieder mehr (gemessen: Künstlerbild und Format-Zeile verschwanden für einige hundert Millisekunden).
  clone.querySelectorAll('.now-panel').forEach((panel) => [...panel.children].forEach((child) => child.classList.contains('panel-head') || child.remove()));
  clone.querySelectorAll('.act-mark').forEach((mark) => {
    for (let next = mark.nextElementSibling; next && (next.matches('h2.section-title') || next.matches('section.act-row')); next = mark.nextElementSibling) {
      next.remove();
      if (next.matches('section.act-row')) break;
    }
  });
  clone.querySelectorAll('textarea').forEach((e) => (e.textContent = ''));
  for (const element of [clone, ...clone.querySelectorAll('*')]) {
    for (const { name } of [...element.attributes]) {
      if (name.startsWith('on') || name === 'autofocus' || name === 'contenteditable' || (name === 'value' && /^(INPUT|TEXTAREA)$/.test(element.tagName))) element.removeAttribute(name);
    }
  }
  const html = clone.innerHTML;
  return html.length > MAX_CHARS ? null : html;
}

export function forgetSnapshot() {
  try {
    localStorage.removeItem(META_KEY);
    localStorage.removeItem(HTML_KEY);
  } catch {
    // ohne Speicher gibt es kein Abbild
  }
}

let home = false;
// Music.jsx: Der Reiter Startseite ist offen (ohne Detailseite, Suche, Einstellungen oder Menü) und mit Jellyfin verbunden
export function reportHome(on) {
  home = Boolean(on);
}

let lastHtml = '';
// skipWhenPlaying: Läuft gerade Musik, bleibt das vorige Abbild (sonst zeigte es beim nächsten Start ein „Pause“-Symbol
// statt „Wiedergabe“, denn die App startet immer angehalten)
function save({ skipWhenPlaying = false } = {}) {
  try {
    if (inDev() || native()) return;
    // Solange noch das Abbild darüber liegt oder der erste Bildschirm fehlt, ist die Seite kein Vorbild
    if (document.getElementById('mx-snap') || !firstScreenReached()) return;
    // Liegt gerade etwas über der Startseite (anderer Reiter, Dialog, Menü, Eingabe), bleibt das frühere Abbild dieser
    // Sitzung: Es zeigt weiter eine richtige Startseite. Löschen hieße, dass fast jeder Start ohne Abbild beginnt, denn
    // geschlossen wird die App selten genau auf der leeren Startseite. Build, Größe und Aussehen prüft index.html beim Laden.
    if (!home || coveredOrTyped()) return;
    if (skipWhenPlaying && [...document.querySelectorAll('audio')].some((a) => !a.paused)) return;
    const html = captureHtml();
    if (!html) return;
    if (html === lastHtml) return;
    const accent = document.getElementById('mx-accent')?.textContent || '';
    const root = document.documentElement;
    const meta = { b: buildId(), w: window.innerWidth, h: window.innerHeight, r: window.devicePixelRatio, k: lookKey(), c: root.className.replace(/\b(np-open|has-remote-bar)\b/g, '').trim(), t: root.dataset.theme || '', a: accent };
    localStorage.setItem(HTML_KEY, html);
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    lastHtml = html;
  } catch {
    // Speicher voll oder gesperrt: dann eben kein Abbild
    forgetSnapshot();
  }
}

// Nimmt das Abbild weg: sichtbare Cover der echten Seite sind dekodiert, laufende Eingangsanimationen stehen am Ende
// (sonst sprängen sie beim Entfernen zurück), und das Entfernen geschieht im Frame vor dem nächsten Zeichnen.
function release() {
  const snap = document.getElementById('mx-snap');
  if (!snap) return;
  const done = () => {
    try {
      for (const animation of document.getAnimations()) {
        const timing = animation.effect?.getComputedTiming?.();
        if (timing && Number.isFinite(timing.endTime) && !snap.contains(animation.effect.target)) animation.finish();
      }
    } catch {
      // ältere Browser: ohne Überspringen
    }
    snap.remove();
  };
  const height = window.innerHeight;
  const waits = [...document.querySelectorAll('#root img.cover')]
    .filter((img) => {
      const box = img.getBoundingClientRect();
      return box.width > 0 && box.top < height && box.bottom > 0 && img.decode;
    })
    .map((img) => img.decode().catch(() => {}));
  // Höchstens 250 ms warten; meist ist alles schon dekodiert
  Promise.race([Promise.all(waits), new Promise((resolve) => setTimeout(resolve, 250))]).then(() => requestAnimationFrame(done));
}

// Beim Start aufrufen (vor dem Zeichnen mit React)
export function startSnapshot() {
  afterFirstScreen().then(release);
  // Fehler beim Zeichnen: Das Abbild nicht über eine Fehlermeldung stehen lassen
  const watch = setInterval(() => {
    if (!document.getElementById('mx-snap')) return clearInterval(watch);
    if (document.querySelector('#root .eb')) {
      clearInterval(watch);
      document.getElementById('mx-snap').remove();
    }
    return undefined;
  }, 200);
  // Spätestens nach 3 s (die Sicherung in index.html gilt auch, wenn dieses Skript gar nicht lädt)
  setTimeout(() => document.getElementById('mx-snap')?.remove(), 3000);
  // Der erste Stand kurz nach dem ersten Bildschirm, danach vor dem Schließen und beim Verstecken des Fensters
  afterFirstScreenIn(600, () => save());
  window.addEventListener('pagehide', () => save({ skipWhenPlaying: true }));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save({ skipWhenPlaying: true }));
}
