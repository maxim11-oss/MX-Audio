import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api, cover, isNative, jf, reachability, streamUrl } from './api.js';
import { dropBroken, isDownloaded, loadFavoriteVersions, localAudio } from './offline.js';
import { heartPlan, heartState, versionIndex } from './sameSong.js';
import { eqPeakDb } from './eqMath.js';
import * as spotify from './spotify.js';
import * as youtube from './youtube.js';
import { afterLook, claimStand, lookFirst, playOnTarget, queueOnTarget, steer, steered, useSteered } from './devices.js';
import { castWindow, queueTargetIndex, upcomingShort } from './devicesClaim.js';
import { coverColorsOn } from './theme.js';
import { measureCover } from './tint.js';
import { createChangeWriter, createLazyWriter } from './saveLater.js';
import { notice, noticeAction } from './toast.js';
import { STALL_MS, nextPlayable, nextStep, troubleKind } from './playTrouble.js';
import { heardEnough } from './heard.js';
import { announceHeard } from './heardPlays.js';
import { createListened, playedSeconds, reportOnClose } from './listen.js';
import { levelFactor, albumInOrder } from './level.js';
import { GAPLESS_LEAD, nextLead, deckReady } from './gapless.js';
import { artistsFromItem, tidyArtists } from './artistNames.js';
import { warmCover } from './CoverSwap.jsx';
import { playlistsChanged } from './playlistArt.jsx';

const PlayerContext = createContext(null);
const ProgressContext = createContext({ position: 0, duration: 0 });
export const usePlayer = () => useContext(PlayerContext);

// usePlayer() zeichnet eine Ansicht bei jeder Änderung am Player neu (Titel, Pause, Lautstärke, Warteschlange …).
// Für Listen und Seiten ist das zu teuer. Sie holen sich deshalb nur ihren Ausschnitt:
//   const albumId = usePlayerValue((p) => p.track?.albumId);
// Die Ansicht zeichnet erst neu, wenn sich genau dieser Wert ändert. Die Auswahl muss einen einfachen Wert oder
// ein Objekt liefern, das zwischen zwei Aufrufen dasselbe bleibt (kein neu gebautes Objekt).
const StoreContext = createContext(null);
export function usePlayerValue(select) {
  const hub = useContext(StoreContext);
  return useSyncExternalStore(hub.subscribe, () => select(hub.value));
}
// Die Funktionen des Players (abspielen, einreihen, Favorit …) als ein Objekt, das sich nie ändert: Wer nur
// etwas auslöst, zeichnet bei Änderungen am Player gar nicht neu.
const ActionsContext = createContext(null);
export const usePlayerActions = () => useContext(ActionsContext);
const ACTIONS = [
  'setEq', 'setVolume', 'setRepeat', 'toggle', 'next', 'previous', 'seek', 'playTracks', 'playNext', 'addToQueue', 'jumpTo', 'removeFromQueue',
  'moveInQueue', 'clearUpcoming', 'clearQueue', 'toggleShuffle', 'startRadio', 'toggleFavorite', 'markFavorite', 'sleepIn', 'toggleMute', 'setVideoMode', 'setNormalize', 'setCrossfade',
];
// Position und Dauer ändern sich mehrmals pro Sekunde – nur wer sie anzeigt, liest sie hier
export const useProgress = () => useContext(ProgressContext);

// Speicher für usePlayerValue: hält den aktuellen Stand und sagt den Abonnenten Bescheid, sobald er sich ändert.
// Dazu die Funktionen als ein Objekt, das sich nie ändert: Jede ruft die jeweils aktuelle Fassung auf.
function useHub(value) {
  const hub = useRef(null);
  if (!hub.current) {
    const listeners = new Set();
    hub.current = {
      value: null,
      listeners,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }
  hub.current.value = value;
  useLayoutEffect(() => {
    hub.current.listeners.forEach((listener) => listener());
  }, [value]);
  const actions = useMemo(() => Object.fromEntries(ACTIONS.map((name) => [name, (...args) => hub.current.value[name](...args)])), []);
  return [hub.current, actions];
}

function PlayerContexts({ value, progress, hub, actions, children }) {
  return (
    <PlayerContext.Provider value={value}>
      <StoreContext.Provider value={hub}>
        <ActionsContext.Provider value={actions}>
          <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
        </ActionsContext.Provider>
      </StoreContext.Provider>
    </PlayerContext.Provider>
  );
}

// MX Connect: Dieselbe Oberfläche zeigt ein anderes Gerät. mirror: was dort anders ist als hier (gemerktes Objekt)
// Die Stelle im Titel kommt von MirrorProgress darin, damit die laufende Uhr nur trifft, wer sie anzeigt.
export function PlayerMirror({ mirror, children }) {
  const real = useContext(PlayerContext);
  // Dasselbe Objekt, solange sich hier und dort nichts ändert: Sonst zeichnete jeder Takt der Uhr alles neu
  const value = useMemo(() => ({ ...real, ...mirror }), [real, mirror]);
  const [hub, actions] = useHub(value);
  return (
    <PlayerContext.Provider value={value}>
      <StoreContext.Provider value={hub}>
        <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>
      </StoreContext.Provider>
    </PlayerContext.Provider>
  );
}
export function MirrorProgress({ position, duration, children }) {
  const value = useMemo(() => ({ position, duration }), [position, duration]);
  return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
}

export const REPEAT_NEXT = { off: 'all', all: 'one', one: 'off' };
export const REPEAT_LABEL = { off: 'Wiederholen: aus', all: 'Wiederholen: alle', one: 'Wiederholen: dieser Titel' };

// In der Android-App: Zurück-Taste, Benachrichtigung mit Knöpfen, Sperrbildschirm
const android = isNative ? import('./native/android.js').catch(() => null) : null;

// Was offline zu Ende gehört wurde und noch an Jellyfin (und damit Last.fm) muss
const LATER_KEY = 'musikapp.laterReports';
function laterReport(body) {
  try {
    const list = JSON.parse(localStorage.getItem(LATER_KEY) || '[]');
    list.push(body);
    localStorage.setItem(LATER_KEY, JSON.stringify(list.slice(-300)));
  } catch {
    // Ohne Speicher geht diese Meldung verloren
  }
}

// Wer länger als so viel pausiert, hat die Wiedergabe für Jellyfin beendet; beim Weiterhören beginnt eine neue
const PAUSE_STOP_MS = 60000;

const SESSION_KEY = 'musikapp.session';
const SESSION_LIMIT = 500;
// Die Stelle im Titel liegt separat und klein ({ id, at }); die Warteschlange ändert sich selten und ist groß
const SESSION_POS_KEY = 'musikapp.sessionPos';

const stored = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
};
const storeText = (key, text) => {
  try {
    localStorage.setItem(key, text);
  } catch {
    // Voller oder gesperrter Speicher darf die Wiedergabe nicht stören
  }
};
const store = (key, value) => storeText(key, JSON.stringify(value));

// Die gemerkte Sitzung. Das Format bleibt das alte ({ queue, index, position }); eine neuere Stelle aus dem
// kleinen Schlüssel gilt nur, wenn sie zum gemerkten Titel gehört.
function readSession() {
  const session = stored(SESSION_KEY, null);
  const pos = stored(SESSION_POS_KEY, null);
  if (session?.queue?.length && pos && Number.isFinite(pos.at) && session.queue[session.index ?? 0]?.id === pos.id) {
    return { ...session, position: pos.at };
  }
  return session;
}

// Der Browser verweigert das Abspielen ohne Berührung der Seite (nach "load" von einem anderen Gerät): Der Titel
// bleibt geladen und pausiert, ein Tipp auf den Hinweis startet ihn
function blockedHint(err) {
  if (err?.name !== 'NotAllowedError') return;
  noticeAction('Zum Abspielen hier tippen', 'Abspielen', () => window.musikapp?.toggle(), 10000);
}

// Umziehen auf ein anderes Gerät (social/devices.js): höchstens so viele Titel, nur diese Felder, alles gekürzt.
// Spotify-Titel und lokale Dateien dieses PCs gehen nicht mit, weil das andere Gerät sie nicht spielen könnte.
const CAST_LIMIT = 100;
const castText = (value, max) => String(value ?? '').slice(0, max);
export function castTrack(t) {
  if (!t || t.spotify || t.local || typeof t.id !== 'string' || typeof t.name !== 'string') return null;
  return {
    id: t.id,
    name: castText(t.name, 150),
    artist: castText(t.artist, 150),
    mainArtist: castText(t.mainArtist, 100),
    album: castText(t.album, 150),
    albumId: t.albumId || null,
    artistId: t.artistId || null,
    imageId: t.imageId || null,
    durationMs: Number.isFinite(t.durationMs) ? t.durationMs : 0,
    favorite: Boolean(t.favorite),
    hasLyrics: Boolean(t.hasLyrics),
    gainDb: Number.isFinite(t.gainDb) ? t.gainDb : null,
    albumGainDb: Number.isFinite(t.albumGainDb) ? t.albumGainDb : null,
  };
}

// Jellyfin-Eintrag → das, was der Player braucht
export function toTrack(item) {
  // Spotify-Titel bringen die Felder des Players schon mit (siehe toItem in spotify.js)
  if (item.spotify) return item;
  const artists = artistsFromItem(item);
  const names = (artists.length ? artists : tidyArtists((item.Artists || []).map((name) => ({ id: null, name })))).map((a) => a.name);
  return {
    id: item.Id,
    name: item.Name,
    artist: names.join(', ') || item.AlbumArtist || '',
    // Nur der erste Name: Windows, Android und damit Scrobbler sehen sonst "A, B" als einen einzigen Künstler
    mainArtist: names[0] || item.AlbumArtist || '',
    album: item.Album || '',
    albumId: item.AlbumId || null,
    // Gehört immer zu mainArtist; ein aus einem Sammelnamen gelöster Künstler ohne Id wird beim Klick über den Namen gesucht
    artistId: artists.length ? artists[0].id : item.ArtistItems?.[0]?.Id || item.AlbumArtists?.[0]?.Id || null,
    // Alle Künstler einzeln mit Id, in der Reihenfolge von Jellyfin (für die Links im Player, siehe ArtistLinks.jsx).
    // Fehlt das Feld (Jellyfin ohne ArtistItems, gemerkte Sitzung), gilt der Weg über artist und artistId.
    ...(artists.length ? { artists } : {}),
    imageId: item.AlbumPrimaryImageTag ? item.AlbumId : item.ImageTags?.Primary ? item.Id : null,
    durationMs: item.RunTimeTicks ? item.RunTimeTicks / 10000 : 0,
    favorite: Boolean(item.UserData?.IsFavorite),
    hasLyrics: Boolean(item.HasLyrics),
    // Jellyfins Messwert: um so viele Dezibel müsste der Titel lauter (+) oder leiser (−) werden
    gainDb: typeof item.NormalizationGain === 'number' ? item.NormalizationGain : null,
    // Der Messwert des ganzen Albums (Jellyfin: AlbumNormalizationGain), gilt beim Hören eines Albums in Reihenfolge
    albumGainDb: typeof item.AlbumNormalizationGain === 'number' ? item.AlbumNormalizationGain : null,
    // Aus einem Ordner auf diesem PC (localMusic.js): Jellyfin kennt ihn nicht
    ...(item.local && { local: true }),
  };
}

