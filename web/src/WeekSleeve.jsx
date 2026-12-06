import { useEffect, useRef, useState } from 'react';
import { cover, isNative } from './api.js';
import Dialog from './Dialog.jsx';
import { span } from './format.js';
import { localImage } from './offline.js';
import { measureCover } from './tint.js';
import { drawWeekSleeve } from './weekSleeve.js';
import { weekSpan } from '../../server/week.js';
import './week-sleeve.css';

// „Woche als Bild“ in der Statistik (nur Zeitraum Woche): die Woche als Plattenhülle (Zeichnung: weekSleeve.js).
// Ein Fenster zeigt das Bild, darunter Teilen (wo das Gerät es kann) und Speichern als PNG.

const number = new Intl.NumberFormat('de');
const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

// Kalenderwoche nach ISO 8601 (Donnerstag entscheidet über das Jahr)
function isoWeek(date) {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  return { week: Math.ceil(((day - yearStart) / 86400000 + 1) / 7), year: day.getUTCFullYear() };
}

const shortDay = (date) => date.toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').toUpperCase();

// Kleingedrucktes unter dem Top-Album. Liste kurzer Sätze, die mit „ · “ verbunden werden (passen in eine Zeile).
// Der stärkste Tag steht schon im Pegel; hier, wann am Tag gehört wurde und wie viel an einem Hörtag im Schnitt
function sleeveNotes(data) {
  const notes = [];
  const byHour = new Array(24).fill(0);
  for (const { hour, seconds } of data.heat || []) if (hour >= 0 && hour < 24) byHour[hour] += seconds || 0;
  const peak = byHour.reduce((best, seconds, hour) => (seconds > byHour[best] ? hour : best), 0);
  if (byHour[peak] > 0) {
    const kind = peak >= 22 || peak < 4 ? 'Nachteule' : peak < 10 ? 'Frühaufsteher' : peak >= 18 ? 'Abendhörer' : 'Tageshörer';
    notes.push(`${kind}: meist um ${peak} Uhr`);
  }
  if (data.activeDays > 0 && data.seconds > 0) notes.push(`Ø ${number.format(Math.round(data.seconds / 60 / data.activeDays))} Min. pro Hörtag`);
  return notes;
}

// Die sieben Tage Montag bis Sonntag mit Minuten; Tage nach heute sind noch offen
function weekDays(data, start) {
  const byDate = new Map((data.perDay || []).filter((d) => d?.date).map((d) => [d.date, d.seconds]));
  const now = Date.now();
  return WEEKDAYS_LONG.map((name, i) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const minutes = Math.round((byDate.get(key) || 0) / 60);
    return { label: name.slice(0, 2), minutes, minutesText: `${number.format(minutes)}′`, later: day.getTime() - 12 * 3600000 > now };
  });
}

// Alles, was auf der Hülle steht, aus den Zahlen der Statistik (Stats.jsx reicht sie durch)
export function sleeveInfo({ data, listened, tracks, artists, albums, fm, timeOf }) {
  const { start, end } = weekSpan('7');
  const last = new Date(end.getTime() - 86400000);
  const { week, year } = isoWeek(start);
  const minutes = Math.round(listened.seconds / 60);
  const plays = Math.max(data.plays, fm?.plays || 0);
  const titles = Math.max(data.tracks, fm?.totals?.tracks || 0);
  const album = albums[0];
  return {
    week,
    year,
    catalog: `MXA-${String(week).padStart(2, '0')}${String(year).slice(-2)}`,
    code: `${String(week).padStart(2, '0')}${minutes}${plays}`,
    minutesText: number.format(minutes),
    dates: `${shortDay(start)} – ${shortDay(last)} ${last.getFullYear()}`,
    totals: [`${number.format(plays)} Wiedergaben`, `${number.format(titles)} verschiedene Titel`, data.activeDays ? `${data.activeDays} ${data.activeDays === 1 ? 'Tag' : 'Tage'} aktiv` : null].filter(Boolean).join(' · '),
    tracks: tracks.slice(0, 5).map((t) => ({ name: t.name, sub: t.artist, plays: t.plays })),
    artists: artists.slice(0, 5).map((a) => ({ name: a.name, sub: span(timeOf(a)), plays: a.plays })),
    album: album ? `${album.name} — ${album.artist} · ${number.format(album.plays)} Wiedergaben` : 'Noch kein Top-Album',
    days: weekDays(data, start),
    notes: sleeveNotes(data),
  };
}

// Bild für die Leinwand laden. Ohne CORS bliebe sie gesperrt und ließe sich nicht speichern (wie in tint.js)
function loadImage(id) {
  const src = localImage(id, 640) || cover(id, 640, true);
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    if (isNative || id.startsWith('https://')) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

const FONTS = ["900 188px 'Fraunces Variable'", "italic 800 60px 'Fraunces Variable'", "700 27px 'Instrument Sans Variable'", "500 17px 'JetBrains Mono Variable'"];

export default function WeekSleeve({ info: given, labelId: givenLabel, onClose }) {
  // Stand beim Öffnen: Frischt die Statistik im Hintergrund auf, bleibt das Bild trotzdem stehen
  const [{ info, labelId }] = useState({ info: given, labelId: givenLabel });
  const canvas = useRef(null);
  const [drawn, setDrawn] = useState(false);
  const [blob, setBlob] = useState(null);
  const [note, setNote] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [label, colors] = await Promise.all([labelId ? loadImage(labelId) : null, labelId ? measureCover(labelId) : null, Promise.all(FONTS.map((f) => document.fonts.load(f))).catch(() => null)]);
      if (!alive) return;
      drawWeekSleeve(canvas.current, info, { label, hue: colors?.hue, tone: colors?.tone });
      // Sofort zeigen; die PNG-Datei zum Speichern braucht bei 1080 × 1920 ein paar Sekunden
      setDrawn(true);
      canvas.current.toBlob((made) => alive && setBlob(made), 'image/png');
    })().catch(() => alive && setNote('Das Bild ließ sich nicht zeichnen.'));
    return () => {
      alive = false;
    };
  }, [info, labelId]);

  const name = `MX Audio KW ${info.week} ${info.year}.png`;
  const file = blob && new File([blob], name, { type: 'image/png' });
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));

  const share = async () => {
    try {
      await navigator.share({ files: [file], title: `Meine Woche KW ${info.week}` });
    } catch (err) {
      if (err?.name !== 'AbortError') setNote('Teilen hat nicht geklappt.');
    }
  };
  const save = () => {
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <Dialog className="week-sleeve" label={`Woche ${info.week} als Bild`} onClose={onClose} closeOnBackdrop focusSelf>
      <canvas ref={canvas} className={drawn ? 'ready' : ''} role="img" aria-label={`Wochenplatte KW ${info.week}: ${info.minutesText} Minuten, Top-Song ${info.tracks[0]?.name || '–'}`} />
      {note && <p className="widget-note">{note}</p>}
      <div className="week-sleeve-actions">
        {canShare && (
          <button className="primary" onClick={share}>
            Teilen
          </button>
        )}
        <button className={canShare ? 'secondary' : 'primary'} onClick={save} disabled={!blob}>
          Speichern
        </button>
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}
