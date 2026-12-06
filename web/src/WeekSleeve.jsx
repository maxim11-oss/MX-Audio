import { useEffect, useMemo, useState } from 'react';
import { cover, isNative } from './api.js';
import Dialog from './Dialog.jsx';
import { span } from './format.js';
import { localImage } from './offline.js';
import { measureCover } from './tint.js';
import { drawWeekSleeve } from './weekSleeve.js';
import { weekSpan } from '../../server/week.js';
import { saveImage, shareImage } from './native/shareImage.js';
import { isoWeek } from './WeekReminder.jsx';
import './week-sleeve.css';

// „Woche als Bild“ in der Statistik (nur Zeitraum Woche): die Woche als Plattenhülle (Zeichnung: weekSleeve.js).
// Oben in der Statistik steht eine Karte mit dem fertigen Bild als Vorschau; Antippen öffnet es im Vollbild mit
// Teilen und Speichern. In der Android-App gehen beide über ShareImagePlugin.java, sonst über den Browser.

const number = new Intl.NumberFormat('de');
const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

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
    minutesText: number.format(minutes),
    dates: `${shortDay(start)} – ${shortDay(last)} ${last.getFullYear()}`,
    totals: [`${number.format(plays)} Wiedergaben`, `${number.format(titles)} verschiedene Titel`, data.activeDays ? `${data.activeDays} ${data.activeDays === 1 ? 'Tag' : 'Tage'} aktiv` : null].filter(Boolean).join(' · '),
    tracks: tracks.slice(0, 5).map((t) => ({ name: t.name, sub: t.artist, plays: t.plays })),
    artists: artists.slice(0, 5).map((a) => ({ name: a.name, sub: span(timeOf(a)), plays: a.plays })),
    album: album ? `${album.name} von ${album.artist} · ${number.format(album.plays)} Wiedergaben` : 'Noch kein Top-Album',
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

const FONTS = ["900 232px 'Fraunces Variable'", "italic 900 92px 'Fraunces Variable'", "700 36px 'Instrument Sans Variable'", "700 20px 'JetBrains Mono Variable'"];

// Das Bild einmal zeichnen und als PNG bereithalten, für Karte und Vollbild zugleich. Gezeichnet wird erst kurz nach
// dem Öffnen der Statistik, damit die Seite selbst nicht stockt. Ändern sich die Zahlen, entsteht ein neues Bild
function useSleeveImage(info, labelId) {
  const key = JSON.stringify([info, labelId]);
  const [image, setImage] = useState({ key: null, blob: null, url: null, failed: false });
  useEffect(() => {
    let alive = true;
    let url = null;
    const timer = setTimeout(async () => {
      try {
        const [label, colors] = await Promise.all([labelId ? loadImage(labelId) : null, labelId ? measureCover(labelId) : null, Promise.all(FONTS.map((f) => document.fonts.load(f))).catch(() => null)]);
        if (!alive) return;
        const canvas = drawWeekSleeve(document.createElement('canvas'), info, { label, hue: colors?.hue, tone: colors?.tone });
        canvas.toBlob((blob) => {
          if (!alive) return;
          if (!blob) return setImage({ key, blob: null, url: null, failed: true });
          url = URL.createObjectURL(blob);
          setImage({ key, blob, url, failed: false });
        }, 'image/png');
      } catch {
        if (alive) setImage({ key, blob: null, url: null, failed: true });
      }
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
      // Die alte Adresse erst freigeben, wenn das neue Bild sie ersetzt hat
      if (url) setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    // key fasst info und labelId zusammen: Neue Objekte mit denselben Zahlen zeichnen nicht neu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return image;
}

// Karte oben in der Statistik (Zeitraum Woche): das Bild als Vorschau, daneben die wichtigste Zahl
export default function WeekSleeve({ info, labelId }) {
  const image = useSleeveImage(info, labelId);
  const [open, setOpen] = useState(false);
  // Im Vollbild bleibt das Bild vom Öffnen stehen, auch wenn die Statistik im Hintergrund auffrischt
  const [shown, setShown] = useState(null);
  const show = () => {
    setShown({ info, image });
    setOpen(true);
  };
  return (
    <>
      <button className="recap-entry sleeve-entry" onClick={show} aria-label={`Woche ${info.week} als Bild ansehen und teilen`}>
        <span className={`sleeve-entry-pic${image.url ? ' ready' : ''}`}>{image.url && <img src={image.url} alt="" />}</span>
        <span className="recap-entry-text">
          <strong>Deine Woche als Platte</strong>
          <small>
            KW {info.week} · {info.minutesText} Minuten · {info.tracks[0] ? `Song der Woche: ${info.tracks[0].name}` : 'zum Teilen'}
          </small>
        </span>
      </button>
      {open && <SleeveView info={shown.info} image={shown.image.url ? shown.image : image} onClose={() => setOpen(false)} />}
    </>
  );
}

// Vollbild: das Bild so groß, wie der Bildschirm es zulässt, unten die Knöpfe
function SleeveView({ info, image, onClose }) {
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const name = `MX Audio KW ${info.week} ${info.year}.png`;
  const title = `Meine Woche KW ${info.week}`;
  const file = useMemo(() => image.blob && new File([image.blob], name, { type: 'image/png' }), [image.blob, name]);
  const canShare = isNative || Boolean(file && navigator.canShare?.({ files: [file] }));
  // Eigene Adresse fürs Vollbild: Die der Karte wird freigegeben, sobald die Statistik ein neues Bild zeichnet
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!image.blob) return undefined;
    const made = URL.createObjectURL(image.blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [image.blob]);

  const run = async (job, failed, done) => {
    setBusy(true);
    setNote(null);
    try {
      await job();
      if (done) setNote(done);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      // Der technische Grund nur ins Protokoll, angezeigt wird ein fester Satz
      console.warn('Woche als Bild:', err);
      setNote(failed);
    } finally {
      setBusy(false);
    }
  };
  const share = () => run(() => (isNative ? shareImage(image.blob, name, title) : navigator.share({ files: [file], title })), 'Teilen hat nicht geklappt. Speichern geht trotzdem.');
  const save = () =>
    run(
      async () => {
        if (isNative) return saveImage(image.blob, name);
        const link = Object.assign(document.createElement('a'), { href: url, download: name });
        document.body.append(link);
        link.click();
        link.remove();
      },
      'Speichern hat nicht geklappt. Teilen geht trotzdem.',
      isNative ? 'In der Galerie unter „MX Audio“ gespeichert.' : null,
    );

  return (
    <Dialog className="week-sleeve" label={`Woche ${info.week} als Bild`} onClose={onClose} closeOnBackdrop focusSelf>
      <div className="week-sleeve-stage">
        {url ? (
          <img src={url} alt={`Wochenplatte KW ${info.week}: ${info.minutesText} Minuten, Song der Woche ${info.tracks[0]?.name || '–'}`} />
        ) : (
          <p className="widget-note">{image.failed ? 'Das Bild ließ sich nicht zeichnen.' : 'Bild wird gezeichnet …'}</p>
        )}
      </div>
      <div className="week-sleeve-bar">
        {note && <p className="widget-note">{note}</p>}
        <div className="week-sleeve-actions">
          {canShare && (
            <button className="primary" onClick={share} disabled={!image.blob || busy}>
              Teilen
            </button>
          )}
          <button className={canShare ? 'secondary' : 'primary'} onClick={save} disabled={!image.blob || busy}>
            Speichern
          </button>
          <button className="ghost" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </Dialog>
  );
}
