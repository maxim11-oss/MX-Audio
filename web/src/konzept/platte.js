import { flushSync } from 'react-dom';
import { EASE } from '../motion.js';
import { knownArt } from '../playlistArt.jsx';
import { measureCover } from '../tint.js';
import { fieldTone } from './Farbfeld.jsx';

// Album oder Playlist öffnen am Handy und Touch-Tablet (D-plus, 22.12.2026): Die Karte selbst wird zur Seite. Cover und
// Fläche in der Coverfarbe wachsen als ein Stück von der Karte zur Seite: gleicher Start, gleiche Dauer, gleiche Kurve.
// Unterwegs, sobald die Fläche die alte Seite verdeckt, wird die neue aufgebaut; mit der Landung ist auch sie da.
// Zurück läuft dasselbe rückwärts. Keine Einzelteile (Maxim: „die gehen einfach so separat“), daher ohne Schallplatte,
// Kreis und Staffelung.
// Am PC gibt es das bewusst nicht (Maxim: zu viel). Dort wechselt nur der Seiteninhalt, kurz und weich (blend),
// Seitenleiste und Player bleiben still; auch der Coverflug aus morph.js läuft für diese Seiten nicht.
// Bewegt werden nur transform und opacity: Das läuft weiter, auch wenn der Aufbau am Handy 100 ms rechnet. Wer scrollt,
// beendet den Flug. Aussehen: platte.css.

const OPEN_MS = 360;
const HOME_MS = 280;
const CURVE = EASE.out;
// Nach dieser Zeit verdeckt die Fläche die alte Seite (sie wächst OVER über den Rand hinaus)
const COVERED_MS = 180;
const OVER = 0.16;
const APPEAR_MS = 240;
// So lange darf die Seite auf sich warten lassen, danach geht es ohne Flug weiter
const WAIT_PAGE_MS = 900;
// So lange bleibt das Doppel über dem Kopf stehen, bis das große Bild da ist. Ging es früher, war dort im langsamen Netz ein
// leeres Feld. Wer scrollt, zurückgeht oder den Bereich wechselt, beendet es sofort (begin, land)
const WAIT_IMAGE_MS = 8000;
// So lange wartet der Start auf die Coverfarbe (meist schon gemessen); danach ist die Fläche grau
const WAIT_COLOR_MS = 50;
const ART = ':is(.cover, .mix-art, .liked-art)';
const TYPES = new Set(['album', 'playlist', 'favorites', 'spotify-album', 'spotify-playlist', 'spotify-liked']);
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const phone = window.matchMedia('(max-width: 760px)');
const handheld = () => phone.matches || document.documentElement.classList.contains('touch');

export const blendsOpen = (view) => TYPES.has(view?.type) && !handheld();
export const fliesOpen = (view) => TYPES.has(view?.type) && handheld() && !calm.matches && typeof Element.prototype.animate === 'function';

// Nicht jeder Aufrufer reicht das Cover mit (Seitenleiste, Bibliothek): Dann zählt das Bild im zuletzt gedrückten Knopf
let press = { node: null, at: 0 };
window.addEventListener('pointerdown', (e) => (press = { node: e.target, at: performance.now() }), { capture: true, passive: true });
const pressedArt = () => (performance.now() - press.at < 1500 ? press.node?.closest?.('button, a, li')?.querySelector(ART) : null) || null;

const onScreen = (r) => r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
const pageOf = () => document.querySelector(".music > [class^='view-']");
const headArt = () => pageOf()?.querySelector(`.detail > ${ART}`) || null;
const make = (className, ...children) => {
  const node = document.createElement('div');
  node.className = className;
  node.append(...children);
  return node;
};

// Was auf der Hülle zu sehen ist: ein Bild, das Mosaik einer Playlist oder die Fläche mit Zeichen (Favoriten)
function sleeveOf(source) {
  const images = source.matches('img') ? [source] : [...source.querySelectorAll('img')].slice(0, 4);
  const ready = images.filter((image) => image.currentSrc);
  const sleeve = make('platte-huelle');
  if (!ready.length) {
    sleeve.style.background = getComputedStyle(source).background;
    const sign = source.querySelector('svg')?.cloneNode(true);
    if (sign) sleeve.append(sign);
    return sleeve;
  }
  sleeve.classList.toggle('vier', ready.length >= 4);
  for (const image of ready.length >= 4 ? ready : ready.slice(0, 1)) sleeve.append(Object.assign(new Image(), { src: image.currentSrc, alt: '' }));
  return sleeve;
}

