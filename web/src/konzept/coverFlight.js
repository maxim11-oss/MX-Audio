import { EASE, MS } from '../motion.js';

// Handy: Beim Öffnen des großen Players fliegt das Cover aus der Player-Leiste an seinen Platz (D-plus, 21.12.2026).
//
// Der Player gleitet als Ganzes von unten herein (slideIn in swipe.js). Das Cover darin kann deshalb nicht selbst
// fliegen: Zu Beginn liegt es samt Player unter dem Bildschirmrand. Stattdessen fliegt ein Doppel (das schon
// geladene Bild der Leiste) im Player mit, und zwar mit derselben Dauer und Kurve wie der Player. Dann heben sich
// beide Bewegungen genau so auf, dass das Doppel auf einer geraden Bahn von der Leiste zum Ziel wandert:
//   sichtbar(t) = Ziel + Playerversatz·(1−e(t)) + Doppelversatz·(1−e(t)) = Ziel + (Leiste − Ziel)·(1−e(t))
// Bewegt wird nur transform (ein kleines Bild, eigene Ebene), kein Layout. Danach steht das echte Cover wieder da.
//
// prepareCoverFlight(sheet) liefert { start, cancel } oder null (kein fertiges Cover in der Leiste). start(ms) muss
// im selben Moment laufen, in dem slideIn die Bewegung des Players startet.
export function prepareCoverFlight(sheet) {
  const bar = document.querySelector('footer.player .player-cover');
  const source = bar && [...bar.querySelectorAll('img')].pop();
  if (!sheet || !source?.currentSrc || !source.complete) return null;
  let ghost = null;
  let flight = null;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    delete sheet.dataset.flying;
    bar.style.opacity = '';
    if (!ghost) return;
    const leaving = ghost;
    // Das echte Cover steht jetzt darunter; das Doppel tritt kurz zurück, statt hart zu verschwinden
    const fade = leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MS.fast, easing: EASE.out });
    fade.onfinish = () => leaving.remove();
    fade.oncancel = () => leaving.remove();
  };
  const start = (ms = MS.slow) => {
    const target = sheet.querySelector('.np-cover .np-slot.now .cover');
    if (!target || done) return;
    const to = target.getBoundingClientRect();
    const from = source.getBoundingClientRect();
    const box = sheet.getBoundingClientRect();
    if (!to.width || !from.width) return;
    ghost = document.createElement('img');
    ghost.className = 'np-flight';
    ghost.alt = '';
    ghost.src = source.currentSrc;
    Object.assign(ghost.style, {
      left: `${to.left - box.left}px`,
      top: `${to.top - box.top}px`,
      width: `${to.width}px`,
      height: `${to.height}px`,
    });
    ghost.style.borderRadius = getComputedStyle(target).borderRadius;
    sheet.appendChild(ghost);
    // Als Datenattribut, nicht als Klasse: React setzt die Klassen des Players beim nächsten Zeichnen neu
    sheet.dataset.flying = '';
    // Die Leiste darunter gibt ihr Cover ab, sonst stünde es kurz doppelt da
    bar.style.opacity = '0';
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const scale = from.width / to.width;
    flight = ghost.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scale})` }, { transform: 'translate3d(0, 0, 0) scale(1)' }], {
      duration: ms,
      easing: EASE.out,
      fill: 'backwards',
    });
    flight.onfinish = finish;
  };
  const cancel = () => {
    flight?.cancel();
    finish();
    ghost?.remove();
  };
  return { start, cancel };
}
