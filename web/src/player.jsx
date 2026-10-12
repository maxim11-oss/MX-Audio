import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, cover, isNative, jf, streamUrl } from './api.js';
import { eqPeakDb } from './eqMath.js';
import { followsCover } from './theme.js';

const PlayerContext = createContext(null);
const ProgressContext = createContext({ position: 0, duration: 0 });
export const usePlayer = () => useContext(PlayerContext);
// Position und Dauer ändern sich mehrmals pro Sekunde – nur wer sie anzeigt, liest sie hier
export const useProgress = () => useContext(ProgressContext);

export const REPEAT_NEXT = { off: 'all', all: 'one', one: 'off' };
export const REPEAT_LABEL = { off: 'Wiederholen: aus', all: 'Wiederholen: alle', one: 'Wiederholen: dieser Titel' };

// In der Android-App: Zurück-Taste, Benachrichtigung mit Knöpfen, Sperrbildschirm
const android = isNative ? import('./native/android.js').catch(() => null) : null;

const SESSION_KEY = 'musikapp.session';
const SESSION_LIMIT = 500;

const stored = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
};
const store = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Voller oder gesperrter Speicher darf die Wiedergabe nicht stören
  }
};

// Jellyfin-Eintrag → das, was der Player braucht
export function toTrack(item) {
  return {
    id: item.Id,
    name: item.Name,
    artist: item.Artists?.join(', ') || item.AlbumArtist || '',
    album: item.Album || '',
    albumId: item.AlbumId || null,
    artistId: item.ArtistItems?.[0]?.Id || item.AlbumArtists?.[0]?.Id || null,
    imageId: item.AlbumPrimaryImageTag ? item.AlbumId : item.ImageTags?.Primary ? item.Id : null,
    durationMs: item.RunTimeTicks ? item.RunTimeTicks / 10000 : 0,
    favorite: Boolean(item.UserData?.IsFavorite),
    hasLyrics: Boolean(item.HasLyrics),
    // Jellyfins Messwert: um so viele Dezibel müsste der Titel lauter (+) oder leiser (−) werden
    gainDb: typeof item.NormalizationGain === 'number' ? item.NormalizationGain : null,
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

// Lautstärke angleichen (in den Einstellungen, von Haus aus aus): Laute Titel werden abgesenkt, damit zwischen zwei Liedern niemand zum Regler greifen
// muss. Jellyfin misst gegen einen recht leisen Zielpegel; der Aufschlag hebt das Ziel an, sodass durchschnittlich
// laute Musik nur wenig leiser wird. Angehoben wird nie – das würde übersteuern.
const LEVEL_OFFSET_DB = 6;
const levelFactor = (track, enabled) =>
  enabled && typeof track?.gainDb === 'number' ? Math.pow(10, Math.min(0, track.gainDb + LEVEL_OFFSET_DB) / 20) : 1;

export { ambientFrom };

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Wie hell eine Farbe wirkt (relative Leuchtdichte, 0 bis 1)
function luminance(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

// Mittlere Farbe des Covers, auf eine feste Helligkeit gebracht – färbt den Hintergrund der App
function ambientFrom(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 24;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, 24, 24);
  const { data } = ctx.getImageData(0, 0, 24, 24);
  let r = 0, g = 0, b = 0, weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]);
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    const w = (max - min) / 255 + 0.02; // kräftige Farben zählen mehr als Grau
    r += data[i] * w;
    g += data[i + 1] * w;
    b += data[i + 2] * w;
    weight += w;
  }
  r /= weight * 255;
  g /= weight * 255;
  b /= weight * 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0.001) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  const l = (max + min) / 2;
  const s = d < 0.001 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const hue = Math.round(h * 60 + 360) % 360;
  const saturation = Math.round(Math.min(90, Math.max(35, s * 100)));
  // Blau und Violett wirken bei gleicher Helligkeit dunkler als Gelb: so weit aufhellen, dass die dunkle Schrift
  // auf Knöpfen in dieser Farbe lesbar bleibt (Kontrast mindestens 4,5:1)
  let light = 58;
  while (light < 84 && luminance(hue, saturation / 100, light / 100) < 0.21) light += 2;
  // Fast graue Cover geben keine Akzentfarbe her; dann bleibt die des Farbschemas
  return { color: `hsl(${hue} ${saturation}% ${light}%)`, colorful: s >= 0.18 };
}

