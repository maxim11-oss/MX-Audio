// Songtext am Handy öffnen (Entwurf: GPT 6.3 Astra, 23.12.2026). Die Zeile bleibt, der Raum wechselt: Die laufende Zeile
// wächst von ihrem Platz über dem Titel an ihre große Stelle, die übrigen öffnen sich von ihr aus nach oben und unten, je
// weiter weg, desto später. Im Vollbild zieht sich dabei das große Cover in den Kopf zurück.
//
// Bewegt werden nur translate, scale, transform und opacity. Das transform der Seite selbst gehört swipe.js: Man kann sie
// jederzeit greifen und wegziehen. Kein Endwert bei opacity: Jede Zeile landet auf der Deckkraft ihrer Stufe.
import { EASE } from '../motion.js';
import { calm } from '../util.js';

const FLIGHT = 480;
const cx = (r) => r.left + r.width / 2;
const cy = (r) => r.top + r.height / 2;

// Der Text selbst, nicht der Knopf darum (der ist so breit wie das Feld)
function textBox(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const { left, top, width, height } = range.getBoundingClientRect();
  return { left, top, width, height, fontSize: parseFloat(getComputedStyle(el).fontSize) };
}

// Wo gerade alles steht, vor dem Umschalten gemessen
export function measureLyrics(player) {
  const line = player?.querySelector('.np-inline-lyrics .ly-line[data-tone="now"]:not(.ly-pause), .np-live-line.in');
  const cover = player?.querySelector('.np-cover .np-slot.now .cover');
  return { line: line ? textBox(line) : null, cover: cover?.getBoundingClientRect() || null };
}

// Bringt eine Zeile von der gemessenen Stelle und Schriftgröße (from) an ihren Platz
function fly(el, from, duration) {
  const text = textBox(el);
  if (!from?.width || !text.width) return null;
  const box = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const [ox, oy] = style.transformOrigin.split(' ').map(parseFloat);
  const s = from.fontSize / text.fontSize;
  const x = cx(from) - cx(text) + (1 - s) * (cx(text) - box.left - ox);
  const y = cy(from) - cy(text) + (1 - s) * (cy(text) - box.top - oy);
  return [el, [{ translate: `${x}px ${y}px`, scale: String(s) }, { translate: '0px 0px', scale: '1' }], { duration, easing: EASE.out }];
}

const play = (jobs) => {
  const running = jobs.filter(Boolean).map(([el, frames, options]) => el.animate(frames, { fill: 'backwards', ...options }));
  return () => running.forEach((animation) => animation.cancel());
};

// root: Seite im Vollbild oder das Feld unter dem kleinen Cover. from: measureLyrics() von davor. Liefert das Aufräumen.
export function openLyrics(root, from) {
  if (!root || !from || calm()) return () => {};
  const find = (selector) => root.querySelector(selector);
  const jobs = [];
  if (root.matches('.np-side')) {
    // Nur der Grund blendet ein, nicht die Seite: Cover und Zeile sind vom ersten Bild an ganz da. Ihre Vorbilder im Player
    // treten so lange zurück, sonst stünden beide doppelt
    jobs.push([root, [{ backgroundColor: 'transparent' }, {}], { duration: 170, easing: 'linear' }]);
    const player = root.closest('.np');
    for (const old of player.querySelectorAll('.np-cover, .np-live, .np-inline-lyrics')) jobs.push([old, [{ opacity: 0 }, { opacity: 0 }], { duration: FLIGHT }]);
    for (const part of root.querySelectorAll('.lyrics-grip, .np-sheet-head > .icon-btn')) jobs.push([part, [{ opacity: 0 }, {}], { duration: 240, delay: 150, easing: EASE.out }]);
    const cover = find('.np-sheet-head .cover');
    const to = cover?.getBoundingClientRect();
    if (to?.width && from.cover?.width) {
      const s = from.cover.width / to.width;
      const radius = parseFloat(getComputedStyle(cover).borderRadius) || 0;
      jobs.push([
        cover,
        [
          { transform: `translate3d(${cx(from.cover) - cx(to)}px, ${cy(from.cover) - cy(to)}px, 0) scale(${s})`, borderRadius: `${radius / s}px` },
          { transform: 'none', borderRadius: `${radius}px` },
        ],
        { duration: FLIGHT, easing: EASE.out },
      ]);
    }
    jobs.push([find('.np-sheet-head p'), [{ opacity: 0, translate: '-10px 0' }, { translate: '0 0' }], { duration: 240, delay: 230, easing: EASE.out }]);
    jobs.push([find('.np-sheet-foot'), [{ opacity: 0, translate: '0 18px' }, { translate: '0 0' }], { duration: 260, delay: 140, easing: EASE.out }]);
  }
  const field = find('.np-lyrics.timed');
  if (field) {
    const area = field.getBoundingClientRect();
    const lines = [...field.querySelectorAll('.ly-line')];
    const active = lines.findIndex((line) => line.dataset.tone === 'now');
    lines.forEach((line, i) => {
      const box = line.getBoundingClientRect();
      if (box.bottom <= area.top || box.top >= area.bottom) return;
      const flight = i === active && !line.matches('.ly-pause') && fly(line, from.line, FLIGHT);
      if (flight) {
        jobs.push(flight);
        return;
      }
      const away = active < 0 ? i : Math.abs(i - active);
      // Zur laufenden Zeile hin versetzt: Der Text faltet sich von ihr aus auf
      const shift = active < 0 ? 14 : Math.sign(active - i) * Math.min(34, 14 + away * 5);
      jobs.push([line, [{ opacity: 0, translate: `0 ${shift}px` }, { translate: '0 0' }], { duration: 280, delay: 170 + 26 * Math.min(away, 6), easing: EASE.out }]);
    });
  } else {
    jobs.push([find('.np-lyrics, .ly-wait, .ly-none'), [{ opacity: 0, translate: '0 12px' }, { translate: '0 0' }], { duration: 260, delay: 65, easing: EASE.out }]);
  }
  return play(jobs.filter((job) => job?.[0]));
}

// Zurück zum großen Cover: Die laufende Zeile schrumpft an ihren Platz über dem Titel
export function closeLyrics(player, from) {
  const line = !calm() && from?.line && player?.querySelector('.np-live-line.in');
  if (!line) return () => {};
  line.getAnimations().forEach((animation) => animation.cancel());
  return play([fly(line, from.line, 380)]);
}
