import { useMemo, useState } from 'react';
import { keep, playsText, span } from '../../format.js';
import { WEEKDAYS, WEEKDAYS_LONG, number, dayLabel } from './common.js';
import { timeline } from './statsMath.js';

// Säulen für die Hörzeit. Die Zeile darüber nennt den Wert unter dem Mauszeiger oder dem Tastaturfokus.
export function TimeChart({ stats }) {
  const { unit, bars, whole } = useMemo(() => timeline(stats), [stats]);
  const [active, setActive] = useState(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...bars.map((b) => b.seconds));
  const best = bars.reduce((a, b) => (b.seconds > a.seconds ? b : a), bars[0]);
  const shown = active ?? best;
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
          <p className="stat-readout" aria-live="polite">
            <strong>{shown.label}</strong> {keep(span(shown.seconds))}{'\u00a0'}· {playsText(shown.plays)}
            {!active && <span> (Spitzenwert)</span>}
          </p>
          <div className={`bars${bars.length <= 7 ? ' week' : ''}`} onMouseLeave={() => setActive(null)} onPointerDown={scrub} onPointerMove={scrub}>
            <span className="bars-max mono">{span(max)}</span>
            {bars.map((b) => (
              <button
                key={b.date}
                className={[b === shown && 'on', b.later && 'later', !b.seconds && 'empty'].filter(Boolean).join(' ')}
                onMouseEnter={() => setActive(b)}
                onFocus={() => setActive(b)}
                onBlur={() => setActive(null)}
                aria-label={`${b.label}: ${span(b.seconds)}, ${playsText(b.plays)}`}
              >
                <i style={{ height: `${(b.seconds / max) * 100}%` }} />
              </button>
            ))}
          </div>
          {/* Eine Woche: jede Säule mit ihrem Tag darunter, wie Spotifys Wochenübersicht. Sonst drei Marken */}
          {bars.length <= 7 ? (
            <p className="bars-axis bars-days mono" aria-hidden="true">
              {bars.map((b) => (
                <span key={b.date} className={b === shown ? 'on' : undefined}>
                  {dayLabel(b.date, { weekday: 'short' }).replace('.', '')}
                </span>
              ))}
            </p>
          ) : (
            <p className="bars-axis mono">
              <span>{dayLabel(bars[0].date, { day: 'numeric', month: 'short' })}</span>
              <span>{dayLabel(bars[Math.floor(bars.length / 2)].date, { day: 'numeric', month: 'short' })}</span>
              <span>{whole ? dayLabel(bars.at(-1).date, { day: 'numeric', month: 'short' }) : 'heute'}</span>
            </p>
          )}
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

  return (
    <section className="stat-block">
      <header>
        <h2 className="section-title">Wann du hörst</h2>
      </header>
      <p className="stat-readout" aria-live="polite">
        <strong>
          {WEEKDAYS_LONG[shown.row]}, {shown.hour}–{shown.hour + 1} Uhr
        </strong>{' '}
        {span(shown.seconds)}
        {!active && <span> (am meisten)</span>}
      </p>
      <div className="heat" onMouseLeave={() => setActive(null)} role="img" aria-label={`Hörzeit nach Wochentag und Uhrzeit. Am meisten: ${WEEKDAYS_LONG[peak.row]} zwischen ${peak.hour} und ${peak.hour + 1} Uhr, ${span(peak.seconds)}.`}>
        {grid.map((row, r) => (
          <div key={r} className="heat-row">
            <span className="heat-day">{WEEKDAYS[r]}</span>
            {row.map((seconds, hour) => (
              <i
                key={hour}
                className={shown.row === r && shown.hour === hour ? 'on' : ''}
                style={{ '--level': seconds ? 0.22 + 0.78 * Math.sqrt(seconds / max) : 0 }}
                onMouseEnter={() => setActive({ row: r, hour, seconds })}
              />
            ))}
          </div>
        ))}
        <div className="heat-row heat-hours mono" aria-hidden="true">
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
        <span />
        viel
      </p>
    </section>
  );
}