// Von from nach to, gemessen am Kasten box, in dem das Element liegt (Ursprung oben links)
const at = (rect, box) => `translate3d(${rect.left - box.left}px, ${rect.top - box.top}px, 0) scale(${rect.width / box.width}, ${rect.height / box.height})`;
const rectOf = ({ left, top, width, height }) => ({ left, top, width, height });

// Das Doppel des Covers
function build(source) {
  const sleeve = sleeveOf(source);
  const root = make('platte', sleeve);
  root.style.setProperty('--ecke', getComputedStyle(source).borderRadius);
  root.setAttribute('aria-hidden', 'true');
  return root;
}
function glide(ghost, from, box, ms) {
  Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  return ghost.animate([{ transform: at(from, box) }, { transform: 'none' }], { duration: ms, easing: CURVE, fill: 'both' });
}

// Die Fläche in der Coverfarbe. Sie liegt im Seitenbereich, damit Leiste und Player darüber bleiben, und fängt beim
// Öffnen Tipper ab, bis die neue Seite steht (platte.css)
function cloth(view, source) {
  // Ohne eigenes Bild zählt bei Playlists das Mosaik, wie im Kopf der Seite
  const imageId = view?.imageId || (view?.type === 'playlist' && knownArt(view.id)?.length ? knownArt(view.id) : null);
  const wrap = document.querySelector('.music')?.closest('.page-wrap');
  if (!wrap) return null;
  const stage = rectOf(wrap.getBoundingClientRect());
  const sheet = make('platte-flaeche');
  if (!imageId) sheet.style.background = getComputedStyle(source).background;
  const layer = make('platte-farbe', sheet);
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, { left: `${stage.left}px`, top: `${stage.top}px`, width: `${stage.width}px`, height: `${stage.height}px` });
  const full = { left: stage.left - stage.width * OVER, top: stage.top - stage.height * OVER, width: stage.width * (1 + 2 * OVER), height: stage.height * (1 + 2 * OVER) };
  // Rechnet nebenbei das weiche Farbfeld im Kopf fertig, sonst blendete es erst nach der Landung auf
  // Nur die Albumseite hat das Farbfeld; Playlists tragen die gemessene Farbe selbst (tint.js)
  const color = !imageId ? null : view.type === 'album' ? fieldTone(imageId) : measureCover(imageId).then((found) => found?.color);
  const tone = Promise.race([color?.catch(() => null), new Promise((r) => setTimeout(r, WAIT_COLOR_MS))]).then((found) => {
    if (found) sheet.style.backgroundColor = found;
  });
  return {
    tone,
    show: () => wrap.append(layer),
    grow: (from) => sheet.animate([{ transform: at(from, stage) }, { transform: at(full, stage) }], { duration: OPEN_MS, easing: CURVE, fill: 'both' }),
    shrink: (to) => {
      layer.style.pointerEvents = 'none';
      sheet.animate([{ transform: 'none' }, { transform: at(to, stage) }], { duration: HOME_MS, easing: CURVE, fill: 'both' });
      layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: HOME_MS, easing: 'linear', fill: 'both' });
    },
    // Gibt den Blick auf die Seite frei, fertig mit der Landung des Covers
    open: (ms) => {
      layer.style.pointerEvents = 'none';
      const gone = () => layer.remove();
      layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'linear', fill: 'both' }).finished.then(gone, gone);
    },
    remove: () => layer.remove(),
  };
}

// Wo das Cover im Kopf landet, steht erst mit der Seite fest. Damit alles gemeinsam losläuft, zählt der Platz vom letzten
// Mal (je Art und Breite), beim ersten Mal das übliche Maß am Handy; liegt er anders, lenkt openFlight unterwegs nach
const heads = new Map();
const headKey = (view) => `${view.type} ${window.innerWidth}`;
function expected(view) {
  const width = Math.min(256, window.innerWidth * 0.66);
  return heads.get(headKey(view)) || { left: (window.innerWidth - width) / 2, top: 76, width, height: width };
}

