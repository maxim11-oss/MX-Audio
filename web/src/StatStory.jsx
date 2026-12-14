import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, cover, isNative } from './api.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import Waiting from './Waiting.jsx';
import { mergeVersions } from './sameSong.js';
import { span } from './format.js';
import { saveImage, shareImage } from './native/shareImage.js';
import { localImage } from './offline.js';
import { CARD_FONTS, CARDS } from './statCards.js';
import { measureCover } from './tint.js';
import { loadStats } from './pages/stats/retry.js';
import { recentStats } from './pages/stats/remembered.js';
import { isoWeek, monthSpan, weekSpan } from '../../server/week.js';
import './stat-story.css';

// Woche oder Kalendermonat als Bilderserie zum Durchwischen und Teilen (Zeichnungen: statCards.js).

const number = new Intl.NumberFormat('de');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const short = (d) => `${d.getDate()}.${d.getMonth() + 1}.`;
const storyTitle = (kind) => kind === 'month' ? 'Monatsrückblick' : 'Weekly Wrapped';

function storyPeriod(kind, now, previous) {
  const month = kind === 'month';
  const { start, end } = month ? monthSpan(now) : weekSpan('7', now, previous);
  const { week, year } = isoWeek(start);
  const last = new Date(end);
  last.setDate(last.getDate() - 1);
  const title = month ? MONTHS[start.getMonth()] : `KW ${week}`;
  return {
    start, end, title,
    seed: month ? start.getFullYear() * 12 + start.getMonth() : year * 53 + week,
    periodShort: month ? `${title.toUpperCase()} ${start.getFullYear()}` : `KW ${week} · ${short(start)}–${short(last)}`,
    fileTitle: month ? `${title} ${start.getFullYear()}` : `KW ${week} ${year}`,
  };
}

// Hörtyp nach der stärksten Stunde (wie die Wochenplatte vorher)
const listenerOf = (hour) => (hour >= 22 || hour < 4 ? 'Nachteule' : hour < 10 ? 'Frühaufsteher' : hour >= 18 ? 'Abendhörer' : 'Tageshörer');

