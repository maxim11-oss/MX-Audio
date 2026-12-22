import { useEffect, useRef } from 'react';
import { usePlayerValue } from '../player.jsx';
import { calm } from '../util.js';

const BARS = 48;

function drawBars(canvas, ctx, levels, color) {
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = color;
  const step = width / (BARS * 2);
  const bar = Math.max(2, step * 0.56);
  for (let i = 0; i < BARS; i++) {
    const h = Math.max(bar, levels[i] * height * 0.95);
    ctx.globalAlpha = 0.35 + levels[i] * 0.65;
    for (const x of [width / 2 + i * step, width / 2 - (i + 1) * step]) {
      ctx.beginPath();
      ctx.roundRect(x + (step - bar) / 2, (height - h) / 2, bar, h, bar / 2);
      ctx.fill();
    }
  }
}

// Frequenzbalken, gespiegelt um die Mitte. Tiefe Töne liegen innen.
export function Visualizer() {
  // Nur, was die Balken brauchen: Lautstärke oder Warteschlange zeichnen hier nichts neu
  const analyser = usePlayerValue((p) => p.analyser);
  const playing = usePlayerValue((p) => p.playing);
  const trackId = usePlayerValue((p) => p.track?.id);
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const levels = new Float32Array(BARS);
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * ratio;
      canvas.height = canvas.clientHeight * ratio;
    };
    fit();

    // Wer weniger Bewegung möchte, bekommt ein ruhiges Standbild statt tanzender Balken
    if (calm()) {
      for (let i = 0; i < BARS; i++) levels[i] = playing ? 0.5 * Math.exp(-i / 22) + 0.06 : 0;
      drawBars(canvas, ctx, levels, getComputedStyle(canvas).color);
      return undefined;
    }

    let data = null;
    let frame;
    let tick = 0;
    let color = getComputedStyle(canvas).color;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      // Die Farbe wandert beim Titelwechsel langsam mit – dafür reicht ein Blick alle halbe Sekunde
      if (tick++ % 30 === 0) {
        color = getComputedStyle(canvas).color;
        if (canvas.width !== Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))) fit();
      }
      const node = analyser.current;
      if (node && !data) data = new Uint8Array(node.frequencyBinCount);
      if (node && playing) node.getByteFrequencyData(data);
      let moving = false;
      for (let i = 0; i < BARS; i++) {
        // Tiefe Töne liegen dicht beieinander: nach außen hin größere Schritte, ganz oben ist fast nichts mehr
        const target = node && playing ? data[Math.floor(Math.pow(i / BARS, 1.6) * data.length * 0.7)] / 255 : 0;
        levels[i] += (target - levels[i]) * (target > levels[i] ? 0.5 : 0.12);
        if (levels[i] > 0.004) moving = true;
      }
      drawBars(canvas, ctx, levels, color);
      // Pausiert und ausgeklungen: nichts mehr zu zeichnen
      if (!playing && !moving) cancelAnimationFrame(frame);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser, playing, trackId]);

  return <canvas ref={canvasRef} className="np-visualizer" aria-hidden="true" />;
}