// Klangregler: fünf Bänder von Bass bis Höhen, Werte in Dezibel
export const EQ_BANDS = [
  { label: 'Bass', hz: 60, type: 'lowshelf' },
  { label: 'Tiefe Mitten', hz: 250, type: 'peaking' },
  { label: 'Mitten', hz: 1000, type: 'peaking' },
  { label: 'Präsenz', hz: 4000, type: 'peaking' },
  { label: 'Höhen', hz: 12000, type: 'highshelf' },
];
export const EQ_PRESETS = [
  ['Neutral', [0, 0, 0, 0, 0]],
  ['Mehr Bass', [6, 3, 0, 0, 0]],
  ['Klarer', [0, -1, 0, 3, 5]],
  ['Stimme', [-3, -1, 3, 4, 0]],
  ['Leise hören', [5, 1, -1, 1, 4]],
  ['Mein Klang', [5, -9, -3, 0, -1]],
  ['Sub + Center', [4, -3, 0, -1, -2]],
];

const EQ_Q = 1;
// Faktor, um den der Pegel vor dem Klangregler sinkt: genau so viel, wie die Regler zusammen anheben
const eqHeadroom = (values, sampleRate) => Math.pow(10, -eqPeakDb(EQ_BANDS, values, sampleRate, EQ_Q) / 20);

// Reglerwerte der Audiokette nie hart setzen: Ein Sprung des Wertes ist ein Knacken (bei Lautstärke, Klangregler,
// Pegel), und im Hintergrund, wo Zeitgeber gedrosselt laufen, fiele jede von Hand gerechnete Rampe stufig aus.
// setTargetAtTime läuft im Audio-Thread und ist davon unabhängig. tau 0.015 s: nach etwa 50 ms am Ziel.
const rampTo = (param, value, context, tau = 0.015) => {
  param.cancelScheduledValues(context.currentTime);
  param.setTargetAtTime(value, context.currentTime, tau);
};

// Weicher Begrenzer am Ausgang (WaveShaper, ohne Verzögerung und ohne Lautstärkeänderung): bis 0,8 bleibt das Signal
// unberührt, darüber läuft es sanft gegen 1. Beim Überblenden addieren sich zwei Titel (Gleichleistungskurve:
// bis zu +3 dB), und ein angehobener Klangregler kann trotz Headroom einzelne Spitzen über 1 schieben; ohne
// Begrenzer klippt das hart am Ausgang. Eingang 0,5-fach, damit Werte bis 2 noch in der Kurve liegen.
const LIMIT_KNEE = 0.8;
const limiterCurve = () =>
  Float32Array.from({ length: 4097 }, (_, i) => {
    const x = ((i / 4096) * 2 - 1) * 2;
    const a = Math.abs(x);
    const y = a <= LIMIT_KNEE ? a : LIMIT_KNEE + (1 - LIMIT_KNEE) * Math.tanh((a - LIMIT_KNEE) / (1 - LIMIT_KNEE));
    return Math.sign(x) * y;
  });


function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Überblenden: so viele Sekunden laufen zwei Titel ineinander (0: lückenlos aneinander)
export const CROSSFADE_CHOICES = [0, 2, 4, 6, 8, 12];
// So früh vor dem Ende lädt das zweite Deck den nächsten Titel vor
const PRELOAD_SECONDS = 20;

// Gleiche Lautheit beim Überblenden: Der alte Titel wird mit dem Kosinus leiser, der neue mit dem Sinus lauter
const fadeCurve = (rising) => Float32Array.from({ length: 64 }, (_, i) => (rising ? Math.sin : Math.cos)((i / 63) * (Math.PI / 2)));

// Bilder, die schon im Hintergrund angefordert wurden
const warmed = new Set();

