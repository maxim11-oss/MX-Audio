import { useEffect, useRef, useState } from 'react';
import { calm } from './util.js';

// "Lebendiger Player" am Handy: Der Hintergrund des großen Players ist ein langsam drehendes Farbfeld aus der
// Coverfarbe, und Cover und Farbfeld gehen mit dem Bass mit. Abschaltbar unter Einstellungen → Darstellung.
// Styles: player-phone.css (Farbfeld, .np-aura), player.css (Ebenen)

const KEY = 'musikapp.livePlayer';

export function liveOn() {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setLive(on) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
  window.dispatchEvent(new CustomEvent('app:live-player', { detail: on }));
}

export function useLive() {
  const [on, setOn] = useState(liveOn);
  useEffect(() => {
    const changed = (event) => setOn(event.detail);
    window.addEventListener('app:live-player', changed);
    return () => window.removeEventListener('app:live-player', changed);
  }, []);
  return on;
}

// Schreibt den Bass-Ausschlag (0 bis 1) als --beat an die übergebenen Elemente. 15 bis 30 Mal pro Sekunde, und nur
// an diese Elemente statt an den ganzen Player: Eine geerbte Variable weiter oben ließe bei jedem Bild alle
// Kinder neu berechnen.
// every: eigener Takt in ms, wenn die Bewegung träge ist und CSS dazwischen überblendet (Licht hinter der App)
export function usePulse(analyser, active, targets, every = 0) {
  useEffect(() => {
    const write = (value) => {
      for (const target of targets) target.current?.style.setProperty('--beat', value);
    };
    if (!active || calm()) {
      write('0');
      return undefined;
    }
    let frame;
    let timer;
    let data = null;
    let average = 0;
    let level = 0;
    let shown = -1;
    // Am Handy etwa 15 Schritte pro Sekunde (weniger Neuzeichnen im Android-WebView), am Tablet 20, sonst 30
    const phone = window.matchMedia('(max-width: 760px)').matches;
    const gap = every || (phone ? 66 : document.documentElement.classList.contains('touch') ? 50 : 32);
    // Die Glättung unten ist auf 50 ms je Schritt abgestimmt; bei längeren Schritten pro Schritt mehr nachziehen,
    // damit der Schein zeitlich gleich schnell anspringt und abklingt
    const smooth = (factor) => (phone || every ? 1 - (1 - factor) ** (gap / 50) : factor);
    // Erst warten, dann genau ein Bild anfordern: Wer jedes Bild anfordert und die meisten verwirft, hält den
    // Hauptthread trotzdem 60 Mal pro Sekunde wach. Etwas früher wecken, das Bild selbst kommt erst danach.
    const plan = () => {
      timer = setTimeout(() => {
        frame = requestAnimationFrame(draw);
      }, gap - 12);
    };
    const draw = () => {
      plan();
      // Liegt ein Menü-Blatt darüber, ruht der Puls: Neuzeichnen unter der Abdunkelung ließ das Android-WebView flackern
      if (document.documentElement.classList.contains('sheet-open')) return;
      const node = analyser.current;
      if (!node) return;
      if (!data) data = new Uint8Array(node.frequencyBinCount);
      node.getByteFrequencyData(data);
      // Die untersten Bänder (bis etwa 350 Hz): Bassdrum und Bass
      const energy = (data[0] * 2 + data[1]) / 765;
      // Gemessen wird der Ausschlag über dem Mittel der letzten Sekunden. So pumpt auch ein Titel sichtbar,
      // dessen Bass durchgehend laut ist, und ein leiser Titel zappelt nicht.
      average += (energy - average) * smooth(0.03);
      const hit = Math.min(1, Math.max(0, (energy - average) * 5));
      const target = Math.min(1, energy * 0.3 + hit * 0.7);
      level += (target - level) * smooth(target > level ? 0.6 : 0.14);
      const rounded = Math.round(level * 50) / 50;
      if (rounded !== shown) {
        shown = rounded;
        write(String(rounded));
      }
    };
    plan();
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      write('0');
    };
  }, [analyser, active]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Farbton, Sättigung und Helligkeit der Coverfarbe, wie player.jsx sie am Wurzelelement ablegt ("hsl(210 60% 58%)")
function coverColor() {
  const text = getComputedStyle(document.documentElement).getPropertyValue('--cover-ambient');
  const match = /hsl\(\s*([\d.]+)[,\s]+([\d.]+)%/.exec(text);
  const tone = Number(getComputedStyle(document.documentElement).getPropertyValue('--cover-sat'));
  // Ohne Coverfarbe (kein Cover oder in den Einstellungen aus) bleibt das Feld grau
  if (!match) return { hue: 0, sat: 0 };
  // --cover-sat ist 0 bei grauen Covern und 1 bei farbigen
  return { hue: Number(match[1]), sat: Math.round(Math.min(70, Number(match[2])) * (Number.isFinite(tone) ? tone : 1)) };
}

const SIZE = 64;
// Vier Felder von links oben nach rechts unten: Verschiebung des Farbtons (klein, sonst passt es nicht mehr zum Cover) und
// Helligkeit. Dunkel genug für weiße Schrift.
const FIELDS = [
  [0, 38],
  [5, 26],
  [-5, 33],
  [0, 20],
];

function paint(ctx, { hue, sat }) {
  // Schräger Verlauf: Ein Farbkegel zeigte stehend einen harten Mittelpunkt und eine dunkle Naht
  const gradient = ctx.createLinearGradient(0, 0, SIZE, SIZE * 0.6);
  FIELDS.forEach(([shift, light], i) => gradient.addColorStop(i / (FIELDS.length - 1), `hsl(${(hue + shift + 360) % 360} ${sat}% ${light}%)`));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, SIZE, SIZE);
}

// Das Farbfeld: eine Leinwand mit 64 × 64 Pixeln, vom Browser auf Playergröße gestreckt. Das Strecken macht
// die Übergänge weich und kostet nichts; neu gezeichnet wird nur beim Farbwechsel.
export function Aura({ innerRef, playing }) {
  const canvas = useRef(null);
  useEffect(() => {
    const ctx = canvas.current.getContext('2d');
    let current = coverColor();
    let frame;
    paint(ctx, current);
    // Neuer Titel, neue Farbe: in gut einer halben Sekunde hinüberblenden statt umspringen
    const follow = () => {
      const goal = coverColor();
      if (goal.hue === current.hue && goal.sat === current.sat) return;
      cancelAnimationFrame(frame);
      if (calm()) {
        current = goal;
        paint(ctx, current);
        return;
      }
      const from = current;
      // Auf dem kürzeren Weg um den Farbkreis
      const turn = ((goal.hue - from.hue + 540) % 360) - 180;
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 650);
        const eased = t * (2 - t);
        current = { hue: (from.hue + turn * eased + 360) % 360, sat: from.sat + (goal.sat - from.sat) * eased };
        paint(ctx, current);
        if (t < 1) frame = requestAnimationFrame(step);
        else current = goal;
      };
      frame = requestAnimationFrame(step);
    };
    const watch = new MutationObserver(follow);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <div ref={innerRef} className={playing ? 'np-aura playing' : 'np-aura'} aria-hidden="true">
      <canvas ref={canvas} width={SIZE} height={SIZE} />
    </div>
  );
}
