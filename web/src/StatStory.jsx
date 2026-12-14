import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, cover, isNative } from './api.js';
import Dialog from './Dialog.jsx';
import { mergeVersions } from './sameSong.js';
import { span } from './format.js';
import { saveImage, shareImage } from './native/shareImage.js';
import { localImage } from './offline.js';
import { CARD_FONTS, CARDS } from './statCards.js';
import { measureCover } from './tint.js';
import { isoWeek } from './WeekReminder.jsx';
import { loadStats } from './pages/stats/retry.js';
import { recentStats } from './pages/stats/remembered.js';
import { afterFirstScreen } from './startGate.js';
import { monthSpan, weekSpan } from '../../server/week.js';
import './stat-story.css';

// Woche oder Kalendermonat als Bilderserie zum Durchwischen und Teilen (Zeichnungen: statCards.js).
// In der Statistik steht eine Karte mit der Übersicht als Vorschau; Antippen öffnet die Serie im Vollbild.
// Die Zahlen holt die Serie selbst (/music/stats?range=7 bzw. month), damit Woche und Monat gleich gebaut sind.
// Teilen und Speichern gehen in der Android-App über ShareImagePlugin.java, sonst über den Browser.

const number = new Intl.NumberFormat('de');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const short = (d) => `${d.getDate()}.${d.getMonth() + 1}.`;

// Hörtyp nach der stärksten Stunde (wie die Wochenplatte vorher)
const listenerOf = (hour) => (hour >= 22 || hour < 4 ? 'Nachteule' : hour < 10 ? 'Frühaufsteher' : hour >= 18 ? 'Abendhörer' : 'Tageshörer');

// Alles, was auf den Bildern steht, aus der Antwort des Servers
export function storyInfo(kind, data, now = new Date()) {
  const month = kind === 'month';
  const { start, end } = month ? monthSpan(now) : weekSpan('7', now);
  const { week, year } = isoWeek(start);
  const byDate = new Map((data.perDay || []).map((d) => [d.date, d.seconds]));
  const days = [];
  for (let at = new Date(start); at < end; at = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1)) {
    const minutes = Math.round((byDate.get(dateKey(at)) || 0) / 60);
    const i = days.length;
    days.push({
      label: month ? String(at.getDate()) : WEEKDAYS[i],
      long: month ? `${at.getDate()}. ${MONTHS[at.getMonth()].slice(0, 3)}` : WEEKDAYS[i],
      minutes,
      minutesText: `${number.format(minutes)} Min.`,
      later: new Date(at.getFullYear(), at.getMonth(), at.getDate()) > now,
    });
  }
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  for (const { weekday, hour, seconds } of data.heat || []) {
    if (hour >= 0 && hour < 24) hours[hour] += seconds || 0;
    if (weekday >= 0 && weekday < 7) weekdays[(weekday + 6) % 7] += seconds || 0;
  }
  const peak = hours.reduce((b, v, h) => (v > hours[b] ? h : b), 0);
  const favourite = weekdays.reduce((b, v, d) => (v > weekdays[b] ? d : b), 0);
  const last = new Date(end.getTime() - 86400000);
  const title = month ? MONTHS[start.getMonth()] : `KW ${week}`;
  const album = (data.topAlbums || [])[0];
  return {
    kind,
    title,
    seed: month ? year * 12 + start.getMonth() : year * 53 + week,
    periodShort: month ? `${title.toUpperCase()} ${start.getFullYear()}` : `KW ${week} · ${short(start)}–${short(last)}`,
    fileTitle: month ? `${title} ${start.getFullYear()}` : `KW ${week} ${year}`,
    minutesText: number.format(Math.round((data.seconds || 0) / 60)),
    days,
    hours,
    listener: listenerOf(peak),
    // Unter der Uhr, je eine Zeile: stärkste Stunde, liebster Wochentag, Schnitt pro Hörtag
    clockNotes: [
      hours[peak] > 0 ? `Am meisten um ${peak} Uhr.` : null,
      weekdays[favourite] > 0 ? `Am liebsten ${WEEKDAYS_LONG[favourite].toLowerCase()}s.` : null,
      data.activeDays > 0 ? `Ø ${number.format(Math.round(data.seconds / 60 / data.activeDays))} Min. an ${data.activeDays} ${data.activeDays === 1 ? 'Hörtag' : 'Hörtagen'}.` : null,
    ].filter(Boolean),
    tracks: mergeVersions(data.topTracks, (t) => t.item).slice(0, 5).map((t) => ({
      name: t.item?.Name || t.name || '',
      sub: t.item?.AlbumArtist || t.item?.Artists?.[0] || t.artist || '',
      plays: t.plays,
      image: t.item?.AlbumPrimaryImageTag ? t.item.AlbumId : null,
    })),
    artists: (data.topArtists || []).slice(0, 5).map((a) => ({ name: a.name, plays: a.plays, time: a.seconds ? span(a.seconds) : '', image: a.id || null })),
    albumName: album?.name || '',
    albumArtist: album?.artist || '',
    albumImage: album?.hasImage ? album.id : null,
  };
}

