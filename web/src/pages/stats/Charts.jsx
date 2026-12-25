import { useEffect, useMemo, useRef, useState } from 'react';
import { keep, playsText, span } from '../../format.js';
import { WEEKDAYS, WEEKDAYS_LONG, number, dayLabel } from './common.js';
import { timeline } from './statsMath.js';
import { axisMarks, scaleOf } from './scale.js';

// Das Diagramm baut sich auf, wenn man bei ihm ankommt, nicht schon außerhalb des Bildes. Danach steht es still.
function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return undefined;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.25 });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return [ref, seen];
}

// Der genaue Wert groß, darunter wozu er gehört. Immer zwei Zeilen, damit beim Wischen nichts springt
function Readout({ value, children }) {
  return (
    <p className="stat-readout sx-readout" aria-live="polite">
      <strong>{value}</strong>
      <span>{children}</span>
    </p>
  );
}

// Säulen für die Hörzeit. Die Zeile darüber nennt den Wert unter dem Mauszeiger oder dem Tastaturfokus.
export function TimeChart({ stats }) {
  const { unit, bars } = useMemo(() => timeline(stats), [stats]);
  const [active, setActive] = useState(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...bars.map((b) => b.seconds));
  const best = bars.reduce((a, b) => (b.seconds > a.seconds ? b : a), bars[0]);
  const shown = active ?? best;
  const { top, lines } = useMemo(() => scaleOf(max), [max]);
  const marks = useMemo(() => axisMarks(bars), [bars]);
  const [box, seen] = useSeen();
  // Auf dem Handy sind die Säulen nur ein paar Pixel breit: Finger und Stift wählen den Tag unter sich,
  // egal wo sie die Fläche berühren oder hinwischen
  const scrub = (e) => {
    if (e.pointerType === 'mouse') return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.floor(((e.clientX - box.left) / box.width) * bars.length);
    setActive(bars[Math.max(0, Math.min(bars.length - 1, at))]);
  };

  return (
    <section className="stat-block">
      <header>
        <h2 className="section-title">Hörzeit pro {unit}</h2>
        <button className="ghost" onClick={() => setTable(!table)} aria-pressed={table}>
          {table ? 'Als Diagramm' : 'Als Tabelle'}
        </button>
      </header>
      {table ? (
        <div className="stat-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{unit}</th>
                <th scope="col">Hörzeit</th>
                <th scope="col">Wiedergaben</th>
              </tr>
            </thead>
            <tbody>
              {bars.filter((b) => !b.later).reverse().map((b) => (
                <tr key={b.date}>
                  <th scope="row">{b.label}</th>
                  <td>{span(b.seconds)}</td>
                  <td>{number.format(b.plays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <Readout value={keep(span(shown.seconds))}>
            {!active && 'Am meisten: '}
            {shown.label} · {playsText(shown.plays)}
          </Readout>
          <div ref={box} className={`sx-chart${seen ? ' seen' : ''}`}>
            {best.seconds > 0 && lines.map((line) => (
              <span key={line.label} className="sx-line" style={{ '--at': line.at }} aria-hidden="true">
                <small>{line.label}</small>
              </span>
            ))}
            <div className={`bars${bars.length <= 7 ? ' week' : ''}`} onMouseLeave={() => setActive(null)} onPointerDown={scrub} onPointerMove={scrub}>
              {bars.map((b, i) => (
                <button
                  key={b.date}
                  className={[b === shown && 'on', b.later && 'later', !b.seconds && 'empty'].filter(Boolean).join(' ')}
                  onMouseEnter={() => setActive(b)}
                  onFocus={() => setActive(b)}
                  onBlur={() => setActive(null)}
                  aria-label={`${b.label}: ${span(b.seconds)}, ${playsText(b.plays)}`}
                >
                  <i style={{ height: `${(b.seconds / top) * 100}%`, '--n': i / bars.length }} />
                </button>
              ))}
            </div>
            {/* Eine Woche: jede Säule mit ihrem Tag darunter, wie Spotifys Wochenübersicht. Sonst Marken an ihrer Säule */}
            {bars.length <= 7 ? (
              <p className="bars-axis bars-days" aria-hidden="true">
                {bars.map((b) => (
                  <span key={b.date} className={b === shown ? 'on' : undefined}>
                    {dayLabel(b.date, { weekday: 'short' }).replace('.', '')}
                  </span>
                ))}
              </p>
            ) : (
              <p className="bars-axis sx-marks" aria-hidden="true">
                {marks.map((m) => (
                  <span key={m.i} className={m.minor ? 'minor' : undefined} style={{ left: `${(m.i / bars.length) * 100}%` }}>
                    {m.label}
                  </span>
                ))}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// Wochentag gegen Uhrzeit: je heller das Feld, desto mehr Hörzeit
export function Heatmap({ stats }) {
  const [active, setActive] = useState(null);
  const { grid, max, peak } = useMemo(() => {
    const cells = Array.from({ length: 7 }, () => new Array(24).fill(0));
    let top = { seconds: 0, row: 0, hour: 0 };
    for (const { weekday, hour, seconds } of stats.heat) {
      const row = (weekday + 6) % 7; // Jellyfin zählt ab Sonntag, die Woche hier beginnt am Montag
      cells[row][hour] = seconds;
      if (seconds > top.seconds) top = { seconds, row, hour };
    }
    return { grid: cells, max: Math.max(1, top.seconds), peak: top };
  }, [stats]);
  const shown = active ?? peak;
  const [box, seen] = useSeen();
  // Finger und Stift: das Feld unter der Spitze, auch beim Wischen (die Felder sind am Handy zu klein zum Treffen)
  const scrub = (e) => {
    if (e.pointerType === 'mouse') return;
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.dataset?.cell;
    if (!cell) return;
    const [row, hour] = cell.split('-').map(Number);
    setActive({ row, hour, seconds: grid[row][hour] });
  };

  return (
    <section className="stat-block">
      <header>
        <h2 className="section-title">Wann du hörst</h2>
      </header>
      <Readout value={keep(span(shown.seconds))}>
        {!active && 'Am meisten: '}
        {WEEKDAYS_LONG[shown.row]}, {shown.hour}–{shown.hour + 1} Uhr
      </Readout>
      <div ref={box} className={`heat${seen ? ' seen' : ''}`} onMouseLeave={() => setActive(null)} onPointerDown={scrub} onPointerMove={scrub} role="img" aria-label={`Hörzeit nach Wochentag und Uhrzeit. Am meisten: ${WEEKDAYS_LONG[peak.row]} zwischen ${peak.hour} und ${peak.hour + 1} Uhr, ${span(peak.seconds)}.`}>
        {grid.map((row, r) => (
          <div key={r} className="heat-row" style={{ '--n': r / 7 }}>
            <span className="heat-day">{WEEKDAYS[r]}</span>
            {row.map((seconds, hour) => (
              <i
                key={hour}
                data-cell={`${r}-${hour}`}
                className={shown.row === r && shown.hour === hour ? 'on' : ''}
                style={{ '--level': seconds ? 0.22 + 0.78 * Math.sqrt(seconds / max) : 0 }}
                onMouseEnter={() => setActive({ row: r, hour, seconds })}
              />
            ))}
          </div>
        ))}
        <div className="heat-row heat-hours" aria-hidden="true">
          <span className="heat-day" />
          {[0, 6, 12, 18].map((hour) => (
            <span key={hour} style={{ gridColumn: `${hour + 2} / span 6` }}>
              {hour} Uhr
            </span>
          ))}
        </div>
      </div>
      <p className="heat-legend" aria-hidden="true">
        wenig
        {[0, 0.25, 0.5, 0.75, 1].map((level) => (
          <i key={level} style={{ '--level': level ? 0.22 + 0.78 * level : 0 }} />
        ))}
        viel
      </p>
    </section>
  );
}
