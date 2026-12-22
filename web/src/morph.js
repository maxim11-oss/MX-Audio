import { flushSync } from 'react-dom';

// Ein Wechsel, bei dem ein Bild sichtbar mitwandert: das Cover aus dem Raster in den Kopf des Albums, das kleine
// Cover der Player-Leiste in den großen Player – und wieder zurück. Der Browser blendet dabei alt und neu über
// (View Transitions); das Bild mit dem Namen `name` bewegt sich von seinem alten an seinen neuen Platz.
//   from   – Element, das im alten Zustand das Bild trägt (sonst gilt das Ziel aus dem Stylesheet)
//   to     – liefert das Element, das es im neuen Zustand trägt
//   target – Auswahl des Ziels, das seinen Namen aus dem Stylesheet hat; es gibt ihn ab, solange ein anderes
//            Element ihn trägt, denn jeder Name darf nur einmal auf der Seite stehen
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
// Am Handy keine View Transitions: Der Browser fotografiert dafür die ganze Seite ab, das ruckelt auf dem Telefon
// und klappt mit dem großen Player (Vollbild-Dialog) nicht. Dort tragen leichte CSS-Animationen den Wechsel
// (Ansichten blenden ein, der große Player gleitet von unten herein, siehe phone.css). Dasselbe gilt am Touch-
// Tablet (html.touch, main.jsx): Der WebView fotografiert dort die ganze Seite genauso ungern ab.
const phone = window.matchMedia('(max-width: 760px)');
// Die Linux-App wechselt ebenfalls ohne: Beim Abfotografieren der Seite scheitert dort die Grafik
// (SurfaceSavedFrame "copy output result is empty" im Protokoll) und das Bild flackert.
const linuxApp = /Linux/.test(navigator.userAgent) && /Electron\//.test(navigator.userAgent);
const visible = (selector) => selector && [...document.querySelectorAll(selector)].find((element) => element.offsetParent);

// Solange der Übergang läuft, trifft kein Klick die Seite: Was der Browser abfotografiert hat, ist für die Maus nicht da,
// auch wenn sein Bild selbst (app.css, ::view-transition) sie durchlässt. Der Klick landete auf <html> und war verloren,
// etwa „Zufall“ gleich nach dem Öffnen des großen Players. Drückt jemand, endet der Übergang sofort, und der Klick geht an
// das, was dort steht. Der zweite eines Doppelklicks nicht: Er galt dem Bild von vorher.
function passClick(transition) {
  const root = document.documentElement;
  const click = (e) => {
    if (e.target !== root || e.detail > 1) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    if (!hit || hit === root) return;
    e.stopPropagation();
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey }));
  };
  const press = () => {
    window.addEventListener('click', click, { capture: true, once: true });
    transition.skipTransition();
  };
  window.addEventListener('pointerdown', press, { capture: true, once: true });
  return () => window.removeEventListener('pointerdown', press, { capture: true });
}

export function morph(update, { name, from, to, target } = {}) {
  if (!document.startViewTransition || linuxApp || calm.matches || phone.matches || document.documentElement.classList.contains('touch')) {
    update();
    return;
  }
  const touched = [];
  const set = (element, value) => {
    if (!element) return;
    element.style.viewTransitionName = value;
    touched.push(element);
  };
  if (from) {
    set(visible(target), 'none');
    set(from, name);
  }
  const transition = document.startViewTransition(() => {
    flushSync(update);
    // Bleibt der Ausgangspunkt sichtbar (das Cover der Leiste unter dem großen Player), gibt er den Namen ab
    if (from) from.style.viewTransitionName = '';
    if (!to) return;
    const element = to();
    set(visible(target), 'none');
    if (element?.offsetParent) set(element, name);
  });
  // Ein abgebrochener Übergang (etwa durch den nächsten Klick) ist kein Fehler: Der neue Zustand steht trotzdem
  transition.ready.catch(() => {});
  const settled = passClick(transition);
  transition.finished
    .catch(() => {})
    .then(() => {
      settled();
      for (const element of touched) element.style.viewTransitionName = '';
    });
}
