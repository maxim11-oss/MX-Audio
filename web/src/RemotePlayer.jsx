// MX Connect: Die Oberfläche des Players (Leiste unten, Mini-Player, großer Player) zeigt auf Wunsch ein anderes Gerät.
// Sie ist dieselbe wie für die eigene Wiedergabe; Titel, Stelle und Zustand kommen vom anderen Gerät (devices.js),
// und die Knöpfe schicken ihm Befehle. useRemoteMirror baut dafür das Player-Objekt, RemoteMirror legt es um die Kinder.
// Das Objekt bleibt dasselbe, solange sich am Gerät nichts ändert, was man sieht (die Stelle zählt nicht dazu).
import { useEffect, useMemo, useRef, useState } from 'react';
import { castTrack, MirrorProgress, PlayerMirror } from './player.jsx';
import { clockPosition, followClock } from './player/progress.js';
import { queueOnDevice, steer } from './devices.js';
import { notice } from './toast.js';
import './remote-player.css';

// Die Stelle im Titel läuft zwischen zwei Abfragen von selbst weiter. Eigener Baustein: Die Uhr zeichnet nur neu, wer
// die Stelle anzeigt, nicht die ganze Warteschlange.
function Ticking({ device, children }) {
  const [, tick] = useState(0);
  const base = useRef(null);
  base.current = followClock(base.current, device, Date.now());
  useEffect(() => {
    if (!device.playing) return undefined;
    // Verborgen sieht sie niemand; bei der Rückkehr stimmt sie sofort (sie wird aus der Uhrzeit gerechnet)
    const beat = () => document.hidden || tick((n) => n + 1);
    const timer = setInterval(beat, 500);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [device.playing]);
  const position = clockPosition(base.current, Date.now());
  return (
    <MirrorProgress position={Math.min(device.duration || position, position)} duration={device.duration}>
      {children}
    </MirrorProgress>
  );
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

// Das Player-Objekt für ein anderes Gerät. Solange der Hook eingebunden ist, trägt body die Klassen mx-remote (verbirgt,
// was nur am Gerät selbst geht), mx-remote-old (ältere App ohne Warteschlange) und mx-remote-edit (die Warteschlange
// lässt sich von hier umsortieren und leeren).
function useRemoteMirror(device) {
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
  // Meldet das Gerät keine Warteschlange, hat es eine ältere App und kennt die Befehle dazu nicht
  const queueKnown = Array.isArray(device.upcoming);
  const queueEdit = queueKnown && device.queueEdit === true;
  useEffect(() => {
    document.body.classList.add('mx-remote');
    return () => document.body.classList.remove('mx-remote');
  }, []);
  // Für remote-player.css: Bei einer älteren App bleiben Zufall, Wiederholen und Warteschlange verborgen
  useEffect(() => {
    document.body.classList.toggle('mx-remote-old', !queueKnown);
    document.body.classList.toggle('mx-remote-edit', queueEdit);
    return () => document.body.classList.remove('mx-remote-old', 'mx-remote-edit');
  }, [queueKnown, queueEdit]);
  // Titel und Warteschlange bleiben dasselbe Objekt, solange sich nichts daran ändert (Ansichten zeichnen sonst bei jedem Takt neu)
  const info = device.track;
  const duration = device.duration;
  const track = useMemo(() => asTrack({ track: info, duration }), [info, duration]);
  const upcoming = device.upcoming;
  const queue = useMemo(() => [track, ...(Array.isArray(upcoming) ? upcoming.map(asUpcoming) : [])], [track, upcoming]);
  const volume = dragged ?? device.volume;
  // Wer das Gerät ist, für Leiste und großen Player (Name in Grün neben dem Geräte-Knopf); dasselbe Objekt, solange es gleich bleibt
  const remote = useMemo(() => ({ id, name: device.name, kind: device.kind, tablet: device.tablet }), [id, device.name, device.kind, device.tablet]);
  const origin = useMemo(() => ({ label: 'Spielt auf', name: device.name }), [device.name]);

  // Die Befehle: einmal gebaut; was sie brauchen (Warteschlange, Lautstärke …), lesen sie beim Antippen von hier
  const now = useRef(null);
  now.current = { device, queue, queueKnown, queueEdit };
  const actions = useMemo(() => {
    // Wer ein anderes Gerät hier steuert, hat es gewählt (wie bei Spotify): Es bleibt in Leiste und großem Player, auch
    // pausiert. Sonst zeigte activeDevice es nur, solange es spielt, und nach „Pause“ ließe es sich hier nicht fortsetzen.
    const send = (name, arg) => steer(id, name, arg);
    const needsUpdate = () => notice('Das Gerät braucht ein Update.', 2500);
    // Mit Warteschlange: nur der Befehl bei bekannter Warteschlange, sonst der Hinweis
    const ifQueue = (run) => (...args) => (now.current.queueKnown ? run(...args) : needsUpdate());
    const ifEdit = (run) => (...args) => (now.current.queueEdit ? run(...args) : needsUpdate());
    // Das Zielgerät prüft, ob an der Stelle noch dieser Titel steht
    const at = (i) => (i > 0 && now.current.queue[i] ? { id: now.current.queue[i].id, offset: i } : null);
    const clear = ifEdit(() => send('clearQueue'));
    return {
      toggle: () => send(now.current.device.playing ? 'pause' : 'play'),
      next: () => send('next'),
      previous: () => send('previous'),
      seek: (seconds) => send('seek', seconds),
      setVolume: (value) => {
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
      },
      toggleMute: () => {
        setDragged(null);
        send('setVolume', now.current.device.volume > 0 ? 0 : audible.current);
      },
      toggleShuffle: ifQueue(() => send('toggleShuffle')),
      setRepeat: ifQueue((mode) => send('setRepeat', mode)),
      sleepIn: onlyThere,
      jumpTo: ifQueue((i) => at(i) && send('jumpTo', at(i))),
      playNext: ifQueue((tracks) => queueOnDevice(id, 'next', tracks, castTrack)),
      addToQueue: ifQueue((tracks) => queueOnDevice(id, 'end', tracks, castTrack)),
      removeFromQueue: ifQueue((i) => at(i) && send('removeFromQueue', at(i))),
      moveInQueue: ifEdit((from, to) => from !== to && to > 0 && at(from) && send('moveInQueue', { ...at(from), to })),
      clearUpcoming: clear,
      clearQueue: clear,
    };
  }, [id]);

  return useMemo(
    () => ({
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
      ...actions,
      // Ohne Kennung (altes Gerät) gibt es keinen Titel, den man hier als Favorit merken könnte
      ...(!info.id && { toggleFavorite: onlyThere }),
    }),
    [remote, queue, track, device.playing, volume, device.shuffle, device.repeat, origin, actions, info.id]
  );
}

// Legt die Oberfläche des Players auf ein anderes Gerät: Alles darin (Leiste, großer Player) zeigt und steuert es.
// device muss einen Titel haben.
export function RemoteMirror({ device, children }) {
  const mirror = useRemoteMirror(device);
  return (
    <PlayerMirror mirror={mirror}>
      <Ticking device={device}>{children}</Ticking>
    </PlayerMirror>
  );
}