let running = null;
export const stopFlight = () => running?.();

// Wartet, bis die Seite ihr Cover zeigt (Playlists laden kurz nach); null nach Ablauf
function whenHead(alive) {
  const end = performance.now() + WAIT_PAGE_MS;
  return new Promise((resolve) => {
    const look = () => {
      if (!alive()) return resolve(null);
      const art = headArt();
      if (art && art.getBoundingClientRect().width) return resolve(art);
      if (performance.now() > end) return resolve(null);
      requestAnimationFrame(look);
    };
    look();
  });
}

const imagesReady = (target) => {
  const images = target.matches('img') ? [target] : [...target.querySelectorAll('img')];
  return Promise.race([Promise.all(images.map((image) => (image.complete ? null : image.decode().catch(() => {})))), new Promise((r) => setTimeout(r, WAIT_IMAGE_MS))]);
};

// Ein Lauf zur Zeit: Der nächste Klick, Scrollen oder eine neue Fenstergröße räumt den alten sofort weg
function begin() {
  stopFlight();
  const state = { alive: true, cleanup: [] };
  const stop = () => {
    if (!state.alive) return;
    state.alive = false;
    if (running === stop) running = null;
    for (const kind of ['wheel', 'touchmove', 'resize']) window.removeEventListener(kind, stop, { capture: true });
    for (const tidy of state.cleanup) tidy();
  };
  running = stop;
  for (const kind of ['wheel', 'touchmove', 'resize']) window.addEventListener(kind, stop, { capture: true, passive: true });
  return { alive: () => state.alive, onStop: (tidy) => state.cleanup.push(tidy), stop };
}

// Text, Knöpfe und Liste der neuen Seite kommen als ein Stück mit der Fläche hoch
function appear(page) {
  for (const part of page.querySelectorAll('.detail.dd-head > div, .tracks')) part.animate([{ opacity: 0, translate: '0 28px' }, {}], { duration: APPEAR_MS, easing: CURVE });
}

// Das Bild unter dem Doppel steht sofort ganz da: Sein eigenes Einblenden (Cover.jsx, ListArt) wäre ein kurzes Dunkelwerden
async function settleImages(target) {
  await imagesReady(target);
  // Erst nach dem nächsten Bild ist data-wait ab und das Einblenden begonnen
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const animation of target.getAnimations({ subtree: true })) if (animation instanceof CSSTransition) animation.finish();
}

async function land(run, moving, ghost, target) {
  // Verschwindet das Cover unterwegs (Album lädt nicht, Fehlermeldung), fliegt auch das Doppel nicht weiter
  const watch = () => {
    if (!run.alive()) return;
    if (target.isConnected) requestAnimationFrame(watch);
    else run.stop();
  };
  watch();
  await moving.finished.catch(() => {});
  if (!run.alive()) return;
  await settleImages(target);
  if (!run.alive()) return;
  target.style.visibility = '';
  // Das echte Cover steht jetzt darunter; das Doppel tritt kurz zurück
  await ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, fill: 'both' }).finished.catch(() => {});
  run.stop();
}