export function PlayerProvider({ children }) {
  const audioRef = useRef(null);
  const analyserRef = useRef(null);
  const contextRef = useRef(null);
  const gainRef = useRef(null);
  const filtersRef = useRef([]);
  const headroomRef = useRef(null);
  const levelRef = useRef(null);
  const levelValue = useRef(1);

  // Was beim letzten Mal lief, steht nach dem Neuladen wieder bereit – pausiert an derselben Stelle
  const saved = useRef(stored(SESSION_KEY, null)).current;
  const restoring = useRef(Boolean(saved?.queue?.length));
  const restored = useRef(null);

  const [queue, setQueue] = useState(() => (restoring.current ? saved.queue : []));
  const [index, setIndex] = useState(() => (restoring.current ? Math.min(saved.index ?? 0, saved.queue.length - 1) : -1));
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => stored('musikapp.volume', 0.8));
  const [repeat, setRepeat] = useState(() => stored('musikapp.repeat', 'off'));
  const [shuffle, setShuffle] = useState(() => stored('musikapp.shuffle', false));
  const [normalize, setNormalize] = useState(() => stored('musikapp.normalize', false));
  const [favorites, setFavorites] = useState({});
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

  const track = queue[index] || null;

  const report = useCallback((event, item, paused = false) => {
    const audio = audioRef.current;
    api(`/music/report/${event}`, {
      method: 'POST',
      body: { itemId: item.id, positionMs: Math.round((audio?.currentTime || 0) * 1000), paused },
    }).catch(() => {});
  }, []);

  // Neuer Titel: laden, abspielen, den alten bei Jellyfin abmelden
  useEffect(() => {
    const audio = audioRef.current;
    if (reported.current && reported.current.id !== track?.id) {
      report('stop', reported.current);
      reported.current = null;
    }
    if (!track) {
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      setPosition(0);
      setDuration(0);
      return;
    }
    setError(null);
    setDuration(track.durationMs / 1000);
    audio.src = streamUrl(track.id);
    // Der wiederhergestellte Titel startet nicht von selbst – auch nicht, wenn React diesen Effekt beim
    // Entwickeln zweimal ausführt
    if (restoring.current || restored.current === track.id) {
      restoring.current = false;
      restored.current = track.id;
      const at = Math.max(0, Math.min(saved.position || 0, track.durationMs / 1000 - 5));
      audio.currentTime = at;
      setPosition(at);
    } else {
      restored.current = null;
      setPosition(0);
      audio.play().catch(() => {});
    }
  }, [track?.id, report]); // eslint-disable-line react-hooks/exhaustive-deps

  // Warteschlange und Stelle merken
  useEffect(() => {
    const start = Math.max(0, index - 50);
    const slice = queue.slice(start, start + SESSION_LIMIT);
    const save = () => store(SESSION_KEY, { queue: slice, index: index - start, position: audioRef.current?.currentTime || 0 });
    save();
    const timer = setInterval(save, 5000);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', save);
    };
  }, [queue, index]);

  // Der Analyser für die Anzeige im Vollbild-Player entsteht beim ersten Abspielen (braucht eine Nutzeraktion)
  const ensureAnalyser = useCallback(() => {
    try {
      if (!contextRef.current) {
        const context = new AudioContext();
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
        const level = context.createGain();
        level.gain.value = levelValue.current;
        levelRef.current = level;
        // Quelle → Angleichen → Pegelabsenkung → Klangregler → Anzeige → Lautstärke
        [context.createMediaElementSource(audioRef.current), level, headroom, ...filters, analyser].reduce((from, to) => (from.connect(to), to));
        filtersRef.current = filters;
        headroomRef.current = headroom;
        analyser.connect(gain);
        gain.connect(context.destination);
        audioRef.current.volume = 1;
        contextRef.current = context;
        analyserRef.current = analyser;
        gainRef.current = gain;
      }
      if (contextRef.current.state === 'suspended') contextRef.current.resume();
    } catch {
      // Ohne Web Audio läuft die Musik trotzdem, nur ohne Anzeige
    }
  }, []);

  // Die Akzentfarbe folgt dem Cover des laufenden Titels, solange das eingeschaltet ist
  const accent = useRef(null);
  const applyAccent = useCallback(() => {
    const root = document.documentElement;
    if (accent.current && followsCover()) root.style.setProperty('--amber', accent.current);
    else root.style.removeProperty('--amber');
  }, []);
  useEffect(() => {
    window.addEventListener('app:cover-color', applyAccent);
    return () => window.removeEventListener('app:cover-color', applyAccent);
  }, [applyAccent]);

  useEffect(() => {
    const root = document.documentElement;
    if (!track?.imageId) {
      root.style.removeProperty('--ambient');
      accent.current = null;
      applyAccent();
      return undefined;
    }
    let alive = true;
    const image = new Image();
    // In der App kommt das Bild direkt von Jellyfin; ohne CORS bliebe die Leinwand für ambientFrom gesperrt
    if (isNative) image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!alive) return;
      try {
        const { color, colorful } = ambientFrom(image);
        root.style.setProperty('--ambient', color);
        accent.current = colorful ? color : null;
      } catch {
        root.style.removeProperty('--ambient');
        accent.current = null;
      }
      applyAccent();
    };
    image.src = cover(track.imageId, 64);
    return () => {
      alive = false;
    };
  }, [track?.imageId, applyAccent]);

  useEffect(() => {
    volumeRef.current = volume;
    if (volume > 0) lastVolume.current = volume;
    if (gainRef.current) gainRef.current.gain.value = volume;
    else audioRef.current.volume = volume;
    store('musikapp.volume', volume);
  }, [volume]);
  useEffect(() => store('musikapp.repeat', repeat), [repeat]);
  // Beim Titelwechsel gilt der neue Pegel sofort, damit der Anfang nicht zu laut kommt
  useEffect(() => {
    levelValue.current = levelFactor(track, normalize);
    if (levelRef.current) levelRef.current.gain.value = levelValue.current;
    store('musikapp.normalize', normalize);
  }, [track, normalize]);
  const setEq = useCallback((values) => {
    eqRef.current = values;
    filtersRef.current.forEach((filter, i) => {
      filter.gain.value = values[i];
    });
    const context = contextRef.current;
    if (headroomRef.current) headroomRef.current.gain.setTargetAtTime(eqHeadroom(values, context.sampleRate), context.currentTime, 0.03);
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

  const next = useCallback(
    (auto = false) => {
      if (auto && repeat === 'one') {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
        return;
      }
      if (index + 1 < queue.length) setIndex(index + 1);
      else if (repeat === 'all' && queue.length > 1) setIndex(0);
      else if (repeat === 'all' && queue.length === 1) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
      }
    },
    [index, queue.length, repeat]
  );

  const previous = useCallback(() => {
    const audio = audioRef.current;
    if (audio.currentTime > 4 || index <= 0) audio.currentTime = 0;
    else setIndex(index - 1);
  }, [index]);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!track) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }, [track]);
  remote.current = { toggle, next, previous, playing };

  const seek = useCallback((seconds) => {
    const audio = audioRef.current;
    const target = Math.max(0, Math.min(seconds, (audio.duration || seconds) - 0.25));
    audio.currentTime = target;
    setPosition(target);
  }, []);

  const playTracks = useCallback(
    (tracks, startAt = 0, options = {}) => {
      if (!tracks.length) return;
      orderRef.current = tracks;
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
      setQueue(list);
      setIndex(at);
      // Ist genau dieser Titel schon geladen (etwa pausiert nach dem Start), wechselt nichts – dann von vorn abspielen
      const audio = audioRef.current;
      if (audio.src.includes(`/Audio/${list[at].id}/`)) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
      }
    },
    [shuffle]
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

  const addToQueue = useCallback(
    (tracks) => {
      orderRef.current = [...orderRef.current, ...tracks];
      setQueue((q) => [...q, ...tracks]);
      if (index === -1) setIndex(0);
    },
    [index]
  );

  const playNext = useCallback(
    (tracks) => {
      orderRef.current = [...orderRef.current, ...tracks];
      setQueue((q) => [...q.slice(0, index + 1), ...tracks, ...q.slice(index + 1)]);
      if (index === -1) setIndex(0);
    },
    [index]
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

  // Radio: Jellyfin stellt passende Titel zu einem Titel, Album oder Künstler zusammen
  const startRadio = useCallback(
    async (itemId) => {
      try {
        const mix = await jf(`Items/${itemId}/InstantMix`, { limit: 80 });
        if (!mix.Items.length) return setError('Dazu findet Jellyfin keine passenden Titel.');
        playTracks(mix.Items.map(toTrack), 0, { shuffle: false });
      } catch (err) {
        setError(err.message);
      }
    },
    [playTracks]
  );

  // Favoriten: sofort anzeigen, bei einem Fehler zurücknehmen
  const isFavorite = useCallback((item) => favorites[item.id] ?? item.favorite ?? false, [favorites]);
  const toggleFavorite = useCallback(
    async (item) => {
      const wanted = !(favorites[item.id] ?? item.favorite ?? false);
      setFavorites((f) => ({ ...f, [item.id]: wanted }));
      try {
        await api(`/music/favorite/${item.id}`, { method: 'POST', body: { favorite: wanted } });
      } catch {
        setFavorites((f) => ({ ...f, [item.id]: !wanted }));
      }
    },
    [favorites]
  );

  // Schlummern: nach einer Zeit oder am Ende des Titels anhalten
  useEffect(() => {
    sleepRef.current = sleep;
    if (!sleep?.until) return undefined;
    const timer = setTimeout(() => {
      audioRef.current.pause();
      setSleep(null);
    }, Math.max(0, sleep.until - Date.now()));
    return () => clearTimeout(timer);
  }, [sleep]);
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
    radio: () => track && startRadio(track.id),
    sleep: sleepIn,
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
      native.setTrack(track, track?.imageId ? cover(track.imageId, 512) : null);
      native.setActions({
        play: () => audioRef.current.paused && toggle(),
        pause: () => !audioRef.current.paused && toggle(),
        previoustrack: previous,
        nexttrack: () => next(),
        seekto: (details) => Number.isFinite(details?.seekTime) && seek(details.seekTime),
      });
    });
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = track
      ? new MediaMetadata({
          title: track.name,
          artist: track.artist,
          album: track.album,
          artwork: track.imageId ? [{ src: cover(track.imageId, 512), sizes: '512x512' }] : [],
        })
      : null;
    session.setActionHandler('play', toggle);
    session.setActionHandler('pause', toggle);
    session.setActionHandler('previoustrack', previous);
    session.setActionHandler('nexttrack', () => next());
    session.setActionHandler('seekbackward', () => seek(audioRef.current.currentTime - 10));
    session.setActionHandler('seekforward', () => seek(audioRef.current.currentTime + 10));
  }, [track, toggle, previous, next, seek]);

  // Die Benachrichtigung der Android-App zeigt Stand und Fortschritt; gespult wird dort selbst weiter
  const reportNative = useCallback(() => {
    const audio = audioRef.current;
    android?.then((native) => native?.setState({ track, playing: !audio.paused, position: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : (track?.durationMs || 0) / 1000 }));
  }, [track]);
  useEffect(reportNative, [reportNative, playing, duration]);

  // Tastatur: Leertaste Pause, Pfeile spulen, Strg+Pfeile regeln die Lautstärke, N/P Titel, M stumm, F Favorit – außer beim Tippen
  useEffect(() => {
    const onKey = (e) => {
      const typing = e.target.closest?.('input, textarea, select, [contenteditable], [role="menu"], dialog.palette');
      // Strg+Pfeil hoch/runter regelt die Lautstärke; die Pfeile allein blättern weiter durch die Seite
      if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (typing) return;
        const step = e.key === 'ArrowUp' ? 0.05 : -0.05;
        setVolume((v) => Math.max(0, Math.min(1, Math.round((v + step) * 100) / 100)));
        e.preventDefault();
        return;
      }
      if (!track || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (typing) return;
      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        // Auf einem Knopf drückt die Leertaste diesen Knopf – außer auf einer Titelzeile: Dort stünde der Fokus
        // nach jedem Klick, und die Leertaste würde den Titel neu starten, statt zu pausieren
        if (e.target.closest?.('button, a') && !e.target.closest('.track')) return;
        toggle();
      } else if (key === 'arrowright') seek(audioRef.current.currentTime + 10);
      else if (key === 'arrowleft') seek(audioRef.current.currentTime - 10);
      else if (key === 'n') next();
      else if (key === 'p') previous();
      else if (key === 'm') toggleMute();
      else if (key === 'f') toggleFavorite(track);
      else return;
      e.preventDefault();
    };
    // Knöpfe lösen bei der Leertaste erst beim Loslassen aus; auf Titelzeilen bleibt es beim Pausieren
    const onKeyUp = (e) => {
      if (e.code === 'Space' && e.target.closest?.('.track')) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [track, toggle, seek, next, previous, toggleMute, toggleFavorite]);

  const audioEvents = {
    onPlay: () => {
      ensureAnalyser();
      setPlaying(true);
      if (!track) return;
      if (reported.current?.id === track.id) report('progress', track, false);
      else {
        reported.current = track;
        report('start', track);
      }
    },
    onPause: () => {
      setPlaying(false);
      if (track && reported.current?.id === track.id && !audioRef.current.ended) report('progress', track, true);
    },
    onTimeUpdate: (e) => setPosition(e.currentTarget.currentTime),
    onSeeked: reportNative,
    onDurationChange: (e) => {
      if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
    },
    onEnded: () => {
      if (sleepRef.current?.endOfTrack) return setSleep(null);
      next(true);
    },
    onError: () => {
      if (!track || !audioRef.current.getAttribute('src')) return;
      setPlaying(false);
      setError(`„${track.name}“ lässt sich nicht abspielen.`);
    },
  };

  const value = useMemo(
    () => ({
      queue, index, track, playing, volume, repeat, shuffle, sleep, error, eq, analyser: analyserRef, normalize, setNormalize,
      setEq, setVolume, setRepeat, toggle, next, previous, seek, playTracks, playNext, addToQueue, jumpTo, removeFromQueue, moveInQueue,
      clearUpcoming, toggleShuffle, startRadio, isFavorite, toggleFavorite, sleepIn, toggleMute,
    }),
    [
      queue, index, track, playing, volume, repeat, shuffle, sleep, error, eq, setEq, normalize,
      toggle, next, previous, seek, playTracks, playNext, addToQueue, jumpTo, removeFromQueue, moveInQueue,
      clearUpcoming, toggleShuffle, startRadio, isFavorite, toggleFavorite, sleepIn, toggleMute,
    ]
  );
  const progress = useMemo(() => ({ position, duration }), [position, duration]);

  return (
    <PlayerContext.Provider value={value}>
      <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
      {/* In der App kommt die Musik direkt von Jellyfin; der Klangregler braucht dafür CORS */}
      <audio ref={audioRef} preload="metadata" crossOrigin={isNative ? 'anonymous' : undefined} {...audioEvents} />
    </PlayerContext.Provider>
  );
}