export function PlayerProvider({ children }) {
  // Zwei <audio>-Decks: Eines spielt (audioRef zeigt darauf), das andere lädt den nächsten Titel vor und
  // übernimmt am Ende des laufenden, beim Überblenden für ein paar Sekunden gleichzeitig
  const audioRef = useRef(null);
  const deckA = useRef(null);
  const deckB = useRef(null);
  const deckGains = useRef(new Map());
  // handoff: Id des Titels, den das andere Deck schon übernommen hat; fading: das Deck, das gerade ausklingt
  const handoff = useRef(null);
  const fading = useRef(null);
  const fadeTimer = useRef(null);
  const analyserRef = useRef(null);
  const contextRef = useRef(null);
  const gainRef = useRef(null);
  const filtersRef = useRef([]);
  const headroomRef = useRef(null);
  // Angleichen je Deck: Beim Überblenden klingt der alte Titel mit seinem eigenen Pegel aus, der neue kommt mit seinem
  // (ein gemeinsamer Regler risse den auslaufenden Titel auf den Pegel des neuen). Deck → Regler
  const deckLevels = useRef(new Map());
  const levelValue = useRef(1);
  // Albumwert statt Titelwert beim Hören eines ganzen Albums in Reihenfolge (level.js)
  const albumModeRef = useRef(false);
  const playStamp = useRef(0);
  const startLead = useRef(GAPLESS_LEAD);
  // Spotify-Titel spielt Spotifys eigener Player, nicht das <audio> unten. uri: der geladene Titel; loaded:
  // ob er dort schon angefordert ist; started/first: ab wann und mit welchem Titel er läuft; at/stamp: die
  // zuletzt gemeldete Stelle, von der aus die Anzeige weiterzählt
  const sp = useRef({ uri: null, loaded: false, started: false, first: null, stale: null, paused: true, wantPause: false, at: 0, stamp: 0 });
  // Musikvideo von YouTube statt der Datei (youtube.js). owns: das Video spielt gerade diesen Titel, die
  // Datei ruht; trackId/videoId: was geladen ist; at/length: Stelle und Länge im Video; paused: ob es steht
  const vid = useRef({ owns: false, trackId: null, videoId: null, at: 0, length: 0, paused: true });
  // Ob der zuletzt geladene Titel gleich spielen soll, und welche Ladung die neueste ist (heruntergeladene
  // Titel kommen einen Augenblick später, siehe Titelwechsel)
  const startWanted = useRef(false);
  const srcTurn = useRef(0);
  // Störung bei der Wiedergabe (playTrouble.js): Versuche für diesen Titel, übersprungene in Folge, was als Nächstes ansteht
  const trouble = useRef({ wants: false, tries: 0, skips: 0, timer: 0, stall: 0, run: null });
  const positionRef = useRef(0);
  const shownAt = useRef(0);
  const trackRef = useRef(null);
  const endedRef = useRef(() => {});

  // Was beim letzten Mal lief, steht nach dem Neuladen wieder bereit – pausiert an derselben Stelle
  const saved = useRef(readSession()).current;
  const restoring = useRef(Boolean(saved?.queue?.length));
  const restored = useRef(null);
  // Von einem anderen Gerät hergeschickt (load): Titel, Stelle und ob er gleich spielen soll. Gilt wie die
  // Wiederherstellung, nur dass der Titel auf Wunsch gleich losspielt.
  const pendingLoad = useRef(null);

  const [queue, setQueue] = useState(() => (restoring.current ? saved.queue : []));
  const [index, setIndex] = useState(() => (restoring.current ? Math.min(saved.index ?? 0, saved.queue.length - 1) : -1));
  // Woher die laufende Reihe kommt, für den Kopf des großen Players ("Aus der Playlist · Liked Songs"), die Abspielknöpfe
  // und die Bibliothek (playsFrom.js); options.from = { label, name, type, id } beim Abspielen, sonst null
  const [origin, setOrigin] = useState(() => (restoring.current && saved.origin?.label ? saved.origin : null));
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => stored('musikapp.volume', 0.8));
  const [repeat, setRepeat] = useState(() => stored('musikapp.repeat', 'off'));
  const [shuffle, setShuffle] = useState(() => stored('musikapp.shuffle', false));
  const [normalize, setNormalize] = useState(() => stored('musikapp.normalize', false));
  // Zählt Sprünge im Titel, damit der Discord-Status die Restzeit neu setzt
  const [jumps, setJumps] = useState(0);
  const [crossfade, setCrossfade] = useState(() => (CROSSFADE_CHOICES.includes(stored('musikapp.crossfade', 0)) ? stored('musikapp.crossfade', 0) : 0));
  const [favorites, setFavorites] = useState({});
  // Alle Versionen mit Herz (Single und Album desselben Songs, sameSong.js): Ein Herz auf einer gilt für alle
  const [versions, setVersions] = useState(() => versionIndex(null));
  const heartsSaving = useRef(0); // laufende Speichervorgänge: Solange einer läuft, gilt die Liste von Jellyfin noch nicht
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadFavoriteVersions()
        .then((data) => {
          if (!alive) return;
          // Unvollständige Liste (mehr Favoriten als geladen): dann zählt weiter, was der Titel selbst mitbringt
          const known = !(data.TotalRecordCount > (data.Items || []).length);
          setVersions(versionIndex(data.Items, { known }));
          // Jellyfin hat das Wort: Was dieses Gerät sich gemerkt hat, gilt nicht mehr (Spotify-Titel behalten es)
          if (known && !heartsSaving.current) setFavorites((f) => Object.fromEntries(Object.entries(f).filter(([id]) => !/^[0-9a-f]{32}$/.test(id))));
        })
        .catch(() => {});
    const changed = (e) => e.detail?.favorites && load();
    load();
    window.addEventListener('app:playlists-changed', changed);
    return () => {
      alive = false;
      window.removeEventListener('app:playlists-changed', changed);
    };
  }, []);
  const [sleep, setSleep] = useState(null);
  const [error, setError] = useState(null);
  const [eq, setEqState] = useState(() => {
    const saved = stored('musikapp.eq', null);
    return Array.isArray(saved) && saved.length === EQ_BANDS.length ? saved : EQ_BANDS.map(() => 0);
  });
  const eqRef = useRef(eq);

  const volumeRef = useRef(volume);
  const lastVolume = useRef(volume || 0.8);
  const orderRef = useRef(queue); // Reihenfolge ohne Zufall, um sie wiederherstellen zu können
  const sleepRef = useRef(null);
  const reported = useRef(null);
  // Gehörte Zeit des gemeldeten Titels ({ id, listened }), die Id, deren Hörzeit nach einer langen Pause weiterläuft,
  // das letzte Ende, das unterwegs ist, und der Zeitgeber für „lange Pause“
  const listen = useRef(null);
  const keepListen = useRef(null);
  const pendingStop = useRef(null);
  const pauseTimer = useRef(0);

  const track = queue[index] || null;
  trackRef.current = track;

  // Hat ein Titel aus Jellyfin kein Cover, sucht der eingebaute Server dasselbe Album in öffentlichen Katalogen
  // (Spotify, Apple Music). Gezeigt wird es überall, wo der laufende Titel erscheint; die Warteschlange behält
  // den Titel, wie er war.
  const [publicCovers, setPublicCovers] = useState({});
  const coverKey = track && !track.imageId && !track.spotify && !isNative ? `${track.artist}|${track.album || track.name}` : null;
  useEffect(() => {
    if (!coverKey || coverKey in publicCovers) return;
    const query = new URLSearchParams({ artist: track.artist, album: track.album, title: track.name });
    api(`/covers/find?${query}`)
      .then((data) => setPublicCovers((known) => ({ ...known, [coverKey]: data?.url || null })))
      .catch(() => setPublicCovers((known) => ({ ...known, [coverKey]: null })));
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (coverKey && publicCovers[coverKey] ? { ...track, imageId: publicCovers[coverKey] } : track), [track, coverKey, publicCovers]);

  // Musikvideos: Ist der Schalter an und gibt es zum Titel ein Video, spielt das Video mit seinem eigenen Ton
  // statt der Datei. Gesucht wird für den laufenden und schon für den nächsten Titel (server/videos.js);
  // videos[Titel-Id] ist eine Liste (leer: keins gefunden), fehlt der Eintrag, läuft die Suche noch.
  // Lässt YouTube ein Video nicht eingebettet zu, kommt das nächste der Liste dran (videoSkips).
  const [videoMode, setVideoModeState] = useState(() => stored('musikapp.video', false));
  const setVideoMode = useCallback((on) => {
    setVideoModeState(on);
    store('musikapp.video', on);
  }, []);
  const [videos, setVideos] = useState({});
  const [videoSkips, setVideoSkips] = useState({});
  const asked = useRef(new Set());
  const upcoming = queue[index + 1] || null;
  useEffect(() => {
    // In der Handy-App gibt es keine Musikvideos (Maxims Wahl): dort wird gar nicht erst gesucht
    if (isNative) return;
    // Den nächsten Titel nur vorab suchen, wenn Videos an sind; sonst nur den laufenden (für den Umschalter)
    for (const item of videoMode ? [track, upcoming] : [track]) {
      if (!item || item.spotify || asked.current.has(item.id)) continue;
      asked.current.add(item.id);
      const query = new URLSearchParams({ artist: item.mainArtist || item.artist, title: item.name, length: String(Math.round((item.durationMs || 0) / 1000)) });
      api(`/videos/find?${query}`)
        .then((data) => setVideos((known) => ({ ...known, [item.id]: data?.videos || [] })))
        .catch(() => {
          // Beim nächsten Mal neu versuchen (YouTube nicht erreichbar)
          asked.current.delete(item.id);
          setVideos((known) => ({ ...known, [item.id]: [] }));
        });
    }
  }, [track?.id, upcoming?.id, videoMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const videoFor = track && !track.spotify && !isNative ? videos[track.id]?.[videoSkips[track.id] || 0] || null : null;
  const videoWanted = videoMode ? videoFor : null;

  const startSpotify = useCallback((item, ms = 0) => {
    const state = sp.current;
    // Was vom vorigen Titel noch nachkommt, zählt nicht als Stand des neuen
    Object.assign(state, { stale: state.uri === item.id ? null : state.first, uri: item.id, loaded: true, started: false, first: null, paused: true, wantPause: false, at: ms, stamp: performance.now() });
    setError(null);
    spotify.play(item.id, ms).catch((err) => {
      if (sp.current.uri !== item.id) return;
      sp.current.loaded = false;
      setPlaying(false);
      setError(err.message);
    });
  }, []);

  const spareDeck = () => (audioRef.current === deckA.current ? deckB.current : deckA.current);
  // Ein Deck leeren, damit es nichts mehr lädt oder spielt
  const emptyDeck = (deck) => {
    deck.pause();
    deck.removeAttribute('src');
    deck.load();
    delete deck.dataset.track;
  };
  // Die Lautstärke der beiden Decks: von from nach to überblenden, über seconds Sekunden (0: sofort umschalten)
  const fadeDecks = useCallback((from, to, seconds) => {
    const context = contextRef.current;
    const out = deckGains.current.get(from)?.gain;
    const into = deckGains.current.get(to)?.gain;
    if (!context || !out || !into) return;
    const now = context.currentTime;
    out.cancelScheduledValues(now);
    into.cancelScheduledValues(now);
    if (seconds > 0) {
      out.setValueCurveAtTime(fadeCurve(false), now, seconds);
      into.setValueCurveAtTime(fadeCurve(true), now, seconds);
    } else {
      into.setValueAtTime(1, now);
    }
  }, []);
  // Ein Wechsel von Hand (Klick, Weiter, Zurück) beendet ein laufendes Überblenden sofort
  const stopFading = useCallback(() => {
    clearTimeout(fadeTimer.current);
    const old = fading.current;
    fading.current = null;
    if (old) emptyDeck(old);
    const spare = spareDeck();
    if (spare && !spare.paused) emptyDeck(spare);
    const context = contextRef.current;
    for (const [deck, gain] of deckGains.current) {
      gain.gain.cancelScheduledValues(context.currentTime);
      gain.gain.setValueAtTime(deck === audioRef.current ? 1 : 0, context.currentTime);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Jellyfin erfährt nur von Titeln aus der eigenen Bibliothek. Läuft das Video, zählt die Stelle im Video,
  // umgerechnet auf die Länge der Datei: Am Ende des Videos steht der Titel am Ende, und die Last.fm- und
  // ListenBrainz-Plugins von Jellyfin scrobbeln ihn wie sonst auch.
  // finished: der Titel lief von selbst bis ans Ende und wird gerade ausgeblendet (die Stelle liegt dann bis zu
  // 12 Sekunden vor dem Ende, zählt aber als durchgehört).
  // Die Meldung zu einem Titel: der Rumpf für Jellyfin und ob der Titel als gehört zählt. Gerechnet wird mit der gehörten
  // Zeit (listen.js), nicht mit der Stelle: Auf 95 % gespult ist nicht gehört.
  const reportBody = useCallback((event, item, paused = false, finished = false) => {
    const audio = audioRef.current;
    const v = vid.current;
    const length = (item.durationMs || 0) / 1000;
    const seconds = v.owns && v.trackId === item.id && v.length ? (Math.min(v.at, v.length) / v.length) * length : audio?.currentTime || 0;
    // Ohne Zähler (kein Start gemeldet) bleibt nur die Stelle
    const tracked = listen.current?.id === item.id;
    const listened = tracked ? listen.current.listened.seconds : seconds;
    // Abgebrochen: 0:00 melden, damit Last.fm und ListenBrainz nicht scrobbeln (heard.js)
    const counts = heardEnough(playedSeconds({ listened, position: seconds, length, finished }), length);
    const at = event === 'stop' && counts ? Math.max(seconds, listened) : seconds;
    return { counts, body: { itemId: item.id, positionMs: event === 'stop' && !counts ? 0 : Math.round(at * 1000), paused } };
  }, []);
  // keep: Pause lang genug für ein eigenes Ende. Die gehörte Zeit bleibt dann stehen, damit der Rest nach dem
  // Weiterhören dazugezählt wird (sonst zählte ein Titel mit längerer Pause nie).
  const report = useCallback((event, item, paused = false, finished = false, keep = false) => {
    if (item.spotify || item.local) return;
    if (event === 'start') {
      // Neue Wiedergabe: neue Hörzeit. Nach einer langen Pause desselben Titels läuft die alte weiter.
      if (keepListen.current === item.id && listen.current?.id === item.id) listen.current.listened.jump();
      else listen.current = { id: item.id, listened: createListened() };
      keepListen.current = null;
    }
    const { counts, body } = reportBody(event, item, paused, finished);
    if (event === 'stop') {
      if (keep && !counts) keepListen.current = item.id;
      else {
        keepListen.current = null;
        if (listen.current?.id === item.id) listen.current = null;
      }
    }
    // Offline gehört: Das Ende merkt sich die App und meldet es nach, sobald Jellyfin wieder da ist (dann scrobbelt
    // es auch). Zwischenstände offline zählen nicht.
    if (reachability() === false) {
      if (event === 'stop') laterReport(body);
      return;
    }
    // Ein neuer Start wartet auf das Ende davor (Wiederholung desselben Titels): Jellyfin soll Ende und Anfang in der
    // richtigen Reihenfolge sehen
    const send = () => api(`/music/report/${event}`, { method: 'POST', body });
    const job = (event === 'start' && pendingStop.current ? pendingStop.current.then(send) : send())
      // Angekommen und von Jellyfin angenommen (der Server meldet Fehler ehrlich zurück): Erst jetzt zählt die offene
      // Album- oder Playlistseite den Titel mit (heardPlays.js)
      .then(() => event === 'stop' && counts && announceHeard(item.id))
      .catch((err) => {
        // Keine Antwort oder Jellyfin gerade weg: später nachmelden, sonst fehlt der Titel in Verlauf und Last.fm
        if (event === 'stop' && (err?.status === 0 || err?.status >= 500)) laterReport(body);
      });
    if (event === 'stop') pendingStop.current = job;
    return job;
  }, [reportBody]);
  // Die laufende Meldung beenden und vergessen: lange Pause, Abgabe an ein anderes Gerät. Beim Weiterhören meldet der
  // Player den Titel neu an.
  const closeSession = useCallback(
    (keep) => {
      clearTimeout(pauseTimer.current);
      const item = reported.current;
      if (!item) return;
      reported.current = null;
      report('stop', item, false, false, keep);
    },
    [report]
  );
  // Fenster zu: Die Meldung muss die Seite überleben (listen.js, reportOnClose)
  useEffect(() => {
    const onClose = () => {
      const item = reported.current;
      if (!item || item.spotify || item.local) return;
      reported.current = null;
      const { body } = reportBody('stop', item);
      if (reachability() === false) laterReport(body);
      else reportOnClose(body, { native: isNative, send: (url, init) => fetch(url, init), later: laterReport });
    };
    window.addEventListener('pagehide', onClose);
    return () => {
      window.removeEventListener('pagehide', onClose);
      clearTimeout(pauseTimer.current);
    };
  }, [reportBody]);
  // Nachgemeldet wird je Titel Start und Ende, damit Jellyfin eine ganze Wiedergabe sieht
  useEffect(() => {
    let running = false;
    const flush = async () => {
      if (running) return;
      running = true;
      try {
        // Eine Meldung nach der anderen; erst wenn sie angekommen ist, verschwindet sie aus der Ablage. Schließt jemand
        // die App mittendrin, geht so nichts verloren.
        for (let body = stored(LATER_KEY, [])[0]; body && reachability() !== false; body = stored(LATER_KEY, [])[0]) {
          try {
            await api('/music/report/start', { method: 'POST', body: { ...body, positionMs: 0 } });
            await api('/music/report/stop', { method: 'POST', body });
            // Nachgemeldet und gezählt (0:00 heißt abgebrochen): auch das zählt die offene Seite gleich mit
            if (body.positionMs > 0) announceHeard(body.itemId);
          } catch (err) {
            // Jellyfin ist wieder weg: beim nächsten Mal weiter. Lehnt es die Meldung selbst ab (Titel gelöscht), fällt sie weg.
            if (!(err?.status >= 400 && err.status < 500)) break;
          }
          store(LATER_KEY, stored(LATER_KEY, []).slice(1));
        }
      } finally {
        running = false;
      }
    };
    flush();
    window.addEventListener('app:reachability', flush);
    return () => window.removeEventListener('app:reachability', flush);
  }, []);

  // Neuer Titel: laden, abspielen, den alten bei Jellyfin abmelden
  useEffect(() => {
    const audio = audioRef.current;
    clearTimeout(trouble.current.timer);
    clearTimeout(trouble.current.stall);
    Object.assign(trouble.current, { tries: 0, run: null });
    clearTimeout(pauseTimer.current);
    if (reported.current && reported.current.id !== track?.id) {
      report('stop', reported.current);
      reported.current = null;
    }
    if (sp.current.uri && sp.current.uri !== track?.id) {
      spotify.pause();
      Object.assign(sp.current, { stale: sp.current.first, uri: null, loaded: false, started: false });
    }
    // Das andere Deck spielt diesen Titel schon (Überblenden oder lückenloser Übergang): nur noch melden
    if (track && handoff.current === track.id) {
      handoff.current = null;
      setError(null);
      setDuration(track.durationMs / 1000);
      reported.current = track;
      report('start', track);
      return;
    }
    handoff.current = null;
    stopFading();
    if (!track) {
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      setPosition(0);
      positionRef.current = 0;
      setDuration(0);
      return;
    }
    setError(null);
    setDuration(track.durationMs / 1000);
    // Der wiederhergestellte Titel startet nicht von selbst – auch nicht, wenn React diesen Effekt beim
    // Entwickeln zweimal ausführt
    if (pendingLoad.current && pendingLoad.current.id !== track.id) pendingLoad.current = null;
    const sent = pendingLoad.current;
    const resumed = Boolean(sent) || restoring.current || restored.current === track.id;
    // Auf einem frisch eingerichteten Gerät gibt es noch keine gespeicherte Sitzung
    const from = sent ? sent.position : saved?.position || 0;
    const at = resumed ? Math.max(0, track.durationMs ? Math.min(from, track.durationMs / 1000 - 5) : from) : 0;
    const wantPlay = sent ? sent.playing : !resumed;
    restoring.current = false;
    restored.current = resumed ? track.id : null;
    setPosition(at);
    positionRef.current = at;
    if (track.spotify) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      if (resumed) Object.assign(sp.current, { uri: track.id, loaded: false, started: false, paused: true });
      else startSpotify(track);
      return;
    }
    // Heruntergeladen: die Kopie auf dem Handy (offline.js), sonst von Jellyfin. Die Kopie kommt einen Augenblick
    // später; bis dahin merkt sich startWanted, ob der Titel gleich spielen soll (das Musikvideo fragt danach).
    startWanted.current = wantPlay;
    trouble.current.wants = wantPlay;
    if (sent && !wantPlay) {
      audio.pause();
      setPlaying(false);
    }
    const turn = (srcTurn.current += 1);
    const begin = (src) => {
      if (turn !== srcTurn.current) return;
      audio.src = src;
      if (resumed) audio.currentTime = at;
      if (wantPlay && !vid.current.owns) audio.play().catch(sent ? blockedHint : () => {});
    };
    if (isDownloaded(track.id)) localAudio(track.id).then((url) => begin(url || streamUrl(track.id)));
    else begin(streamUrl(track.id));
  }, [track?.id, report, startSpotify, stopFading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Was Spotifys Player meldet: Stelle, Pause, Ende des Titels, Fehler
  useEffect(
    () =>
      spotify.onState(({ state, error: problem }) => {
        const now = sp.current;
        if (!now.uri) return;
        if (problem) {
          now.loaded = false;
          setPlaying(false);
          setError(problem);
          return;
        }
        // Ohne Stand spielt ein anderes Gerät weiter; der nächste Druck auf Wiedergabe holt die Musik zurück
        if (!state) {
          Object.assign(now, { loaded: false, started: false, paused: true });
          setPlaying(false);
          return;
        }
        const uri = state.track_window?.current_track?.uri || null;
        if (!now.started) {
          if (state.paused || state.loading || (uri && uri === now.stale)) return;
          now.started = true;
          now.first = uri;
        } else if (uri && uri !== now.first) {
          // Spotify ist von sich aus zum nächsten Titel gegangen: Die Reihenfolge bestimmt MX Audio
          now.started = false;
          endedRef.current();
          return;
        }
        // Wo der Titel nach der letzten Meldung inzwischen sein müsste
        const reached = now.paused ? now.at : now.at + performance.now() - now.stamp;
        const length = state.duration || trackRef.current?.durationMs || 0;
        Object.assign(now, { paused: state.paused, at: state.position, stamp: performance.now() });
        positionRef.current = state.position / 1000;
        setPosition(positionRef.current);
        if (state.duration) setDuration(state.duration / 1000);
        setPlaying(!state.paused);
        // Am Ende eines Titels hält Spotify an und springt auf den Anfang zurück. Dasselbe mitten im Titel
        // ist nur ein Stocken der Verbindung.
        if (state.paused && state.position === 0 && !now.wantPause && reached >= length - 5000) {
          now.started = false;
          now.loaded = false;
          endedRef.current();
        }
      }),
    []
  );
  // Video an oder aus: Das Video übernimmt den Titel von der Datei (an der entsprechenden Stelle) oder gibt ihn
  // zurück. Läuft dieser Effekt nach einem Titelwechsel, hat der Wechsel die Datei schon gestartet oder bewusst
  // nicht (nach dem Neustart der App); daran erkennt das Video, ob es gleich abspielen soll.
  useEffect(() => {
    const audio = audioRef.current;
    const v = vid.current;
    const item = trackRef.current;
    const fileLength = (item?.durationMs || 0) / 1000;
    if (videoWanted && item && !item.spotify) {
      if (v.owns && v.trackId === item.id && v.videoId === videoWanted.id) return;
      let start = 0;
      let autoplay;
      if (v.owns && v.trackId === item.id) autoplay = v.intent;
      else {
        autoplay = !audio.paused || startWanted.current;
        // Mitten im Titel eingeschaltet: im Video an der entsprechenden Stelle weiter
        if (!v.owns && audio.currentTime > 5 && fileLength) start = (audio.currentTime / fileLength) * videoWanted.seconds;
      }
      Object.assign(v, { owns: true, trackId: item.id, videoId: videoWanted.id, at: start, length: videoWanted.seconds, paused: !autoplay, intent: autoplay });
      stopFading();
      audio.pause();
      positionRef.current = start;
      setPosition(start);
      setDuration(videoWanted.seconds);
      setPlaying(autoplay);
      youtube.load(videoWanted.id, start, autoplay, volumeRef.current);
      return;
    }
    if (!v.owns) return;
    const back = Boolean(item && !item.spotify && v.trackId === item.id);
    const at = back && v.length ? (Math.min(v.at, v.length) / v.length) * fileLength : 0;
    const resume = back && v.intent;
    Object.assign(v, { owns: false, trackId: null, videoId: null, paused: true, intent: false });
    youtube.stop();
    // Ein neuer Titel ohne Video läuft schon über die Datei; derselbe Titel geht dort weiter, wo das Video war
    if (!back) return;
    audio.currentTime = at;
    positionRef.current = at;
    setPosition(at);
    setDuration(fileLength);
    if (resume) audio.play().catch(() => {});
    else setPlaying(false);
  }, [track?.id, videoWanted?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Was der Player von YouTube meldet: Stelle, Länge, Abspielen, Pause, Ende, Fehler
  useEffect(
    () =>
      youtube.onState(({ state, time, duration: length, error: problem }) => {
        const v = vid.current;
        if (!v.owns) return;
        const item = trackRef.current;
        if (problem !== undefined) {
          // Dieses Video darf nicht eingebettet werden oder ist weg: das nächste zum Titel, sonst wieder die Datei
          const id = v.trackId;
          setVideoSkips((skips) => ({ ...skips, [id]: (skips[id] || 0) + 1 }));
          return;
        }
        if (Number.isFinite(time)) {
          v.at = time;
          positionRef.current = time;
          setPosition(time);
          // Gehörte Zeit, umgerechnet auf die Länge der Datei wie bei der Meldung
          const now = listen.current;
          if (item && state === 'playing' && now?.id === item.id && reported.current?.id === item.id && v.length && item.durationMs) {
            now.listened.tick((time / v.length) * (item.durationMs / 1000), performance.now());
          }
        }
        if (length) {
          v.length = length;
          setDuration(length);
        }
        if (state === 'playing') {
          Object.assign(v, { paused: false, intent: true });
          setPlaying(true);
          setError(null);
          clearTimeout(pauseTimer.current);
          if (!item) return;
          if (reported.current?.id === item.id) report('progress', item, false);
          else {
            if (reported.current) report('stop', reported.current);
            reported.current = item;
            report('start', item);
          }
        } else if (state === 'paused') {
          v.paused = true;
          setPlaying(false);
          listen.current?.listened.jump();
          if (item && reported.current?.id === item.id) {
            report('progress', item, true);
            clearTimeout(pauseTimer.current);
            pauseTimer.current = setTimeout(() => closeSession(true), PAUSE_STOP_MS);
          }
        } else if (state === 'ended') {
          v.paused = true;
          v.at = v.length;
          endedRef.current();
        }
      }),
    [report, closeSession]
  );

  // Spotify meldet die Stelle nur bei Änderungen; dazwischen zählt die Anzeige selbst weiter
  useEffect(() => {
    if (!playing || !track?.spotify) return undefined;
    const timer = setInterval(() => {
      const now = sp.current;
      if (now.paused || !now.started) return;
      positionRef.current = Math.min((now.at + performance.now() - now.stamp) / 1000, track.durationMs / 1000 || Infinity);
      setPosition(positionRef.current);
    }, 500);
    return () => clearInterval(timer);
  }, [playing, track]);

  // Warteschlange und Stelle merken. Die Warteschlange (bis SESSION_LIMIT Titel) wird nur bei einer Änderung und
  // dann in einer Leerlaufphase geschrieben; die Stelle steht separat, klein und nur bei Änderung im Speicher.
  const sessionWriter = useRef(null);
  const positionWriter = useRef(null);
  if (!sessionWriter.current) {
    sessionWriter.current = createLazyWriter((text) => storeText(SESSION_KEY, text));
    positionWriter.current = createChangeWriter((text) => storeText(SESSION_POS_KEY, text));
  }
  useEffect(() => {
    const start = Math.max(0, index - 50);
    const slice = queue.slice(start, start + SESSION_LIMIT);
    sessionWriter.current.plan(() => JSON.stringify({ queue: slice, index: index - start, position: positionRef.current, origin }));
  }, [queue, index, origin]);
  useEffect(() => {
    const savePosition = () => {
      const item = trackRef.current;
      if (!item) return;
      positionWriter.current(JSON.stringify({ id: item.id, at: Math.round(positionRef.current * 10) / 10 }));
    };
    const flush = () => {
      sessionWriter.current.flush();
      savePosition();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    // Auch die Warteschlange mitschreiben, falls ihr Leerlauf-Aufruf im Hintergrund ausblieb (sonst passte die
    // gemerkte Stelle nicht mehr zum gemerkten Titel); flush() schreibt nur, wenn etwas wartet
    const timer = setInterval(flush, 15000);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, []);

  // Der Analyser für die Anzeige im Vollbild-Player entsteht beim ersten Abspielen (braucht eine Nutzeraktion)
  const ensureAnalyser = useCallback(() => {
    try {
      if (!contextRef.current) {
        // latencyHint 'playback': größere Ausgabepuffer. Der Standard ('interactive') ist auf kleinste Verzögerung
        // getrimmt und knackt auf Android, sobald die App im Hintergrund nur noch gedrosselte CPU-Zeit bekommt.
        const context = new AudioContext({ latencyHint: 'playback' });
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.82;
        const gain = context.createGain();
        gain.gain.value = volumeRef.current;
        const filters = EQ_BANDS.map((band, i) => {
          const filter = context.createBiquadFilter();
          filter.type = band.type;
          filter.frequency.value = band.hz;
          filter.Q.value = EQ_Q;
          filter.gain.value = eqRef.current[i];
          return filter;
        });
        const headroom = context.createGain();
        headroom.gain.value = eqHeadroom(eqRef.current, context.sampleRate);
        // Jedes Deck → eigenes Angleichen → eigener Regler fürs Überblenden → Pegelabsenkung → Klangregler → Anzeige → Lautstärke
        for (const deck of [deckA.current, deckB.current]) {
          const level = context.createGain();
          level.gain.value = deck === audioRef.current ? levelValue.current : 1;
          const fade = context.createGain();
          fade.gain.value = deck === audioRef.current ? 1 : 0;
          context.createMediaElementSource(deck).connect(level);
          level.connect(fade);
          fade.connect(headroom);
          deckLevels.current.set(deck, level);
          deckGains.current.set(deck, fade);
          deck.volume = 1;
        }
        [headroom, ...filters, analyser].reduce((from, to) => (from.connect(to), to));
        filtersRef.current = filters;
        headroomRef.current = headroom;
        // Anzeige → Begrenzer → Lautstärke (der Regler liegt hinter dem Begrenzer: Er senkt nur noch)
        const preLimit = context.createGain();
        preLimit.gain.value = 0.5;
        const limiter = context.createWaveShaper();
        limiter.curve = limiterCurve();
        limiter.oversample = '2x';
        analyser.connect(preLimit);
        preLimit.connect(limiter);
        limiter.connect(gain);
        gain.connect(context.destination);
        // Hält die App im Hintergrund oder nach einer Unterbrechung (Anruf, anderer Player) den Kontext an,
        // läuft er mit der Wiedergabe wieder an; sonst bliebe das Deck hörbar stumm oder ruckelte
        const wake = () => {
          if (context.state !== 'running' && audioRef.current && !audioRef.current.paused) context.resume().catch(() => {});
        };
        context.onstatechange = wake;
        document.addEventListener('visibilitychange', wake);
        contextRef.current = context;
        analyserRef.current = analyser;
        gainRef.current = gain;
      }
      if (contextRef.current.state === 'suspended') contextRef.current.resume();
    } catch {
      // Ohne Web Audio läuft die Musik trotzdem, nur ohne Anzeige
    }
  }, []);

  // Die Farbe des geladenen Titels: Flächen und Schrift (Farbton), Akzent (Knöpfe, Markierungen, Regler) und
  // Stimmung (Schein im Hintergrund). Wie bei Spotify bleibt die App schwarz: Die Werte liegen nur als --cover-…
  // bereit (siehe app.css). Der große Player rechnet daraus seine Flächen, am PC färbt sich außerdem der obere Rand
  // des Inhalts. Ohne Titel oder Cover und wenn die Cover-Farben in den Einstellungen aus sind, gilt das Farbschema.
  // Zeigen Leiste und großer Player ein anderes Gerät (MX Connect, RemotePlayer.jsx), gilt dessen Cover: Sonst bliebe
  // die Farbe beim Titelwechsel am PC auf dem Titel stehen, der zuletzt am Handy lief. '' heißt: Titel dort ohne Cover.
  const steeredImage = useSteered((device) => (device.track ? device.track.imageId || '' : undefined));
  const coverImage = steeredImage !== undefined ? steeredImage || null : shown?.imageId || null;
  const [coverColors, setCoverColors] = useState(coverColorsOn);
  const coverApplied = useRef({ state: null });
  const coverFrame = useRef(0);
  useEffect(() => {
    const changed = (event) => setCoverColors(event.detail);
    window.addEventListener('app:cover-colors', changed);
    return () => window.removeEventListener('app:cover-colors', changed);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const names = ['ambient', 'accent', 'hue', 'sat'];
    // Zuletzt gesetzte Werte: Ein Titelwechsel mit gleicher Farbe (Album) berührt :root nicht und löst keine neue
    // Stilberechnung für die ganze Seite aus. Geschrieben wird gebündelt im nächsten Frame.
    const applied = coverApplied.current;
    const paint = (fn) => {
      cancelAnimationFrame(coverFrame.current);
      coverFrame.current = requestAnimationFrame(fn);
    };
    const neutral = () =>
      paint(() => {
        if (applied.state === 'neutral') return;
        applied.state = 'neutral';
        for (const name of names) {
          root.style.removeProperty(`--${name}`);
          root.style.removeProperty(`--cover-${name}`);
        }
      });
    if (!coverColors || !coverImage) {
      neutral();
      return undefined;
    }
    let alive = true;
    measureCover(coverImage).then((found) => {
      if (!alive) return;
      if (!found) return neutral();
      const { color, accent, hue, tone } = found;
      const values = { ambient: color, accent, hue, sat: tone };
      paint(() => {
        for (const name of names) {
          if (applied.state === 'set' && applied[name] === values[name]) continue;
          root.style.setProperty(`--cover-${name}`, values[name]);
          root.style.removeProperty(`--${name}`);
          applied[name] = values[name];
        }
        applied.state = 'set';
      });
    });
    return () => {
      alive = false;
    };
  }, [coverImage, coverColors]); // eslint-disable-line react-hooks/exhaustive-deps

  // Das große Cover (und das des nächsten Titels) lädt schon beim Titelwechsel im Hintergrund: Der große Player
  // fordert es in 700 Pixeln an, ein anderes Bild als das kleine der Leiste, und stünde sonst erst nach dem Öffnen da
  const upcomingImage = queue[index + 1]?.imageId;
  useEffect(() => {
    const timer = setTimeout(() => {
      // 700 für großen Player und „Läuft gerade“, 120 für die Leiste: fertig dekodiert, damit der Wechsel
      // ohne Wartezeit überblendet (CoverSwap.jsx)
      for (const id of [shown?.imageId, upcomingImage]) {
        for (const size of [700, 120]) {
          const src = id && cover(id, size);
          if (src && !warmed.has(src)) {
            warmed.add(src);
            warmCover(id, size);
          }
        }
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [shown?.imageId, upcomingImage]);

  useEffect(() => {
    volumeRef.current = volume;
    if (volume > 0) lastVolume.current = volume;
    if (gainRef.current) rampTo(gainRef.current.gain, volume, contextRef.current);
    else for (const deck of [deckA.current, deckB.current]) deck.volume = volume;
    youtube.setVolume(volume);
    spotify.setVolume(volume);
    store('musikapp.volume', volume);
  }, [volume]);
  useEffect(() => store('musikapp.repeat', repeat), [repeat]);
  useEffect(() => store('musikapp.crossfade', crossfade), [crossfade]);
  // Beim Titelwechsel gilt der neue Pegel sofort, damit der Anfang nicht zu laut kommt, aber nur für das Deck, das ihn
  // spielt. Beim Überblenden ist das schon das neue (audioRef zeigt vor dem Titelwechsel um); das auslaufende Deck behält
  // seinen Pegel. Ob Album- oder Titelwert gilt, wird nur beim Titelwechsel entschieden: Ein Wechsel mitten im Titel
  // wäre ein hörbarer Sprung.
  useEffect(() => {
    albumModeRef.current = albumInOrder(queue, index, shuffle);
    levelValue.current = levelFactor(track, normalize, albumModeRef.current);
    const level = deckLevels.current.get(audioRef.current);
    if (level) rampTo(level.gain, levelValue.current, contextRef.current, 0.01);
    store('musikapp.normalize', normalize);
  }, [track, normalize]); // eslint-disable-line react-hooks/exhaustive-deps
  const setEq = useCallback((values) => {
    eqRef.current = values;
    const context = contextRef.current;
    if (context) filtersRef.current.forEach((filter, i) => rampTo(filter.gain, values[i], context, 0.03));
    if (headroomRef.current) rampTo(headroomRef.current.gain, eqHeadroom(values, context.sampleRate), context, 0.03);
    setEqState(values);
    store('musikapp.eq', values);
  }, []);
  useEffect(() => store('musikapp.shuffle', shuffle), [shuffle]);
  // Das Programmfenster steuert die Wiedergabe über das Symbol im Infobereich und über die Menüleiste.
  // Befehle, die nicht zur Wiedergabe gehören, reicht es als Ereignis an die Oberfläche weiter.
  const remote = useRef({});
  const commands = useRef({});
  useEffect(() => {
    window.musikapp = {
      toggle: () => remote.current.toggle?.(),
      next: () => remote.current.next?.(),
      previous: () => remote.current.previous?.(),
      playing: () => Boolean(remote.current.playing),
      // Für die Fernbedienung vom Handy (server/remote.js)
      state: () => remote.current.state?.() ?? null,
      // Wiedergabe auf ein anderes Gerät umziehen (devices.js): snapshot() packt Warteschlange, Titel und Stelle ein,
      // load() nimmt sie auf der Gegenseite wieder aus, pauseHere() hält diese Seite danach an
      snapshot: () => remote.current.snapshot?.() ?? null,
      load: (data) => remote.current.load?.(data) ?? false,
      pauseHere: () => remote.current.pauseHere?.(),
      command: (name, arg) => {
        const run = commands.current[name];
        if (run) run(arg);
        else window.dispatchEvent(new CustomEvent('app:command', { detail: { name, arg } }));
      },
    };
    return () => {
      delete window.musikapp;
    };
  }, []);

  // Den geladenen Titel von vorn abspielen
  // Ein neuer Anlauf desselben Titels (Wiederholen, noch einmal angetippt) ist für Jellyfin eine neue Wiedergabe: Ende der
  // alten, Start der neuen. Sonst zählte der Titel nur einmal. finished: Der Titel lief von selbst zu Ende.
  const restart = useCallback(
    (item, finished = false) => {
      if (item.spotify) return startSpotify(item);
      const again = reported.current?.id === item.id;
      if (again) {
        clearTimeout(pauseTimer.current);
        report('stop', item, false, finished);
      }
      const restarted = () => {
        if (!again) return;
        reported.current = item;
        report('start', item);
      };
      if (vid.current.owns) {
        vid.current.intent = true;
        youtube.seek(0);
        restarted();
        return youtube.play();
      }
      audioRef.current.currentTime = 0;
      restarted();
      audioRef.current.play().catch(() => {});
    },
    [startSpotify, report]
  );

  const next = useCallback(
    (auto = false) => {
      if (auto && repeat === 'one') return restart(trackRef.current, true);
      if (index + 1 < queue.length) setIndex(index + 1);
      else if (repeat === 'all' && queue.length > 1) setIndex(0);
      else if (repeat === 'all' && queue.length === 1) restart(trackRef.current, auto);
    },
    [index, queue.length, repeat, restart]
  );

  const seek = useCallback((seconds) => {
    const audio = audioRef.current;
    const item = trackRef.current;
    setJumps((n) => n + 1);
    const v = vid.current;
    if (v.owns) {
      const target = Math.max(0, Math.min(seconds, (v.length || seconds) - 0.5));
      v.at = target;
      listen.current?.listened.jump();
      youtube.seek(target);
      positionRef.current = target;
      setPosition(target);
      return;
    }
    if (item?.spotify) {
      const target = Math.max(0, Math.min(seconds, item.durationMs / 1000 - 0.25));
      Object.assign(sp.current, { at: target * 1000, stamp: performance.now() });
      // Vor dem ersten Abspielen (nach dem Neustart der App) merkt sich nur die Anzeige die Stelle
      if (sp.current.loaded) spotify.seek(target * 1000);
      positionRef.current = target;
      setPosition(target);
      return;
    }
    const target = Math.max(0, Math.min(seconds, (audio.duration || seconds) - 0.25));
    audio.currentTime = target;
    setPosition(target);
  }, []);

  const previous = useCallback(() => {
    if (positionRef.current > 4 || index <= 0) seek(0);
    else setIndex(index - 1);
  }, [index, seek]);

  // Anhalten, egal welcher Player gerade spielt
  const pauseNow = useCallback(() => {
    if (vid.current.owns) {
      vid.current.intent = false;
      return youtube.pause();
    }
    if (!trackRef.current?.spotify) {
      if (fading.current) stopFading();
      trouble.current.wants = false;
      return audioRef.current.pause();
    }
    sp.current.wantPause = true;
    spotify.pause();
  }, []);

  // Den Titel noch einmal von Jellyfin holen und an der letzten Stelle weiterspielen
  const reload = useCallback((id) => {
    const audio = audioRef.current;
    if (trackRef.current?.id !== id || vid.current.owns) return;
    const at = positionRef.current;
    audio.src = streamUrl(id);
    if (at > 0) audio.currentTime = at;
    audio.play().catch(() => {});
  }, []);

  // own: genau die Reihe hier weiterspielen (Abspielknopf ihrer Seite), nie den Stand eines anderen Geräts holen
  const toggle = useCallback((options) => {
    const audio = audioRef.current;
    if (!track) return;
    // MX Connect: Hat ein anderes Gerät jünger gespielt und steht dort pausiert, holt Play dessen Stand,
    // statt hier den alten anzuspielen
    if (options?.own !== true && !remote.current.playing && claimStand()) return;
    const v = vid.current;
    if (v.owns) {
      if (!v.paused) return pauseNow();
      v.intent = true;
      return youtube.play();
    }
    if (track.spotify) {
      const now = sp.current;
      if (!now.loaded) startSpotify(track, positionRef.current * 1000);
      else if (now.paused) {
        now.wantPause = false;
        spotify.resume();
      } else pauseNow();
      return;
    }
    // Während einer Störung steht der Knopf auf Pause, obwohl nichts läuft: Drücken heißt „nicht weiter versuchen“
    const t = trouble.current;
    if (t.run) {
      clearTimeout(t.timer);
      Object.assign(t, { run: null, wants: false });
      audio.pause();
      setPlaying(false);
      setError(null);
      return;
    }
    if (audio.paused || audio.error) {
      // Im Hintergrund hält Android den Audiokontext nach dem Pausieren an: Ohne Fortsetzen bliebe das Abspielen
      // über die Benachrichtigung stumm
      const context = contextRef.current;
      if (context && context.state !== 'running') context.resume().catch(() => {});
      // Nach einem Fehler spielt das Element nie wieder von selbst: neu laden und an der Stelle weitermachen
      if (audio.error) {
        Object.assign(t, { wants: true, tries: 0, skips: 0 });
        setError(null);
        reload(track.id);
      } else audio.play().catch(() => {});
    } else pauseNow();
  }, [track, startSpotify, pauseNow, reload]);
  // Eine von einem anderen Gerät geschickte Wiedergabe übernehmen: Warteschlange ersetzen, an der Stelle
  // weitermachen, spielen oder pausiert bereitstehen. Liefert false, wenn die Daten nicht brauchbar sind.
  const loadSent = useCallback(
    (data) => {
      const list = Array.isArray(data?.queue) ? data.queue.slice(0, CAST_LIMIT).map(castTrack) : [];
      if (!list.length || list.some((item) => !item)) return false;
      const at = Number.isInteger(data.index) ? Math.max(0, Math.min(list.length - 1, data.index)) : 0;
      const from = Number.isFinite(data.position) ? Math.max(0, data.position) : 0;
      const wantPlay = Boolean(data.playing);
      const same = trackRef.current?.id === list[at].id;
      pendingLoad.current = { id: list[at].id, position: from, playing: wantPlay };
      orderRef.current = list;
      setOrigin(data.origin?.label ? data.origin : null);
      setQueue(list);
      setIndex(at);
      if (same) {
        // Derselbe Titel ist schon geladen: kein Titelwechsel, also Stelle und Zustand hier setzen
        pendingLoad.current = null;
        seek(from);
        if (wantPlay && !remote.current.playing) toggle();
        else if (!wantPlay && remote.current.playing) pauseNow();
      }
      return true;
    },
    [seek, toggle, pauseNow] // eslint-disable-line react-hooks/exhaustive-deps
  );
  remote.current = {
    toggle,
    next,
    previous,
    playing,
    load: loadSent,
    // Abgegeben an ein anderes Gerät: Hier ist die Wiedergabe für Jellyfin zu Ende. Wer sie hier wieder startet, beginnt neu.
    pauseHere: () => {
      if (!remote.current.playing) return;
      pauseNow();
      closeSession(false);
    },
    // Ohne laufenden oder geladenen Titel und bei Spotify gibt es nichts zum Mitnehmen
    snapshot: () => {
      if (!track || track.spotify) return null;
      const part = castWindow(queue, index, CAST_LIMIT, castTrack);
      return part && { ...part, position: positionRef.current, playing, ...(origin && { origin }) };
    },
    state: () => ({
      track: shown
        ? {
            name: shown.name,
            artist: shown.artist,
            album: shown.album,
            imageId: shown.imageId,
            ...(!shown.spotify && { id: shown.id, albumId: shown.albumId, artistId: shown.artistId, favorite: isFavorite(shown) }),
          }
        : null,
      playing,
      position: positionRef.current,
      duration,
      volume,
      // Für die Anzeige und Steuerung auf anderen Geräten (optional, ältere Dienste ignorieren es)
      shuffle,
      repeat,
      upcoming: upcomingShort(queue, index, 30, 7000, castTrack),
      origin: origin ? { label: origin.label, name: origin.name, ...(origin.id && { type: origin.type, id: origin.id }) } : null,
      // Diese App versteht Umsortieren und Leeren von einem anderen Gerät aus
      queueEdit: true,
    }),
  };

  const playTracks = useCallback(
    (tracks, startAt = 0, options = {}) => {
      if (!tracks.length) return;
      let list = tracks;
      let at = startAt;
      if (options.shuffle) {
        setShuffle(true);
        list = shuffled(tracks);
        at = 0;
      } else if (shuffle && options.shuffle !== false) {
        // Der gewählte Titel zuerst, der Rest gemischt
        list = [tracks[startAt], ...shuffled(tracks.filter((_, i) => i !== startAt))];
        at = 0;
      }
      const here = () => {
        orderRef.current = tracks;
        setOrigin(options.from || null);
        setQueue(list);
        setIndex(at);
        // Ist genau dieser Titel schon geladen (etwa pausiert nach dem Start), wechselt nichts – dann von vorn abspielen
        if (trackRef.current?.id === list[at].id) restart(list[at]);
      };
      // MX Connect wie bei Spotify: Läuft es auf einem anderen Gerät oder ist eins gewählt, spielt die Wahl dort; hier
      // ändert sich nichts. Weiß dieses Gerät noch nicht, was woanders läuft, sieht es erst nach.
      const remoteList = castWindow(list, at, CAST_LIMIT, castTrack);
      const start = () => {
        if (!remoteList || !playOnTarget({ ...remoteList, origin: options.from || null }, here)) here();
      };
      if (remoteList && lookFirst()) afterLook(start);
      else start();
    },
    [shuffle, restart]
  );

  const toggleShuffle = useCallback(() => {
    const current = queue[index];
    if (!shuffle) {
      orderRef.current = queue;
      if (current) {
        setQueue([current, ...shuffled(queue.filter((_, i) => i !== index))]);
        setIndex(0);
      }
    } else if (current) {
      const inQueue = new Set(queue);
      const order = orderRef.current.filter((t) => inQueue.has(t));
      const known = new Set(order);
      const restored = [...order, ...queue.filter((t) => !known.has(t))];
      setQueue(restored);
      setIndex(Math.max(0, restored.indexOf(current)));
    }
    setShuffle(!shuffle);
  }, [queue, index, shuffle]);

  // Hier einreihen (auch für Befehle von einem anderen Gerät); addToQueue und playNext leiten bei einem verbundenen Gerät dorthin
  const addToQueueHere = useCallback(
    (tracks) => {
      orderRef.current = [...orderRef.current, ...tracks];
      setQueue((q) => [...q, ...tracks]);
      if (index === -1) setIndex(0);
    },
    [index]
  );
  const addToQueue = useCallback(
    (tracks) => {
      if (!queueOnTarget('end', tracks, castTrack)) addToQueueHere(tracks);
    },
    [addToQueueHere]
  );

  const playNextHere = useCallback(
    (tracks) => {
      orderRef.current = [...orderRef.current, ...tracks];
      setQueue((q) => [...q.slice(0, index + 1), ...tracks, ...q.slice(index + 1)]);
      if (index === -1) setIndex(0);
    },
    [index]
  );
  const playNext = useCallback(
    (tracks) => {
      if (!queueOnTarget('next', tracks, castTrack)) playNextHere(tracks);
    },
    [playNextHere]
  );

  const jumpTo = useCallback((i) => setIndex(i), []);

  const removeFromQueue = useCallback(
    (i) => {
      if (i === index) return;
      setQueue((q) => q.filter((_, n) => n !== i));
      if (i < index) setIndex(index - 1);
    },
    [index]
  );

  // Verschiebt einen Titel der Warteschlange; der laufende bleibt, wo er ist
  const moveInQueue = useCallback(
    (from, to) => {
      if (from === to || from === index || from < 0 || to < 0) return;
      setQueue((q) => {
        if (from >= q.length) return q;
        const next = [...q];
        const [moved] = next.splice(from, 1);
        next.splice(Math.min(to, next.length), 0, moved);
        return next;
      });
      if (from < index && to >= index) setIndex(index - 1);
      else if (from > index && to <= index) setIndex(index + 1);
    },
    [index]
  );

  const clearUpcoming = useCallback(() => setQueue((q) => q.slice(0, index + 1)), [index]);

  // Warteschlange leeren: alle kommenden Titel weg, der laufende und die Vergangenheit bleiben (die Wiedergabe läuft
  // weiter). Mit Hinweis und "Rückgängig", das die Titel an derselben Stelle (hinter dem laufenden) zurückbringt.
  const clearQueue = useCallback(() => {
    const removed = queue.slice(index + 1);
    if (!removed.length) return;
    const current = queue[index];
    clearUpcoming();
    noticeAction('Warteschlange geleert', 'Rückgängig', () => {
      setQueue((q) => {
        const at = current ? q.indexOf(current) : -1;
        if (at === -1) return q;
        const have = new Set(q);
        return [...q.slice(0, at + 1), ...removed.filter((t) => !have.has(t)), ...q.slice(at + 1)];
      });
    }, 7000);
  }, [queue, index, clearUpcoming]);

  // Radio: Jellyfin stellt passende Titel zu einem Titel, Album oder Künstler zusammen
  const startRadio = useCallback(
    async (itemId) => {
      if (String(itemId).startsWith('local:')) return setError('Radio gibt es nur für Titel aus Jellyfin.');
      try {
        const mix = await jf(`Items/${itemId}/InstantMix`, { limit: 80 });
        if (!mix.Items.length) return setError('Dazu findet Jellyfin keine passenden Titel.');
        playTracks(mix.Items.map(toTrack), 0, { shuffle: false, from: { label: 'Radio', name: mix.Items[0]?.Name || '' } });
      } catch (err) {
        setError(err.message);
      }
    },
    [playTracks]
  );

  // Favoriten: sofort anzeigen, bei einem Fehler zurücknehmen (sameSong.js: heartState, heartPlan)
  const isFavorite = useCallback((item) => heartState(item, favorites, versions).shown, [favorites, versions]);
  // wanted: fest setzen statt umschalten (die Auswahl mehrerer Titel legt alle zu den Favoriten)
  const toggleFavorite = useCallback(
    async (item, wanted) => {
      if (item.local) return setError('Lokale Titel liegen nicht in Jellyfin und kommen deshalb nicht in die Favoriten.');
      const plan = heartPlan(item, favorites, versions, wanted);
      setFavorites((f) => ({ ...f, ...Object.fromEntries(plan.ids.map((id) => [id, plan.wanted])) }));
      // Jede Anfrage einzeln: Was nicht ankam, geht zurück, was ankam, bleibt
      const send = (id) => (item.spotify ? spotify.setSaved(id, plan.wanted) : api(`/music/favorite/${id}`, { method: 'POST', body: { favorite: plan.wanted } }));
      heartsSaving.current++;
      const results = await Promise.allSettled(plan.ids.map(send)).finally(() => heartsSaving.current--);
      const failed = plan.ids.filter((_, i) => results[i].status === 'rejected');
      if (failed.length) {
        setFavorites((f) => ({ ...f, ...Object.fromEntries(failed.map((id) => [id, plan.before[id] ?? !plan.wanted])) }));
        const why = results.find((r) => r.status === 'rejected').reason?.message;
        setError(`${plan.wanted ? 'Das Herz' : 'Das Entfernen'} wurde nicht gespeichert${why ? `: ${why}` : '.'}`);
      }
      // Erst nach dem Speichern: Favoritenseite und Zähler in der Bibliothek laden dann neu
      if (!item.spotify && failed.length < plan.ids.length) playlistsChanged({ id: 'favorites', favorites: true });
    },
    [favorites, versions]
  );

  // Nur den Herz-Stand setzen, ohne Anfrage (die Auswahl "Zu Playlist hinzufügen" speichert selbst)
  const markFavorite = useCallback((ids, wanted) => {
    const list = Array.isArray(ids) ? ids : [ids];
    if (!list.length) return;
    setFavorites((f) => {
      const next = { ...f };
      for (const id of list) next[id] = wanted;
      return next;
    });
  }, []);

  // Schlummern: nach einer Zeit oder am Ende des Titels anhalten
  useEffect(() => {
    sleepRef.current = sleep;
    if (!sleep?.until) return undefined;
    const timer = setTimeout(() => {
      pauseNow();
      setSleep(null);
    }, Math.max(0, sleep.until - Date.now()));
    return () => clearTimeout(timer);
  }, [sleep, pauseNow]);
  const sleepIn = useCallback((minutes) => {
    if (minutes === null) setSleep(null);
    else if (minutes === 'track') setSleep({ endOfTrack: true });
    else setSleep({ until: Date.now() + minutes * 60000 });
  }, []);

  const toggleMute = useCallback(() => setVolume((v) => (v > 0 ? 0 : lastVolume.current)), []);
  commands.current = {
    toggle,
    next: () => next(),
    previous,
    shuffle: toggleShuffle,
    repeat: () => setRepeat((mode) => REPEAT_NEXT[mode]),
    mute: toggleMute,
    volume: (step) => setVolume((v) => Math.max(0, Math.min(1, Math.round((v + step) * 100) / 100))),
    radio: () => track && !track.spotify && startRadio(track.id),
    sleep: sleepIn,
    setVolume: (value) => setVolume(Math.max(0, Math.min(1, Math.round(value * 100) / 100))),
    seek: (seconds) => seek(seconds),
    // Befehle eines anderen Geräts (devices.js): Titel kommen geprüft vom Dienst, hier nochmal in die Form des Players
    queueNext: (arg) => {
      const list = (arg?.tracks || []).slice(0, CAST_LIMIT).map(castTrack).filter(Boolean);
      if (list.length) playNextHere(list);
    },
    queueAdd: (arg) => {
      const list = (arg?.tracks || []).slice(0, CAST_LIMIT).map(castTrack).filter(Boolean);
      if (list.length) addToQueueHere(list);
    },
    setRepeat: (mode) => REPEAT_NEXT[mode] && setRepeat(mode),
    // Springen und Entfernen nur, wenn an der Stelle noch dieser Titel steht
    jumpTo: (arg) => {
      const at = queueTargetIndex(queue, index, arg);
      if (at >= 0) setIndex(at);
    },
    removeFromQueue: (arg) => {
      const at = queueTargetIndex(queue, index, arg);
      if (at >= 0 && at !== index) removeFromQueue(at);
    },
    // Umsortieren nur unter den kommenden Titeln
    moveInQueue: (arg) => {
      const at = queueTargetIndex(queue, index, arg);
      if (at > index && Number.isInteger(arg.to) && arg.to >= 1) moveInQueue(at, index + arg.to);
    },
    clearQueue: () => clearUpcoming(),
  };

  // Fortschritt alle 10 Sekunden melden, solange etwas läuft
  useEffect(() => {
    if (!playing || !track) return undefined;
    const timer = setInterval(() => report('progress', track), 10000);
    return () => clearInterval(timer);
  }, [playing, track, report]);

  // Medientasten und Sperrbildschirm
  useEffect(() => {
    android?.then((native) => {
      if (!native) return;
      native.setTrack(shown, shown?.imageId ? cover(shown.imageId, 512) : null);
      native.setActions({
        play: () => !remote.current.playing && toggle(),
        pause: () => remote.current.playing && toggle(),
        previoustrack: previous,
        nexttrack: () => next(),
        seekto: (details) => Number.isFinite(details?.seekTime) && seek(details.seekTime),
      });
    });
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = shown
      ? new MediaMetadata({
          title: shown.name,
          artist: shown.mainArtist || shown.artist,
          album: shown.album,
          artwork: shown.imageId ? [{ src: cover(shown.imageId, 512), sizes: '512x512' }] : [],
        })
      : null;
    session.setActionHandler('play', toggle);
    session.setActionHandler('pause', toggle);
    session.setActionHandler('previoustrack', previous);
    session.setActionHandler('nexttrack', () => next());
    session.setActionHandler('seekbackward', () => seek(positionRef.current - 10));
    session.setActionHandler('seekforward', () => seek(positionRef.current + 10));
  }, [shown, toggle, previous, next, seek]); // eslint-disable-line react-hooks/exhaustive-deps

  // Die Benachrichtigung der Android-App zeigt Stand und Fortschritt; gespult wird dort selbst weiter
  const reportNative = useCallback(() => {
    const audio = audioRef.current;
    const v = vid.current;
    if (v.owns) {
      android?.then((native) => native?.setState({ track, playing: !v.paused, position: v.at, duration: v.length }));
      return;
    }
    android?.then((native) => native?.setState({ track, playing: !audio.paused, position: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : (track?.durationMs || 0) / 1000 }));
  }, [track]);
  useEffect(reportNative, [reportNative, playing, duration]);

  // Tastatur: Leertaste Pause, Pfeile spulen, Strg+Pfeile regeln die Lautstärke, N/P Titel, M stumm, F Favorit – außer beim Tippen
  useEffect(() => {
    // Nur wo man tippt oder ein Menü mit der Tastatur bedient, gehören die Tasten dem Feld. Regler, Schalter und
    // Kästchen zählen nicht dazu: Nach dem Ziehen am Lautstärkeregler soll die Leertaste trotzdem pausieren.
    const TYPING = 'input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"], [type="submit"]), textarea, select, [contenteditable], [role="menu"], dialog.palette';
    const onKey = (e) => {
      const typing = e.target.closest?.(TYPING);
      // Strg+Pfeil hoch/runter regelt die Lautstärke; die Pfeile allein blättern weiter durch die Seite
      if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (typing) return;
        const step = e.key === 'ArrowUp' ? 0.05 : -0.05;
        setVolume((v) => Math.max(0, Math.min(1, Math.round((v + step) * 100) / 100)));
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing) return;
      // Leertaste ist immer Play/Pause (Maxims Wunsch vom 30.11.2026), auch wenn ein Knopf oder Link den Fokus hat:
      // Nach jedem Klick stünde der Fokus dort, und die Leertaste drückte sonst diesen Knopf erneut. Knöpfe gehen
      // mit der Tastatur weiter über Enter. Gedrückt halten löst nur einmal aus und scrollt die Seite nicht.
      // Zeigt die Leiste ein anderes Gerät (MX Connect), gehen die Tasten dorthin
      const other = steered();
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        if (other?.track) steer(other.id, other.playing ? 'pause' : 'play');
        else if (track) toggle();
        return;
      }
      if (other?.track && !e.repeat) {
        const name = { n: 'next', p: 'previous' }[e.key.toLowerCase()];
        if (name) {
          steer(other.id, name);
          e.preventDefault();
          return;
        }
      }
      if (!track || e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === 'arrowright') seek(positionRef.current + 10);
      else if (key === 'arrowleft') seek(positionRef.current - 10);
      else if (key === 'n') next();
      else if (key === 'p') previous();
      else if (key === 'm') toggleMute();
      else if (key === 'f') toggleFavorite(track);
      else return;
      e.preventDefault();
    };
    // Knöpfe lösen bei der Leertaste erst beim Loslassen aus: auch das verhindern, sonst klickte der Knopf zusätzlich
    const onKeyUp = (e) => {
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.(TYPING)) e.preventDefault();
    };
    // In der Einfangphase, damit kein Knopf oder Element darunter die Taste vorher für sich behält
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [track, toggle, seek, next, previous, toggleMute, toggleFavorite]);

  // Gegen Ende eines Titels aus der eigenen Bibliothek: den nächsten im zweiten Deck vorladen und rechtzeitig
  // starten. Titel desselben Albums laufen immer lückenlos ineinander, sonst gilt die eingestellte Überblendzeit.
  // Spotify-Titel, "diesen Titel wiederholen" und "Schlummern bis Titelende" enden wie gewohnt.
  // Läuft ein Musikvideo, endet der Titel mit dem Video; dann gibt es nichts vorzuladen.
  const videoActive = Boolean(videoWanted);
  useEffect(() => {
    if (!playing || !track || track.spotify || videoActive) return undefined;
    const following = index + 1 < queue.length ? queue[index + 1] : repeat === 'all' && queue.length > 1 ? queue[0] : null;
    if (!following || following.spotify || repeat === 'one' || sleep?.endOfTrack) return undefined;
    const together = Boolean(following.albumId) && following.albumId === track.albumId;
    const seconds = together || !contextRef.current ? 0 : crossfade;
    const followIndex = index + 1 < queue.length ? index + 1 : 0;
    let timer;
    const check = () => {
      // Der Vorlauf folgt der gemessenen Startverzögerung dieses Geräts (gapless.js)
      const lead = Math.max(seconds, startLead.current);
      const audio = audioRef.current;
      const spare = spareDeck();
      if (!Number.isFinite(audio.duration) || audio.paused) {
        timer = setTimeout(check, 250);
        return;
      }
      const left = audio.duration - audio.currentTime;
      if (left <= seconds + PRELOAD_SECONDS && spare.dataset.track !== following.id) {
        spare.dataset.track = following.id;
        // Das Deck ist noch stumm: Es bekommt jetzt den Pegel seines Titels, hart, ohne dass das auslaufende Deck davon etwas hört
        const spareLevel = deckLevels.current.get(spare);
        if (spareLevel && contextRef.current) {
          spareLevel.gain.cancelScheduledValues(contextRef.current.currentTime);
          spareLevel.gain.setValueAtTime(levelFactor(following, normalize, albumInOrder(queue, followIndex, shuffle)), contextRef.current.currentTime);
        }
        const fill = (src) => {
          if (spare.dataset.track !== following.id) return;
          spare.src = src;
          spare.preload = 'auto';
          spare.load();
        };
        if (isDownloaded(following.id)) localAudio(following.id).then((url) => fill(url || streamUrl(following.id)));
        else fill(streamUrl(following.id));
      }
      if (left > lead) {
        timer = setTimeout(check, left - lead < 1.5 ? 15 : 250);
        return;
      }
      // Hat das nächste Deck noch nicht genug geladen, wartet die Übergabe, solange der alte Titel noch läuft: sonst käme
      // Stille, bis es geladen ist. Erst die letzten 0,1 Sekunden übergeben auch ein Deck, das nicht bereit meldet
      // (manche Browser laden ein pausiertes Element nie weiter), dann wie bisher.
      if ((!deckReady(spare) || spare.dataset.track !== following.id) && left > 0.1) {
        timer = setTimeout(check, 50);
        return;
      }
      // Übergabe: das andere Deck startet, das laufende klingt aus. Jellyfin erfährt das Ende des alten Titels
      // jetzt, solange audioRef noch auf ihn zeigt; sonst ginge die Stelle des neuen (0:00) mit, und Last.fm
      // zählte ihn nicht
      if (reported.current) report('stop', reported.current, false, true);
      reported.current = null;
      spare.currentTime = 0;
      fadeDecks(audio, spare, seconds);
      handoff.current = following.id;
      audioRef.current = spare;
      fading.current = audio;
      // Messen, wie lange es bis zum ersten Ton dauert (onPlaying)
      playStamp.current = performance.now();
      spare.play().catch(() => {});
      clearTimeout(fadeTimer.current);
      fadeTimer.current = setTimeout(() => {
        if (fading.current !== audio) return;
        fading.current = null;
        emptyDeck(audio);
      }, seconds * 1000 + 500);
      setIndex(followIndex);
      // Derselbe Titel gleich nochmal: Der Titelwechsel bleibt aus (gleiche Id), also meldet er hier den neuen Start
      if (following.id === track.id) {
        handoff.current = null;
        reported.current = following;
        report('start', following);
      }
    };
    check();
    return () => clearTimeout(timer);
  }, [playing, track, index, queue, repeat, sleep, crossfade, fadeDecks, videoActive, normalize, shuffle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Discord-Status (nur im Programm am PC): Titel, Künstler und Restzeit. Das Cover geht nur bei Spotify-Titeln
  // mit, denn Bilder aus Jellyfin sind außerhalb des Heimnetzes nicht zu sehen.
  useEffect(() => {
    if (isNative) return undefined;
    const timer = setTimeout(() => {
      const now = Date.now();
      const length = duration || (track?.durationMs || 0) / 1000;
      const body =
        track && playing
          ? {
              title: track.name,
              artist: track.artist,
              album: track.album,
              image: shown.imageId?.startsWith('https://') ? cover(shown.imageId, 300) : null,
              start: now - positionRef.current * 1000,
              end: length ? now + (length - positionRef.current) * 1000 : null,
            }
          : null;
      api('/desktop/presence', { method: 'PUT', body: { track: body } }).catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
  }, [shown, playing, jumps, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  endedRef.current = () => {
    if (sleepRef.current?.endOfTrack) return setSleep(null);
    next(true);
  };

  // ── Störungen (playTrouble.js) ──
  const bufferedEnd = (audio) => (audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0);
  // Hängt ein Titel, ohne dass noch Daten kommen und ohne dass der Browser einen Fehler meldet, gilt das als Störung
  const watchStall = (audio) => {
    const t = trouble.current;
    clearTimeout(t.stall);
    if (!t.wants || t.run) return;
    const before = bufferedEnd(audio);
    const turn = srcTurn.current;
    t.stall = setTimeout(() => {
      if (audio !== audioRef.current || turn !== srcTurn.current || !t.wants || audio.readyState > 2 || audio.error || vid.current.owns) return;
      if (bufferedEnd(audio) > before) watchStall(audio);
      else troubled(2);
    }, STALL_MS);
  };
  const troubled = async (code) => {
    const audio = audioRef.current;
    const item = trackRef.current;
    const t = trouble.current;
    clearTimeout(t.timer);
    clearTimeout(t.stall);
    if (!item) return;
    // Angehalten heißt auch wirklich angehalten: Sonst hielte der nächste Druck auf Play das Element für laufend
    const halt = (text) => {
      Object.assign(t, { run: null, wants: false });
      audio.pause();
      setPlaying(false);
      setError(text);
    };
    const after = (delay, run) => {
      t.run = () => {
        clearTimeout(t.timer);
        t.run = null;
        if (trackRef.current?.id === item.id && audioRef.current === audio && t.wants) run();
      };
      t.timer = setTimeout(() => t.run?.(), delay);
    };
    // Spielt die heruntergeladene Kopie nicht, ist sie kaputt: verwerfen (sie lädt neu) und gleich vom Server spielen
    const localCopy = (audio.getAttribute('src') || '').startsWith('blob:');
    if (localCopy && code !== 2) {
      dropBroken(item.id);
      if (t.wants && reachability() !== false) return after(0, () => reload(item.id));
    }
    // Ohne Verbindung spielt nur Heruntergeladenes: dorthin springen, wenn es noch etwas gibt
    if (reachability() === false && !isDownloaded(item.id) && t.wants) {
      const at = nextPlayable(queue, index, (q) => q && isDownloaded(q.id), repeat === 'all');
      if (at >= 0) {
        setError(`„${item.name}“ ist nicht heruntergeladen.`);
        return after(600, () => setIndex(at));
      }
    }
    let kind = 'network';
    if (code !== 2 && !localCopy) {
      const turn = srcTurn.current;
      const status = await fetch(streamUrl(item.id), { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(8000) })
        .then((res) => {
          res.body?.cancel().catch(() => {});
          return res.status;
        })
        .catch(() => null);
      if (trackRef.current?.id !== item.id || turn !== srcTurn.current || audioRef.current !== audio) return undefined;
      kind = troubleKind(code, status);
    }
    const hasNext = index + 1 < queue.length || (repeat === 'all' && queue.length > 1);
    const step = nextStep({ kind, wants: t.wants, tries: t.tries, skips: t.skips, hasNext });
    if (step.action === 'retry') {
      t.tries += 1;
      setPlaying(true);
      setError('Verbindung unterbrochen. Neuer Versuch …');
      return after(step.delay, () => reload(item.id));
    }
    if (step.action === 'skip') {
      t.skips += 1;
      notice(`„${item.name}“ lässt sich nicht abspielen. Weiter mit dem nächsten Titel.`, 4000);
      return after(step.delay, () => next());
    }
    return halt(kind === 'network' ? `„${item.name}“ lädt gerade nicht. Prüf die Verbindung und drück auf Abspielen.` : `„${item.name}“ lässt sich nicht abspielen.`);
  };
  // Ist Jellyfin wieder da, den anstehenden Versuch sofort machen
  useEffect(() => {
    const back = (e) => e.detail === true && trouble.current.run?.();
    window.addEventListener('app:reachability', back);
    return () => window.removeEventListener('app:reachability', back);
  }, []);

  // Beide Decks melden ihre Ereignisse; zählen tut nur das, das gerade spielt (nicht das ausklingende).
  // Spielt das Musikvideo, ruht die Datei, und was sie meldet, zählt nicht.
  const mine = (e) => e.currentTarget === audioRef.current && !vid.current.owns;
  const audioEvents = {
    onPlay: (e) => {
      ensureAnalyser();
      if (!mine(e)) return;
      trouble.current.wants = true;
      setPlaying(true);
      clearTimeout(pauseTimer.current);
      // Nach einer Übergabe meldet der Titelwechsel selbst den neuen Titel an
      if (!track || handoff.current) return;
      if (reported.current?.id === track.id) report('progress', track, false);
      else {
        reported.current = track;
        report('start', track);
      }
    },
    onPause: (e) => {
      // Ein Fehler hält das Element auch an; darum kümmert sich troubled(), gewollt ist die Pause nicht
      if (!mine(e) || audioRef.current.error) return;
      setPlaying(false);
      clearTimeout(trouble.current.timer);
      clearTimeout(trouble.current.stall);
      Object.assign(trouble.current, { wants: false, run: null });
      listen.current?.listened.jump();
      if (track && reported.current?.id === track.id && !audioRef.current.ended) {
        report('progress', track, true);
        // Lange Pause: für Jellyfin ist die Wiedergabe zu Ende (und zählt, wenn genug gehört wurde)
        clearTimeout(pauseTimer.current);
        pauseTimer.current = setTimeout(() => closeSession(true), PAUSE_STOP_MS);
      }
    },
    onWaiting: (e) => mine(e) && watchStall(e.currentTarget),
    onStalled: (e) => mine(e) && watchStall(e.currentTarget),
    onPlaying: (e) => {
      if (!mine(e)) return;
      clearTimeout(trouble.current.stall);
      // Erster Ton nach einer Übergabe: Die Dauer seit play() ist die Startverzögerung dieses Geräts
      if (playStamp.current) {
        startLead.current = nextLead(startLead.current, (performance.now() - playStamp.current) / 1000);
        playStamp.current = 0;
      }
    },
    onTimeUpdate: (e) => {
      if (!mine(e)) return;
      // Es läuft wieder: Zähler zurück, Hinweis weg
      const t = trouble.current;
      if ((t.tries || t.skips) && !e.currentTarget.paused && e.currentTarget.readyState > 2 && e.currentTarget.currentTime > positionRef.current) {
        if (t.tries) setError(null);
        Object.assign(t, { tries: 0, skips: 0 });
      }
      positionRef.current = e.currentTarget.currentTime;
      if (listen.current && listen.current.id === reported.current?.id && !e.currentTarget.paused) {
        listen.current.listened.tick(e.currentTarget.currentTime, performance.now());
      }
      // Im Hintergrund sieht niemand die Leiste: nur alle 5 Sekunden neu zeichnen (die Stelle selbst stimmt immer)
      if (document.hidden && Math.abs(positionRef.current - shownAt.current) < 5) return;
      shownAt.current = positionRef.current;
      setPosition(positionRef.current);
    },
    // Gespult: Der Sprung zählt nicht als gehört
    onSeeking: (e) => mine(e) && listen.current?.listened.jump(),
    onSeeked: (e) => mine(e) && reportNative(),
    onDurationChange: (e) => {
      if (mine(e) && Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
    },
    onEnded: (e) => mine(e) && endedRef.current(),
    onError: (e) => {
      if (!mine(e) || !track || track.spotify || !audioRef.current.getAttribute('src')) return;
      troubled(audioRef.current.error?.code);
    },
  };

  const value = useMemo(
    () => ({
      queue, index, track: shown, playing, volume, repeat, shuffle, sleep, error, eq, analyser: analyserRef, normalize, setNormalize, crossfade, setCrossfade,
      setEq, setVolume, setRepeat, toggle, next, previous, seek, playTracks, playNext, addToQueue, jumpTo, removeFromQueue, moveInQueue,
      clearUpcoming, clearQueue, toggleShuffle, startRadio, isFavorite, toggleFavorite, markFavorite, sleepIn, toggleMute, origin,
      // Musikvideo: video ist das gefundene Video zum Titel (oder null), videoActive ob es gerade statt der Datei läuft
      video: videoFor, videoActive, videoMode, setVideoMode,
    }),
    [
      queue, index, shown, playing, volume, repeat, shuffle, sleep, error, eq, setEq, normalize, crossfade,
      toggle, next, previous, seek, playTracks, playNext, addToQueue, jumpTo, removeFromQueue, moveInQueue,
      clearUpcoming, clearQueue, toggleShuffle, startRadio, isFavorite, toggleFavorite, markFavorite, sleepIn, toggleMute, origin,
      videoFor, videoActive, videoMode, setVideoMode,
    ]
  );
  const progress = useMemo(() => ({ position, duration }), [position, duration]);

  const [hub, actions] = useHub(value);

  return (
    <>
      <PlayerContexts value={value} progress={progress} hub={hub} actions={actions}>
        {children}
      </PlayerContexts>
      {/* In der App kommt die Musik direkt von Jellyfin; der Klangregler braucht dafür CORS */}
      <audio
        ref={(deck) => {
          deckA.current = deck;
          if (deck && !audioRef.current) audioRef.current = deck;
        }}
        preload="metadata"
        crossOrigin={isNative ? 'anonymous' : undefined}
        {...audioEvents}
      />
      <audio ref={deckB} preload="none" crossOrigin={isNative ? 'anonymous' : undefined} {...audioEvents} />
    </>
  );
}