export function openFlight(update, view, given) {
  const source = given || pressedArt();
  const rect = source?.getBoundingClientRect();
  const run = begin();
  // Ohne Karte (Link, Menü) gibt es nichts, das wachsen könnte: Die Seite blendet ein wie jede andere
  if (!rect || !onScreen(rect)) {
    flushSync(update);
    run.stop();
    return;
  }
  const from = rectOf(rect);
  const ghost = build(source);
  const sheet = cloth(view, source);

  // Die neue Seite kommt genau einmal: unter der Fläche, oder sofort, wenn vorher etwas den Lauf beendet
  let shown = false;
  const show = (ms) => {
    if (shown) return;
    shown = true;
    source.style.visibility = '';
    flushSync(update);
    const page = pageOf();
    if (page) {
      page.dataset.auftritt = '';
      appear(page);
    }
    sheet?.open(ms);
  };
  let hidden = null;
  run.onStop(() => {
    ghost.remove();
    if (hidden) hidden.style.visibility = '';
    show(120);
  });

  const go = async () => {
    await sheet?.tone;
    if (!run.alive()) return;
    let box = expected(view);
    const end = performance.now() + OPEN_MS;
    let moving = glide(ghost, from, box, OPEN_MS);
    sheet?.show();
    sheet?.grow(from);
    document.body.append(ghost);
    source.style.visibility = 'hidden';
    await new Promise((r) => setTimeout(r, COVERED_MS));
    if (!run.alive()) return;
    show(Math.max(120, end - performance.now()));
    const target = await whenHead(run.alive);
    if (!run.alive()) return;
    if (!target) {
      run.stop();
      return;
    }
    const real = rectOf(target.getBoundingClientRect());
    heads.set(headKey(view), real);
    hidden = target;
    target.style.visibility = 'hidden';
    if (['left', 'top', 'width', 'height'].some((side) => Math.abs(real[side] - box[side]) > 1)) {
      const now = rectOf(ghost.getBoundingClientRect());
      moving.cancel();
      box = real;
      moving = glide(ghost, now, box, Math.max(160, end - performance.now()));
    }
    ghost.style.setProperty('--ecke', getComputedStyle(target).borderRadius);
    land(run, moving, ghost, target);
  };
  go();
}

// origin(): das Cover auf der Karte, von der man kam; view: die Seite, die sich schließt
export function closeFlight(update, origin, view) {
  const head = headArt();
  const from = head && rectOf(head.getBoundingClientRect());
  const run = begin();
  // Das Doppel vor dem Wechsel bauen, danach ist das Cover im Kopf weg
  const ghost = head && onScreen(head.getBoundingClientRect()) ? build(head) : null;
  const sheet = ghost && cloth(view, head);
  if (sheet) {
    run.onStop(sheet.remove);
    sheet.show();
  }
  flushSync(update);
  const target = origin?.();
  if (!ghost || !target?.isConnected || !onScreen(target.getBoundingClientRect())) {
    run.stop();
    return;
  }
  const box = rectOf(target.getBoundingClientRect());
  target.style.visibility = 'hidden';
  run.onStop(() => {
    ghost.remove();
    target.style.visibility = '';
  });
  document.body.append(ghost);
  sheet?.shrink(box);
  land(run, glide(ghost, from, box, HOME_MS), ghost, target);
}

// Heimflug nach dem Zurückwischen (backMotion.js): Die Seite selbst schrumpft dort auf die Karte zu, hier fliegt nur das
// Cover, von da, wo der Finger es gelassen hat. null, wenn Cover oder Karte nicht zu sehen sind
export function flyHome(card) {
  const head = document.querySelector(`.back-page .detail > ${ART}`);
  if (!head || !card.isConnected || !onScreen(head.getBoundingClientRect()) || !onScreen(card.getBoundingClientRect())) return null;
  const from = rectOf(head.getBoundingClientRect());
  const to = rectOf(card.getBoundingClientRect());
  const run = begin();
  const ghost = build(head);
  head.style.visibility = 'hidden';
  card.style.visibility = 'hidden';
  run.onStop(() => {
    ghost.remove();
    head.style.visibility = '';
    card.style.visibility = '';
  });
  document.body.append(ghost);
  const moving = glide(ghost, from, to, HOME_MS);
  return { from, to, ms: HOME_MS, easing: CURVE, land: () => land(run, moving, ghost, card) };
}

// PC: nur ein kurzer weicher Wechsel. Der Inhalt beginnt halb sichtbar statt schwarz, sonst zuckte die Seite dunkel.
// Beim Öffnen (imageId) wartet er kurz auf die Coverfarbe, damit der Kopf nicht erst grau und dann farbig erscheint
export function blend(update, imageId) {
  const run = begin();
  run.onStop(() => {
    flushSync(update);
    if (calm.matches) return;
    const shown = [...document.querySelectorAll(".music > [class^='view-'], .music .pane:not([hidden])")].filter((e) => e.offsetParent);
    for (const element of shown) {
      for (const old of element.getAnimations()) old.cancel();
      element.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 140, easing: CURVE });
    }
  });
  if (!imageId) {
    run.stop();
    return;
  }
  Promise.race([measureCover(imageId), new Promise((r) => setTimeout(r, 80))]).then(run.stop, run.stop);
}