// Bild für die Leinwand laden. Ohne CORS bliebe sie gesperrt und ließe sich nicht speichern (wie in tint.js)
function loadImage(id) {
  if (!id) return Promise.resolve(null);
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

// Farbe vom buntesten Cover der Top-Songs und des Top-Albums: Ein graues Top-Album färbt so nicht alles grau
async function pickColor(ids) {
  const found = await Promise.all([...new Set(ids.filter(Boolean))].slice(0, 6).map((id) => measureCover(id).catch(() => null)));
  return found.filter(Boolean).reduce((best, c) => ((c.tone ?? 0) > (best?.tone ?? -1) ? c : best), null);
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
const pause = () => new Promise((resolve) => setTimeout(resolve, 30));

// Holt die Zahlen und zeichnet alle Bilder nacheinander (die Übersicht zuerst, sie ist die Vorschau).
// Ergebnis: { info, images: [{ blob, url } | undefined] in der Reihenfolge von CARDS, failed }
function useStory(kind) {
  const [state, setState] = useState({ info: null, images: [], failed: false, empty: false });
  useEffect(() => {
    let alive = true;
    const urls = [];
    (async () => {
      // Die Woche hat die Statistik eben selbst geholt: Dieselbe Antwort gilt, ohne noch einmal zu fragen
      const range = kind === 'month' ? 'month' : '7';
      const data = recentStats(range, 60000) || (await loadStats(() => api(`/music/stats?range=${range}`), () => alive));
      // Ein alter Vergleichsdienst kennt „month“ nicht und antwortet mit 30 Tagen: dann lieber keine Monatsbilder
      if (!alive || (kind === 'month' && data.range !== 'month')) return alive && setState((s) => ({ ...s, failed: true }));
      if (!data.plays) return setState((s) => ({ ...s, empty: true }));
      const info = storyInfo(kind, data);
      const cards = CARDS.filter(({ id }) => {
        if (id === 'songs') return info.tracks.length;
        if (id === 'kuenstler') return info.artists.length;
        if (id === 'hoerzeiten') return info.hours.some((seconds) => seconds > 0);
        if (id === 'uebersicht') return info.tracks.length || info.artists.length;
        return true;
      });
      setState((s) => ({ ...s, info, cards }));
      // Das Zeichnen der Bilder (Canvas, Schriften, Cover) hat Zeit bis nach dem ersten Bildschirm
      await afterFirstScreen();
      if (!alive) return;
      const [color, album, tracks, artists] = await Promise.all([
        pickColor([info.albumImage, ...info.tracks.map((t) => t.image)]),
        loadImage(info.albumImage),
        Promise.all(info.tracks.map((t) => loadImage(t.image))),
        Promise.all(info.artists.map((a) => loadImage(a.image))),
        Promise.all(CARD_FONTS.map((f) => document.fonts.load(f))).catch(() => null),
      ]);
      const art = { hue: color?.hue, tone: color?.tone, album, tracks, artists };
      const order = [cards.length - 1, ...cards.keys()].filter((i, at, list) => list.indexOf(i) === at);
      for (const i of order) {
        if (!alive) return;
        await pause();
        const blob = await toBlob(cards[i].draw(document.createElement('canvas'), info, art));
        if (!alive || !blob) continue;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        setState((s) => {
          const images = [...s.images];
          images[i] = { blob, url };
          return { ...s, images };
        });
      }
    })().catch(() => alive && setState((s) => ({ ...s, failed: true })));
    return () => {
      alive = false;
      // Erst freigeben, wenn das Vollbild sicher zu ist (es hält eigene Adressen)
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 2000);
    };
  }, [kind]);
  return state;
}

// Karte in der Statistik: Vorschau der Übersicht, daneben Titel. Antippen öffnet die Serie
export default function StatStory({ kind }) {
  const story = useStory(kind);
  const [open, setOpen] = useState(false);
  if (story.failed || story.empty || !story.info) return null;
  const { info, cards } = story;
  const preview = story.images[cards.length - 1];
  return (
    <>
      <button className="recap-entry story-entry" onClick={() => setOpen(true)} aria-label={`${info.title} als Bilder ansehen und teilen`}>
        <span className={`story-entry-pic${preview ? ' ready' : ''}`}>{preview && <img src={preview.url} alt="" />}</span>
        <span className="recap-entry-text">
          <strong>{kind === 'month' ? `Dein ${info.title}` : 'Deine Woche'}</strong>
          <small>
            {kind === 'month' ? 'Seit dem 1. des Monats' : info.periodShort} · {cards.length === 1 ? '1 Bild' : `${cards.length} Bilder`} zum Teilen
          </small>
        </span>
      </button>
      {open && <StoryView info={info} cards={cards} images={story.images} onClose={() => setOpen(false)} />}
    </>
  );
}

// Vollbild: ein Bild nach dem anderen, oben Striche für die Stelle in der Serie, unten Teilen/Speichern fürs aktuelle
function StoryView({ info, cards, images, onClose }) {
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const touch = useRef(null);
  const card = cards[index];
  const image = images[index];
  const name = `MX Audio ${info.fileTitle} ${card.name}.png`;
  const title = `${info.kind === 'month' ? `Mein ${info.title}` : `Meine Woche ${info.title}`}: ${card.name}`;
  const file = useMemo(() => image?.blob && new File([image.blob], name, { type: 'image/png' }), [image, name]);
  const canShare = isNative || Boolean(file && navigator.canShare?.({ files: [file] }));

  const go = useCallback((step) => {
    setNote(null);
    setIndex((i) => Math.min(cards.length - 1, Math.max(0, i + step)));
  }, [cards.length]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const run = async (job, failed, done) => {
    setBusy(true);
    setNote(null);
    try {
      await job();
      if (done) setNote(done);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      // Der technische Grund nur ins Protokoll, angezeigt wird ein fester Satz
      console.warn('Statistik als Bild:', err);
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
        const link = Object.assign(document.createElement('a'), { href: image.url, download: name });
        document.body.append(link);
        link.click();
        link.remove();
      },
      'Speichern hat nicht geklappt. Teilen geht trotzdem.',
      isNative ? 'In der Galerie unter „MX Audio“ gespeichert.' : null,
    );

  // Tippen links/rechts blättert, Wischen auch
  const onPointerDown = (e) => {
    touch.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - start.y)) return go(dx < 0 ? 1 : -1);
    if (Math.abs(dx) < 10) {
      const box = e.currentTarget.getBoundingClientRect();
      go(e.clientX - box.left < box.width * 0.35 ? -1 : 1);
    }
  };

  return (
    <Dialog className="stat-story" label={`${info.title} als Bilder`} onClose={onClose} closeOnBackdrop focusSelf>
      <div className="stat-story-top">
        <div className="stat-story-steps" aria-hidden="true">
          {cards.map((c, i) => (
            <span key={c.id} className={i <= index ? 'on' : ''} />
          ))}
        </div>
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
      <div className="stat-story-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        {image ? <img key={card.id} src={image.url} alt={`${info.title}: ${card.name}`} draggable="false" /> : <p className="widget-note">Bild wird gezeichnet …</p>}
      </div>
      <div className="stat-story-bar">
        {note && <p className="widget-note">{note}</p>}
        <div className="stat-story-actions">
          <button className="ghost" onClick={() => go(-1)} disabled={index === 0} aria-label="Vorheriges Bild">
            Zurück
          </button>
          {canShare && (
            <button className="primary" onClick={share} disabled={!image || busy}>
              Teilen
            </button>
          )}
          <button className={canShare ? 'secondary' : 'primary'} onClick={save} disabled={!image || busy}>
            Speichern
          </button>
          <button className="ghost" onClick={() => go(1)} disabled={index === cards.length - 1} aria-label="Nächstes Bild">
            Weiter
          </button>
        </div>
      </div>
    </Dialog>
  );
}
