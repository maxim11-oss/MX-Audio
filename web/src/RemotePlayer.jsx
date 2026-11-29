// MX Connect: der große Player für ein anderes Gerät. Er ist derselbe wie für die eigene Wiedergabe; Titel,
// Stelle und Zustand kommen vom anderen Gerät (devices.js), und die Knöpfe schicken ihm Befehle.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { castTrack, PlayerMirror } from './player.jsx';
import { queueOnDevice, sendToDevice, useDevices, watchDevicesClosely } from './devices.js';
import { notice } from './toast.js';
import './remote-player.css';

const NowPlaying = lazy(() => import('./NowPlaying.jsx'));

// Die Stelle im Titel läuft zwischen zwei Abfragen von selbst weiter
function useTicking(device) {
  const [, tick] = useState(0);
  const base = useRef({ position: device.position, at: Date.now() });
  if (base.current.position !== device.position) base.current = { position: device.position, at: Date.now() };
  useEffect(() => {
    if (!device.playing) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [device.playing]);
  const position = device.playing ? base.current.position + (Date.now() - base.current.at) / 1000 : device.position;
  return Math.min(device.duration || position, position);
}

// Der gemeldete Titel in der Form des Players. Meldet ein Gerät mit alter Version keine Kennung, gilt er wie ein
// fremder Titel (spotify): Songtext nach Name und Künstler, ohne Album, Herz und Playlist.
function asTrack(device) {
  const { track } = device;
  const known = Boolean(track.id);
  return {
    ...track,
    id: track.id || `remote:${track.artist}:${track.name}`,
    mainArtist: track.artist.split(', ')[0],
    durationMs: Math.round((device.duration || 0) * 1000),
    spotify: !known,
  };
}

// Ein kommender Titel des anderen Geräts in der Form des Players
const asUpcoming = (item) => ({ ...item, mainArtist: String(item.artist || '').split(', ')[0] });

const onlyThere = () => notice('Das geht nur direkt an dem Gerät.', 2500);
const analyser = { current: null };

function Mirror({ device, onClose }) {
  const position = useTicking(device);
  const track = asTrack(device);
  const audible = useRef(device.volume || 1);
  if (device.volume) audible.current = device.volume;
  const send = (name, arg) => sendToDevice(device.id, name, arg).catch((err) => notice(err.message || 'Das Gerät antwortet nicht.', 2500));
  // Meldet das Gerät keine Warteschlange, hat es eine ältere App und kennt die Befehle dazu nicht
  const queueKnown = Array.isArray(device.upcoming);
  // Für remote-player.css: Bei einer älteren App bleiben Zufall, Wiederholen und Warteschlange verborgen
  useEffect(() => {
    document.body.classList.toggle('mx-remote-old', !queueKnown);
    return () => document.body.classList.remove('mx-remote-old');
  }, [queueKnown]);
  const needsUpdate = () => notice('Das Gerät braucht ein Update.', 2500);
  // Mit Warteschlange: nur der Befehl bei bekannter Warteschlange, sonst der Hinweis
  const ifQueue = (run) => (queueKnown ? run : needsUpdate);
  // Der laufende Titel und danach die kommenden: Eintrag n steht n Titel hinter dem laufenden
  const queue = [track, ...(queueKnown ? device.upcoming.map(asUpcoming) : [])];
  const mirror = () => ({
    remote: true,
    queue,
    index: 0,
    track,
    playing: device.playing,
    volume: device.volume,
    shuffle: device.shuffle === true,
    repeat: device.repeat || 'off',
    sleep: null,
    error: null,
    analyser,
    origin: { label: 'Spielt auf', name: device.name },
    video: null,
    videoActive: false,
    toggle: () => send(device.playing ? 'pause' : 'play'),
    next: () => send('next'),
    previous: () => send('previous'),
    seek: (seconds) => send('seek', seconds),
    setVolume: (volume) => send('setVolume', volume),
    toggleMute: () => send('setVolume', device.volume > 0 ? 0 : audible.current),
    toggleShuffle: ifQueue(() => send('toggleShuffle')),
    setRepeat: ifQueue((mode) => send('setRepeat', mode)),
    sleepIn: onlyThere,
    // Das Zielgerät prüft, ob an der Stelle noch dieser Titel steht
    jumpTo: ifQueue((i) => queue[i] && i > 0 && send('jumpTo', { id: queue[i].id, offset: i })),
    playNext: ifQueue((tracks) => queueOnDevice(device.id, 'next', tracks, castTrack)),
    addToQueue: ifQueue((tracks) => queueOnDevice(device.id, 'end', tracks, castTrack)),
    removeFromQueue: ifQueue((i) => queue[i] && i > 0 && send('removeFromQueue', { id: queue[i].id, offset: i })),
    moveInQueue: onlyThere,
    clearUpcoming: onlyThere,
    clearQueue: onlyThere,
    // Ohne Kennung (altes Gerät) gibt es keinen Titel, den man hier als Favorit merken könnte
    ...(!device.track.id && { toggleFavorite: onlyThere }),
  });
  return (
    <PlayerMirror mirror={mirror} progress={{ position, duration: device.duration }}>
      <Suspense fallback={null}>
        <NowPlaying onClose={onClose} />
      </Suspense>
    </PlayerMirror>
  );
}

export default function RemotePlayer({ id, onClose }) {
  const { others } = useDevices();
  const device = others.find((other) => other.id === id);
  const alive = Boolean(device?.track);
  useEffect(() => {
    // Öfter nachsehen, damit Titelwechsel und Pausen rasch ankommen
    watchDevicesClosely(true);
    document.body.classList.add('mx-remote');
    return () => {
      watchDevicesClosely(false);
      document.body.classList.remove('mx-remote');
    };
  }, []);
  useEffect(() => {
    if (!alive) onClose();
  }, [alive, onClose]);
  return alive ? <Mirror device={device} onClose={onClose} /> : null;
}
