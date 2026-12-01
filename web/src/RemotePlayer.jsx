// MX Connect: Die Oberfläche des Players (Leiste unten, Mini-Player, großer Player) zeigt auf Wunsch ein anderes Gerät.
// Sie ist dieselbe wie für die eigene Wiedergabe; Titel, Stelle und Zustand kommen vom anderen Gerät (devices.js),
// und die Knöpfe schicken ihm Befehle. useRemoteMirror baut dafür das Player-Objekt, RemoteMirror legt es um die Kinder.
import { useEffect, useMemo, useRef, useState } from 'react';
import { castTrack, PlayerMirror } from './player.jsx';
import { connectDevice, queueOnDevice, sendToDevice } from './devices.js';
import { notice } from './toast.js';
import './remote-player.css';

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

// Lautstärke ziehen: Bis zu dieser Zeit nach dem letzten Ziehen gilt der eigene Wert statt des gemeldeten, und
// geschickt wird höchstens alle VOLUME_EVERY ms (der letzte Wert kommt immer an)
const VOLUME_EVERY = 120;
const VOLUME_HOLD = 1500;

// Das Player-Objekt für ein anderes Gerät samt Fortschritt. Solange der Hook eingebunden ist, trägt body die Klassen
// mx-remote (verbirgt, was nur am Gerät selbst geht) und mx-remote-old (ältere App ohne Warteschlange).
export function useRemoteMirror(device) {
  const position = useTicking(device);
  const audible = useRef(device.volume || 1);
  if (device.volume) audible.current = device.volume;
  // Während des Ziehens gilt der eigene Wert
  const [dragged, setDragged] = useState(null);
  const volumeTimer = useRef({ send: null, hold: null, at: 0 });
  useEffect(
    () => () => {
      clearTimeout(volumeTimer.current.send);
      clearTimeout(volumeTimer.current.hold);
    },
    []
  );
  const id = device.id;
  // Wer ein anderes Gerät hier steuert, hat es gewählt (wie bei Spotify): Es bleibt in Leiste und großem Player, auch
  // pausiert. Sonst zeigte activeDevice es nur, solange es spielt, und nach „Pause“ ließe es sich hier nicht fortsetzen.
  const send = (name, arg) => {
    connectDevice(id);
    return sendToDevice(id, name, arg).catch((err) => notice(err.message || 'Das Gerät antwortet nicht.', 2500));
  };
  // Meldet das Gerät keine Warteschlange, hat es eine ältere App und kennt die Befehle dazu nicht
  const queueKnown = Array.isArray(device.upcoming);
  useEffect(() => {
    document.body.classList.add('mx-remote');
    return () => document.body.classList.remove('mx-remote');
  }, []);
  // Für remote-player.css: Bei einer älteren App bleiben Zufall, Wiederholen und Warteschlange verborgen
  useEffect(() => {
    document.body.classList.toggle('mx-remote-old', !queueKnown);
    return () => document.body.classList.remove('mx-remote-old');
  }, [queueKnown]);
  const needsUpdate = () => notice('Das Gerät braucht ein Update.', 2500);
  // Mit Warteschlange: nur der Befehl bei bekannter Warteschlange, sonst der Hinweis
  const ifQueue = (run) => (queueKnown ? run : needsUpdate);
  // Titel und Warteschlange bleiben dasselbe Objekt, solange sich nichts daran ändert (Ansichten zeichnen sonst bei jedem Takt neu)
  const info = device.track;
  const duration = device.duration;
  const track = useMemo(() => asTrack({ track: info, duration }), [info?.id, info?.name, info?.artist, info?.album, info?.imageId, duration]);
  const upcoming = device.upcoming;
  const queue = useMemo(() => [track, ...(Array.isArray(upcoming) ? upcoming.map(asUpcoming) : [])], [track, upcoming]);
  const setVolume = (value) => {
    setDragged(value);
    const state = volumeTimer.current;
    clearTimeout(state.hold);
    state.hold = setTimeout(() => setDragged(null), VOLUME_HOLD);
    clearTimeout(state.send);
    const wait = Math.max(0, VOLUME_EVERY - (Date.now() - state.at));
    const go = () => {
      state.at = Date.now();
      send('setVolume', value);
    };
    if (wait) state.send = setTimeout(go, wait);
    else go();
  };
  const volume = dragged ?? device.volume;
  // Wer das Gerät ist, für Leiste und großen Player (Name in Grün neben dem Geräte-Knopf); dasselbe Objekt, solange es gleich bleibt
  const remote = useMemo(() => ({ id, name: device.name, kind: device.kind, tablet: device.tablet }), [id, device.name, device.kind, device.tablet]);
  const origin = useMemo(() => ({ label: 'Spielt auf', name: device.name }), [device.name]);
  const mirror = () => ({
    remote,
    queue,
    index: 0,
    track,
    playing: device.playing,
    volume,
    shuffle: device.shuffle === true,
    repeat: device.repeat || 'off',
    sleep: null,
    error: null,
    analyser,
    origin,
    video: null,
    videoActive: false,
    toggle: () => send(device.playing ? 'pause' : 'play'),
    next: () => send('next'),
    previous: () => send('previous'),
    seek: (seconds) => send('seek', seconds),
    setVolume,
    toggleMute: () => {
      setDragged(null);
      send('setVolume', device.volume > 0 ? 0 : audible.current);
    },
    toggleShuffle: ifQueue(() => send('toggleShuffle')),
    setRepeat: ifQueue((mode) => send('setRepeat', mode)),
    sleepIn: onlyThere,
    // Das Zielgerät prüft, ob an der Stelle noch dieser Titel steht
    jumpTo: ifQueue((i) => queue[i] && i > 0 && send('jumpTo', { id: queue[i].id, offset: i })),
    playNext: ifQueue((tracks) => queueOnDevice(id, 'next', tracks, castTrack)),
    addToQueue: ifQueue((tracks) => queueOnDevice(id, 'end', tracks, castTrack)),
    removeFromQueue: ifQueue((i) => queue[i] && i > 0 && send('removeFromQueue', { id: queue[i].id, offset: i })),
    moveInQueue: onlyThere,
    clearUpcoming: onlyThere,
    clearQueue: onlyThere,
    // Ohne Kennung (altes Gerät) gibt es keinen Titel, den man hier als Favorit merken könnte
    ...(!info.id && { toggleFavorite: onlyThere }),
  });
  return { mirror, progress: { position, duration } };
}

// Legt die Oberfläche des Players auf ein anderes Gerät: Alles darin (Leiste, großer Player) zeigt und steuert es.
// device muss einen Titel haben.
export function RemoteMirror({ device, children }) {
  const { mirror, progress } = useRemoteMirror(device);
  return (
    <PlayerMirror mirror={mirror} progress={progress}>
      {children}
    </PlayerMirror>
  );
}
