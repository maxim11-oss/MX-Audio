import CardShare from './wrapped/CardShare.jsx';
import { prefersCalm, usePlayer } from './wrapped/usePlayer.js';
import { useEffect, useState } from 'react';
import { api, isNative } from './api.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { measureCover } from './tint.js';
import Waiting from './Waiting.jsx';
import { saveImage, shareImage } from './native/shareImage.js';
import { loadStats } from './pages/stats/retry.js';
import { recentStats } from './pages/stats/remembered.js';
import { scenesFor, still } from './wrapped/scenes.js';
import { storyInfo } from './wrapped/info.js';
import { loadArt } from './wrapped/images.js';
import { forgetType, WRAPPED_FONTS } from './wrapped/type.js';
import './wrapped/archivo.css';
import './stat-story.css';

export { storyInfo };

// Woche oder Kalendermonat als Rückblick, der von selbst läuft (Szenen: wrapped/scenes.js). Ohne Fensterrahmen: Am Handy
// füllt die Szene den Bildschirm, am PC folgt sie dem Fenster. Tippen rechts weiter, links zurück, Halten hält an.

const storyTitle = (kind) => (kind === 'month' ? 'Monatsrückblick' : 'Wochenrückblick');

const LOADING = { info: null, art: null, scenes: [], error: '', empty: false };
function useStory(kind, range, now, attempt) {
  const [state, setState] = useState(LOADING);
  useEffect(() => {
    let alive = true;
    setState(LOADING);
    (async () => {
      const fonts = Promise.all(WRAPPED_FONTS.map((font) => document.fonts.load(font))).catch(() => null);
      const data = recentStats(range, 60000) || (await loadStats(() => api(`/music/stats?range=${range}`), () => alive));
      if (!alive) return;
      // Ältere Vergleichsdienste antworten bei einem unbekannten Zeitraum mit 30 Tagen.
      if (String(data.range) !== range) return setState({ ...LOADING, error: 'Der Vergleichsdienst unterstützt diesen Zeitraum noch nicht.' });
      if (!data.plays) return setState({ ...LOADING, empty: true });
      const info = storyInfo(kind, data, now, range === 'lastWeek');
      const [art] = await Promise.all([loadArt(info), fonts]);
      if (!alive) return;
      forgetType();
      setState({ ...LOADING, info, art, scenes: scenesFor(info) });
    })().catch((err) => {
      console.warn('Rückblick:', err);
      if (alive) setState({ ...LOADING, error: 'Der Rückblick konnte gerade nicht geladen werden.' });
    });
    return () => {
      alive = false;
    };
  }, [kind, range, now, attempt]);
  return state;
}

// Der Einstieg trägt die Farbe seines Bildes, wie der Rückblick dahinter
export function useEntryTint(id) {
  const [color, setColor] = useState(null);
  useEffect(() => {
    let alive = true;
    measureCover(id || null).then((found) => alive && setColor(found?.color || null));
    return () => {
      alive = false;
    };
  }, [id]);
  return color ? { '--entry': color } : undefined;
}

// Der Einstieg auf der Statistikseite
export default function StatStory({ kind, data }) {
  const [open, setOpen] = useState(false);
  const album = data?.topAlbums?.find((item) => item.hasImage);
  const tint = useEntryTint(album?.id);
  return (
    <>
      <button className="recap-entry story-entry" style={tint} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="story-entry-pic ready" aria-hidden="true">
          {album ? <Cover id={album.id} size={160} /> : <Icon name="stats" size={28} />}
        </span>
        <span className="recap-entry-text">
          <strong>{storyTitle(kind)}</strong>
          <small>{kind === 'month' ? 'Dein Kalendermonat' : 'Diese Woche und deine letzte volle Woche'}</small>
        </span>
        <Icon name="play" size={22} />
      </button>
      {open && <StatStoryDialog kind={kind} previous={data?.plays === 0 || undefined} onClose={() => setOpen(false)} />}
    </>
  );
}