// Alles, was auf den Bildern steht, aus der Antwort des Servers
export function storyInfo(kind, data, now = new Date(), previous = false) {
  const month = kind === 'month';
  const { start, end, ...period } = storyPeriod(kind, now, previous);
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
  const album = (data.topAlbums || [])[0];
  return {
    kind,
    ...period,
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
    const finish = (result) => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 4500);
    if (isNative || id.startsWith('https://')) image.crossOrigin = 'anonymous';
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

// Farbe vom buntesten Cover der Top-Songs und des Top-Albums: Ein graues Top-Album färbt so nicht alles grau
async function pickColor(ids) {
  const found = await Promise.all([...new Set(ids.filter(Boolean))].slice(0, 6).map((id) => measureCover(id).catch(() => null)));
  return found.filter(Boolean).reduce((best, c) => ((c.tone ?? 0) > (best?.tone ?? -1) ? c : best), null);
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
const yieldToPage = () => new Promise((resolve) => setTimeout(resolve, 0));

const LOADING = { info: null, cards: [], images: [], error: '', empty: false };

function useStory(kind, range, now, attempt) {
  const [state, setState] = useState(LOADING);
  useEffect(() => {
    let alive = true;
    const urls = [];
    setState(LOADING);
    (async () => {
      const data = recentStats(range, 60000) || (await loadStats(() => api(`/music/stats?range=${range}`), () => alive));
      if (!alive) return;
      // Ältere Vergleichsdienste antworten bei einem unbekannten Zeitraum mit 30 Tagen.
      if (String(data.range) !== range) {
        setState((s) => ({ ...s, error: 'Der Vergleichsdienst unterstützt diesen Zeitraum noch nicht.' }));
        return;
      }
      if (!data.plays) return setState((s) => ({ ...s, empty: true }));
      const info = storyInfo(kind, data, now, range === 'lastWeek');
      const cards = CARDS.filter(({ id }) => {
        if (id === 'songs') return info.tracks.length;
        if (id === 'kuenstler') return info.artists.length;
        if (id === 'hoerzeiten') return info.hours.some((seconds) => seconds > 0);
        if (id === 'uebersicht') return info.tracks.length || info.artists.length;
        return true;
      });
      setState((s) => ({ ...s, info, cards }));
      const covers = new Map();
      const picture = (id) => {
        if (!covers.has(id)) covers.set(id, loadImage(id));
        return covers.get(id);
      };
      const album = picture(info.albumImage);
      const tracks = Promise.all(info.tracks.map((t) => picture(t.image)));
      const artists = Promise.all(info.artists.map((a) => picture(a.image)));
      const summaryArtist = picture(info.artists[0]?.image);
      const [color] = await Promise.all([
        Promise.race([pickColor([info.albumImage, ...info.tracks.map((t) => t.image)]), new Promise((resolve) => setTimeout(resolve, 600))]),
        Promise.all(CARD_FONTS.map((f) => document.fonts.load(f))).catch(() => null),
      ]);
      const palette = { hue: color?.hue, tone: color?.tone };
      // Minuten und Uhr brauchen keine Cover. Sie können schon erscheinen, während die übrigen Bilder laden.
      for (const id of ['minuten', 'hoerzeiten', 'uebersicht', 'songs', 'kuenstler']) {
        if (!alive) return;
        const i = cards.findIndex((card) => card.id === id);
        if (i < 0) continue;
        const card = cards[i];
        const art = { ...palette };
        if (card.id === 'uebersicht') {
          const [coverImage, artistImage] = await Promise.all([album, summaryArtist]);
          art.album = coverImage;
          art.artists = [artistImage];
        }
        if (card.id === 'songs') art.tracks = await tracks;
        if (card.id === 'kuenstler') art.artists = await artists;
        await yieldToPage();
        if (!alive) return;
        let blob;
        try {
          blob = await toBlob(card.draw(document.createElement('canvas'), info, art));
        } catch {
          // Ein Cover mit verwehrtem Canvas-Zugriff darf den Export nicht blockieren.
          blob = await toBlob(card.draw(document.createElement('canvas'), info, palette));
        }
        if (!alive) return;
        if (!blob) throw new Error('Das Bild konnte nicht erstellt werden.');
        const url = URL.createObjectURL(blob);
        urls.push(url);
        setState((s) => {
          const images = [...s.images];
          images[i] = { blob, url };
          return { ...s, images };
        });
      }
    })().catch(() => alive && setState((s) => ({ ...s, error: 'Der Rückblick konnte gerade nicht geladen werden.' })));
    return () => {
      alive = false;
      // Auch nach einem gerade gestarteten Browser-Download noch kurz gültig halten.
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 2000);
    };
  }, [kind, range, now, attempt]);
  return state;
}

// Der Einstieg ist sofort bedienbar. Die großen PNGs entstehen erst im geöffneten Rückblick.
export default function StatStory({ kind, data }) {
  const [open, setOpen] = useState(false);
  const album = data?.topAlbums?.find((item) => item.hasImage);
  return (
    <>
      <button className="recap-entry story-entry" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="story-entry-pic ready" aria-hidden="true">
          {album ? <Cover id={album.id} size={160} /> : <Icon name="stats" size={28} />}
        </span>
        <span className="recap-entry-text">
          <strong>{storyTitle(kind)}</strong>
          <small>{kind === 'month' ? 'Dein Kalendermonat in Bildern' : 'Diese Woche und deine letzte volle Woche'}</small>
        </span>
        <Icon name="back" size={20} />
      </button>
      {open && <StatStoryDialog kind={kind} previous={data?.plays === 0 || undefined} onClose={() => setOpen(false)} />}
    </>
  );
}

export function StatStoryDialog({ kind = 'week', previous, onClose }) {
  const [now] = useState(() => new Date());
  const [range, setRange] = useState(kind === 'month' ? 'month' : (previous ?? now.getDay() === 1) ? 'lastWeek' : '7');
  const { periodShort } = storyPeriod(kind, now, range === 'lastWeek');
  return (
    <Dialog className="stat-story" label={storyTitle(kind)} onClose={onClose} closeOnBackdrop focusSelf>
      <div className="stat-story-top">
        <div className="stat-story-title">
          <h2>{storyTitle(kind)}</h2>
          <button className="stat-story-icon" onClick={onClose} aria-label="Schließen" title="Schließen">
            <Icon name="close" />
          </button>
        </div>
        {kind === 'week' && (
          <div className="stat-story-period" role="group" aria-label="Woche auswählen">
            <button aria-pressed={range === '7'} onClick={() => setRange('7')}>Diese Woche</button>
            <button aria-pressed={range === 'lastWeek'} onClick={() => setRange('lastWeek')}>Letzte Woche</button>
          </div>
        )}
        <p className="stat-story-date">{periodShort} · Jellyfin</p>
      </div>
      <StoryView key={range} kind={kind} range={range} now={now} />
    </Dialog>
  );
}

function cardAlt(card, info) {
  switch (card.id) {
    case 'minuten': return `${info.minutesText} Minuten Musik gehört. ${info.days.filter((day) => day.minutes > 0).map((day) => `${day.long} ${day.minutesText}`).join(', ')}`;
    case 'songs': return info.tracks.map((track) => `${track.name}${track.sub ? ` von ${track.sub}` : ''}, ${track.plays} Mal gehört`).join('. ');
    case 'kuenstler': return info.artists.map((artist) => `${artist.name}, ${artist.plays} Wiedergaben`).join('. ');
    case 'hoerzeiten': return info.clockNotes.join(' ');
    default: return `${info.minutesText} Minuten Musik gehört. ${[info.artists[0]?.name, info.tracks[0]?.name].filter(Boolean).join(' · ')}`;
  }
}

function StoryView({ kind, range, now }) {
  const [attempt, setAttempt] = useState(0);
  const { info, cards, images, error, empty } = useStory(kind, range, now, attempt);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const touch = useRef(null);
  const card = cards[index];
  const image = images[index];
  const name = info && card ? `MX Audio ${info.fileTitle} ${card.name}.png` : '';
  const title = card ? `${storyTitle(kind)} · ${card.name}` : '';
  const file = useMemo(() => image?.blob && new File([image.blob], name, { type: 'image/png' }), [image, name]);
  const canShare = isNative || Boolean(file && navigator.canShare?.({ files: [file] }));

  const select = (i) => {
    setNote(null);
    setIndex(i);
  };
  const go = useCallback((step) => {
    setNote(null);
    setIndex((i) => Math.max(0, Math.min(cards.length - 1, i + step)));
  }, [cards.length]);
  useEffect(() => {
    const onKey = (e) => {
      if (!e.target.closest?.('dialog.stat-story') || !cards.length || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      go(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cards.length, go]);

  const retry = () => {
    select(0);
    setAttempt((n) => n + 1);
  };
  const run = async (job, failed, done) => {
    setBusy(true);
    setNote(null);
    try {
      await job();
      if (done) setNote(done);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.warn('Statistik als Bild:', err);
      setNote(failed);
    } finally {
      setBusy(false);
    }
  };
  const share = () => run(() => (isNative ? shareImage(image.blob, name, title) : navigator.share({ files: [file], title })), 'Teilen hat nicht geklappt.');
  const save = () => run(
    async () => {
      if (isNative) return saveImage(image.blob, name);
      const link = Object.assign(document.createElement('a'), { href: image.url, download: name });
      document.body.append(link);
      link.click();
      link.remove();
    },
    'Das Bild konnte nicht gespeichert werden.',
    isNative ? 'In der Galerie unter „MX Audio“ gespeichert.' : 'PNG-Download gestartet.',
  );

  const onPointerDown = (e) => {
    if (!e.isPrimary || e.button !== 0 || !image) return;
    touch.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerUp = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) return go(dx < 0 ? 1 : -1);
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const box = e.currentTarget.getBoundingClientRect();
      go(e.clientX - box.left < box.width / 2 ? -1 : 1);
    }
  };

  return (
    <>
      <div className="stat-story-preview">
        <div className="stat-story-stage" data-image={image ? '' : undefined} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { touch.current = null; }}>
          {image ? (
            <img key={card.id} src={image.url} alt={cardAlt(card, info)} draggable="false" />
          ) : empty ? (
            <p className="widget-note" role="status">Für diesen Zeitraum gibt es noch keine Hördaten.</p>
          ) : (
            <Waiting error={error} retry={retry}>{card ? 'Bild wird erstellt …' : 'Hörstatistik wird geladen …'}</Waiting>
          )}
        </div>
      </div>
      {card && (
        <>
          <nav className="stat-story-chapters" aria-label="Karten im Rückblick">
            <div className="stat-story-steps">
              {cards.map((entry, i) => (
                <button key={entry.id} onClick={() => select(i)} aria-current={i === index ? 'step' : undefined} aria-label={entry.name}>
                  <span>{entry.name}</span>
                </button>
              ))}
            </div>
            <p className="stat-story-current" aria-live="polite"><strong>{card.name}</strong><span>{index + 1} / {cards.length}</span></p>
          </nav>
          <div className="stat-story-bar">
            <div className="stat-story-actions">
              <button className="stat-story-icon" onClick={() => go(-1)} disabled={index === 0} aria-label="Vorheriges Bild" title="Vorheriges Bild">
                <Icon name="back" />
              </button>
              <button className="primary stat-story-save" onClick={save} disabled={!image || busy}>
                <Icon name="rdt" size={18} /> PNG speichern
              </button>
              {canShare && (
                <button className="stat-story-icon" onClick={share} disabled={!image || busy} aria-label="Bild teilen" title="Bild teilen">
                  <Icon name="send" size={18} />
                </button>
              )}
              <button className="stat-story-icon next" onClick={() => go(1)} disabled={index === cards.length - 1} aria-label="Nächstes Bild" title="Nächstes Bild">
                <Icon name="back" />
              </button>
            </div>
            {note && <p className="stat-story-note" role="status">{note}</p>}
          </div>
        </>
      )}
    </>
  );
}
