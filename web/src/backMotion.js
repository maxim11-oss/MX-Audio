// Zurück am Handy mit Bewegung. Beim Zurückwischen (Android 14 und neuer, BackGesturePlugin.java) folgt die Seite dem
// Finger: Sie wird kleiner und rückt zur Seite, dahinter liegt schon die vorige. Loslassen führt zurück, Zurückziehen
// legt sie wieder hin. Mit Zurück-Taste oder Pfeil läuft dieselbe Bewegung ohne Finger. Fenster (großer Player,
// Einstellungen, Blätter von unten) folgen dem Finger ebenso, schließen aber wie bisher selbst.
// Die vorige Seite ist die echte: Music.jsx zeichnet sie unter der alten, die so lange fest über ihr liegt (levels aus
// useBackStack.js). Nichts wird abfotografiert, und beim Abbrechen bleibt alles stehen, auch Filter und Eingaben.
// Bewegt werden nur transform, translate, scale und opacity. Aussehen: back-motion.css.
import { EASE, MS } from './motion.js';
import { flyHome } from './konzept/platte.js';
import { topDialog } from './topDialog.js';
import { dragged, homeOf, pageAt } from './backMath.js';
import { calm } from './util.js';

const phone = window.matchMedia('(max-width: 760px)');
const root = document.documentElement;

// Zugang zum Stapel der Seiten: ready() Seite zum Zurückgehen da?, show() → { page, origin }, hide(), leave()
let levels = null;
export const setLevels = (next) => (levels = next);

let run = null;

// ── Seiten ────────────────────────────────────────────────────────────────────
function pageRun(edge) {
  const { page, origin } = levels.show();
  if (!page) {
    levels.hide();
    return null;
  }
  const width = window.innerWidth;
  const shade = document.createElement('div');
  shade.className = 'back-shade';
  shade.setAttribute('aria-hidden', 'true');
  page.before(shade);
  root.classList.add('going-back');
  let now = pageAt(0, edge, width, window.innerHeight);
  let over = false;
  let leaving = false;
  let moving = null;
  const place = ({ x, y, scale }) => `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
  // Räumt genau einmal auf; back: wirklich zurück, sonst liegt die Seite wieder da
  const end = (back) => {
    if (over) return;
    over = true;
    if (run === self) run = null;
    shade.remove();
    root.classList.remove('going-back');
    if (back) levels.leave();
    else {
      levels.hide();
      // Sonst hielte das Ende der Bewegung die Seite unsichtbar
      moving?.cancel();
    }
  };
  const animate = (to, ms, easing) => {
    shade.animate([{ opacity: getComputedStyle(shade).opacity }, { opacity: 0 }], { duration: ms, easing: 'linear', fill: 'both' });
    moving = page.animate([{ transform: place(now), opacity: 1 }, to], { duration: ms, easing, fill: 'both' });
    return moving.finished;
  };
  const self = {
    move(progress) {
      now = pageAt(progress, edge, width, window.innerHeight);
      page.style.transform = place(now);
    },
    cancel() {
      const done = () => end(false);
      animate({ transform: 'none', opacity: 1 }, MS.base, EASE.out).then(done, done);
    },
    commit() {
      leaving = true;
      const card = origin();
      const flight = card && flyHome(card);
      const ms = flight ? flight.ms : MS.base;
      const to = flight ? homeOf(now, flight.from, flight.to) : { ...now, x: now.x + (edge === 'right' ? -1 : 1) * width * 0.3 };
      const gone = animate({ transform: place(to), opacity: 0 }, ms, flight ? flight.easing : EASE.out);
      const done = () => {
        end(true);
        flight?.land();
      };
      gone.then(done, done);
    },
    // Eine neue Seite kommt dazwischen: alles liegt wieder wie vorher
    stop: () => end(false),
    // Noch einmal Zurück: was läuft, ist sofort fertig
    hurry: () => end(leaving),
  };
  return self;
}

// ── Fenster ───────────────────────────────────────────────────────────────────
// Diese schließen mit eigener Bewegung oder gehen erst einen Schritt im Fenster zurück; alle anderen blendet commit aus
const OWN_EXIT = '.np, .np-side, .sheet, .atp-panel, .queue, .cover-zoom, .wrapped-share, .atp-host, .pl-sheet, [data-exit]';

function windowRun(node, sheet) {
  node.classList.add('back-follows');
  const style = (progress) => {
    const p = dragged(progress);
    node.style.translate = `0 ${sheet ? p * 18 : p * 3}%`;
    if (!sheet) node.style.scale = String(1 - 0.08 * p);
  };
  const clear = () => {
    if (run === self) run = null;
    node.style.translate = '';
    node.style.scale = '';
    node.classList.remove('back-follows');
  };
  const settle = () => {
    const { translate, scale } = getComputedStyle(node);
    clear();
    node.animate([{ translate, scale }, { translate: '0 0', scale: '1' }], { duration: MS.base, easing: EASE.out });
  };
  const self = {
    move: style,
    cancel: settle,
    commit(close) {
      if (run === self) run = null;
      const own = node.matches(OWN_EXIT);
      const go = () => {
        close();
        // Steht es danach noch (ein Schritt im Fenster zurück, Nachfrage), kommt es wieder an seinen Platz
        setTimeout(() => node.isConnected && settle(), own ? MS.slow : 0);
      };
      if (own) go();
      else node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MS.fast, easing: 'linear' }).finished.then(go, go);
    },
    stop: clear,
    hurry: clear,
  };
  return self;
}

// Was Zurück als Nächstes schließt, in der Reihenfolge von native/android.js. null: nichts, was sich bewegen ließe
function begin(edge) {
  if (!phone.matches || calm()) return null;
  try {
    if (document.querySelector('[popover="auto"]:popover-open')) return null;
  } catch {
    // Alter WebView ohne :popover-open
  }
  const dialog = topDialog(document.querySelectorAll('dialog[open]'), document.activeElement);
  if (dialog) {
    const sheet = dialog.querySelector(':scope > .sheet, :scope > .atp-panel, .np-side.open');
    return windowRun(sheet || dialog, Boolean(sheet));
  }
  const queue = document.querySelector('.queue:not(.docked)');
  if (queue) return windowRun(queue, true);
  return levels?.ready() ? pageRun(edge) : null;
}

// ── Die Geste ─────────────────────────────────────────────────────────────────
let touching = false;
export function dragBack(progress, edge) {
  if (!touching) {
    // Android meldet auch die Zurück-Taste als Geste, dann aber ohne Weg
    if (!(progress > 0)) return;
    hurryBack();
    touching = true;
    run = begin(edge);
  }
  run?.move(progress);
}
export function cancelBack() {
  if (!touching) return;
  touching = false;
  run?.cancel();
}
// Zurück ausgelöst. close: was Zurück ohne Bewegung täte. Ohne Finger bewegt sich nur die Seite; Fenster schließen selbst
export function commitBack(close) {
  if (touching) {
    touching = false;
    if (run) run.commit(close);
    else close();
    return;
  }
  hurryBack();
  close();
}
// Eine Seite zurück ohne Finger (Taste, Pfeil oben). false: Das übernimmt der Verlauf wie bisher
export function slideBack() {
  hurryBack();
  if (!phone.matches || calm() || !levels?.ready() || levels.flies()) return false;
  run = pageRun('left');
  run?.commit();
  return Boolean(run);
}
function hurryBack() {
  run?.hurry();
  run = null;
}
export function stopBack() {
  touching = false;
  run?.stop();
  run = null;
}