export function StatStoryDialog({ kind = 'week', previous, onClose }) {
  const [now] = useState(() => new Date());
  const [range, setRange] = useState(kind === 'month' ? 'month' : (previous ?? now.getDay() === 1) ? 'lastWeek' : '7');
  const [attempt, setAttempt] = useState(0);
  const story = useStory(kind, range, now, attempt);
  const periods = kind === 'week' && (
    <div className="story-period" role="group" aria-label="Woche auswählen">
      <button aria-pressed={range === '7'} onClick={() => setRange('7')}>Diese Woche</button>
      <button aria-pressed={range === 'lastWeek'} onClick={() => setRange('lastWeek')}>Letzte Woche</button>
    </div>
  );
  const close = (
    <button className="story-icon" onClick={onClose} aria-label="Schließen" title="Schließen">
      <Icon name="close" size={24} />
    </button>
  );
  return (
    <Dialog className="stat-story" label={storyTitle(kind)} onClose={onClose} focusSelf>
      {story.scenes.length ? (
        <Player key={range} kind={kind} story={story} periods={periods} close={close} onClose={onClose} />
      ) : (
        <div className="story-stage">
          <div className="story-top"><div className="story-row">{periods}<span className="story-gap" />{close}</div></div>
          <div className="story-wait">
            {story.empty
              ? <p className="widget-note" role="status">Für diesen Zeitraum gibt es noch keine Hördaten.</p>
              : <Waiting error={story.error} retry={() => setAttempt((n) => n + 1)}>{storyTitle(kind)} wird geladen …</Waiting>}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Player({ kind, story, periods, close, onClose }) {
  const { info, art, scenes } = story;
  const [calm] = useState(prefersCalm);
  const [sharing, setSharing] = useState(null);
  const [paused, setPaused] = useState(calm);
  const { index, last, scene, go, gestures, format, refs } = usePlayer({
    scenes, info, art, calm, onClose,
    stopped: paused || !!sharing,
    onPause: () => !calm && setPaused((p) => !p),
    share: () => share(),
    // Verschwindet ein angeklickter Knopf mit seiner Szene, liegt der Fokus auf der Seite selbst: auch das zählt
    takesKey: (e) => !sharing && (e.target === document.body || Boolean(e.target.closest?.('dialog.stat-story'))),
  });
  const share = () => setSharing({
    make: (orientation) => still(document.createElement('canvas'), scene, info, art, orientation),
    name: `MX Audio ${info.fileTitle} ${scene.name}.png`,
  });

  const replay = () => {
    setPaused(calm);
    go(0);
  };
  return (
    <>
      {sharing && <CardShare card={sharing} format={format} onClose={() => setSharing(null)} />}
      <div className="story-stage" ref={refs.stage}>
        <canvas ref={refs.canvas} role="img" aria-label={scene.text(info)} {...gestures} />
        <canvas ref={refs.ghost} className="story-ghost" aria-hidden="true" />
        <div className="story-top" ref={refs.top}>
          <ol className="story-progress" aria-hidden="true">
            {scenes.map((entry, i) => <li key={entry.id} className={i < index ? 'done' : undefined}>{i === index && <i key={entry.id} ref={refs.bar} />}</li>)}
          </ol>
          <div className="story-row">
            {index === 0 && periods}
            <span className="story-gap" />
            {index !== last && !calm && (
              <button className="story-icon" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Fortsetzen' : 'Anhalten'} title={paused ? 'Fortsetzen' : 'Anhalten'}>
                <Icon name={paused ? 'play' : 'pause'} size={20} />
              </button>
            )}
            <button className="story-icon" onClick={share} aria-label="Karte teilen"><Icon name="send" size={21} /></button>
            {close}
          </div>
        </div>
        {index === last && (
          <div className="story-foot" ref={refs.foot}>
            <Export kind={kind} scene={scene} story={story} format={format} />
            <button className="story-plain" onClick={replay}>Nochmal</button>
          </div>
        )}
      </div>
    </>
  );
}

// Kann dieses Gerät Bilder direkt teilen? Am PC im Browser meist nicht, dann bleibt Speichern
let shares;
const canShare = () => (shares ??= isNative || Boolean(navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] })));

// Bild der Szene teilen oder speichern. Das Bild entsteht erst beim Antippen
function Export({ kind, scene, story, format }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(''), 3500);
    return () => clearTimeout(timer);
  }, [note]);
  const run = async (share) => {
    setBusy(true);
    setNote('');
    const name = `MX Audio ${story.info.fileTitle} ${scene.name}.png`;
    const title = `${storyTitle(kind)} · ${scene.name}`;
    try {
      const image = still(document.createElement('canvas'), scene, story.info, story.art, format);
      const blob = await new Promise((resolve) => image.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('kein Bild');
      if (share) {
        if (isNative) await shareImage(blob, name, title);
        else await navigator.share({ files: [new File([blob], name, { type: 'image/png' })], title });
      } else if (isNative) {
        await saveImage(blob, name);
        setNote('In der Galerie gespeichert');
      } else {
        const url = URL.createObjectURL(blob);
        const link = Object.assign(document.createElement('a'), { href: url, download: name });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setNote('Bild gespeichert');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn('Rückblick als Bild:', err);
        setNote(share ? 'Teilen hat nicht geklappt' : 'Speichern hat nicht geklappt');
      }
    } finally {
      setBusy(false);
    }
  };
  const hint = note && <p className="story-note" role="status">{note}</p>;
  return (
    <>
      {canShare() && <button className="story-solid" onClick={() => run(true)} disabled={busy}>Teilen</button>}
      <button className={canShare() ? 'story-plain' : 'story-solid'} onClick={() => run(false)} disabled={busy}>Speichern</button>
      {hint}
    </>
  );
}
