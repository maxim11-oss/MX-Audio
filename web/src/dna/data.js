import { useCallback, useEffect, useState } from 'react';
import { api, jf } from '../api.js';
import { toTrack, usePlayerActions } from '../player.jsx';

// SongDNA, Datenschicht: Ansichten für den Stapel, Abfragen an den Server (gemerkt, mit Nachfragen), Vorladen und
// Abspielen. Keine Oberfläche (dna.jsx, dna/*.jsx)

export const songView = (id, name, imageId = null, tintId = imageId) => ({ type: 'dna-song', id: `dna:song:${id}`, songId: id, name, imageId, tintId });
export const personView = (key, name, imageId = null, tintId = null) => ({ type: 'dna-person', id: `dna:person:${key}`, key, name, imageId, tintId });
export const pairView = (a, b, names = [], tintId = null) => ({ type: 'dna-pair', id: `dna:pair:${a}:${b}`, a, b, names, tintId });

export const fromDna = (id, name) => ({ type: 'dna', id, label: 'Aus SongDNA', name });

// ── Daten ──
// Eine Anfrage je Pfad, gemerkt: Die Karte im Player und die Seite fragen dasselbe, der Server soll es nur einmal tun
const memory = new Map();
export function ask(path) {
  let job = memory.get(path);
  if (!job) {
    job = api(path).then(
      (data) => {
        // Noch ohne MusicBrainz: nicht merken, die nächste Frage holt den neueren Stand
        if (data?.complete === false) memory.delete(path);
        return data;
      },
      (err) => {
        memory.delete(path);
        throw err;
      }
    );
    memory.set(path, job);
    if (memory.size > 60) memory.delete(memory.keys().next().value);
  }
  return job;
}

// Fehlt MusicBrainz/Genius noch (complete: false), holt der Server es im Hintergrund weiter. Die Seite fragt dann von
// selbst nach, bis es da ist: erst schnell (MusicBrainz braucht meist 2 bis 4 s), dann alle 3 s, höchstens 10 Mal
// (jede Frage wartet am Server bis zu 1,5 s, zusammen rund 40 s). Der alte Stand bleibt stehen, neue Kreise kommen dazu.
const REFRESH_TRIES = 10;
const REFRESH_PAUSES = [800, 1500, 2500];
const refreshPause = (round) => REFRESH_PAUSES[round] ?? 3000;

// path null: nichts fragen (Karte ohne passenden Titel)
export function useDna(path) {
  const [state, setState] = useState({ path: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const [refresh, setRefresh] = useState({ path, n: 0 });
  const round = refresh.path === path ? refresh.n : 0;
  useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    let timer = null;
    if (attempt) memory.delete(path);
    ask(path)
      .then((data) => {
        if (!alive) return;
        setState({ path, data, error: null });
        if (data?.complete === false && round < REFRESH_TRIES) {
          timer = setTimeout(() => setRefresh({ path, n: round + 1 }), refreshPause(round));
        }
      })
      // Beim Nachfragen bleibt der letzte Stand stehen; nur ohne Stand zeigt die Seite den Fehler
      .catch((err) => alive && !round && setState({ path, data: null, error: err.message || 'Nicht erreichbar' }));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [path, attempt, round]);
  const current = state.path === path;
  const data = current ? state.data : null;
  // waiting: MusicBrainz fehlt noch und die Seite fragt weiter nach
  const waiting = data?.complete === false && round < REFRESH_TRIES;
  const retry = () => {
    // Fehler weg, damit wieder „wird geladen“ steht, solange die neue Frage läuft
    setState((old) => ({ ...old, error: null }));
    setAttempt((n) => n + 1);
  };
  return { data, waiting, error: current ? state.error : null, retry };
}

// Vorladen: Der Player fragt die SongDNA des laufenden und des nächsten Titels schon, bevor jemand die Karte
// öffnet. Der Server holt dabei MusicBrainz/Genius im Hintergrund; ist der Titel dran, ist alles schon da.
export const songPath = (track) => (!track || track.spotify || track.local || !track.id ? null : `/music/dna/song/${encodeURIComponent(track.id)}`);
export function useDnaPrefetch(current, next) {
  const now = songPath(current);
  const later = songPath(next);
  useEffect(() => {
    if (now) ask(now).catch(() => {});
    // Der nächste erst kurz danach, damit der laufende Titel Vorrang hat
    const timer = later ? setTimeout(() => ask(later).catch(() => {}), 1500) : null;
    return () => clearTimeout(timer);
  }, [now, later]);
}

// Abspielen: die Titel der Liste mit allen Feldern aus Jellyfin holen (toTrack), sonst aus den Angaben der Seite
const fallbackTrack = (song) => ({
  id: song.id,
  name: song.name,
  artist: (song.artists || []).join(', '),
  mainArtist: song.artists?.[0] || '',
  album: '',
  albumId: song.albumId || null,
  artistId: null,
  imageId: song.imageId || null,
  durationMs: 0,
  favorite: false,
});
async function tracksOf(songs) {
  const found = new Map();
  for (let i = 0; i < songs.length; i += 50) {
    const ids = songs.slice(i, i + 50).map((song) => song.id);
    try {
      const data = await jf('Items', { ids: ids.join(','), fields: 'ArtistItems,AlbumArtists' });
      for (const item of data.Items || []) found.set(item.Id, toTrack(item));
    } catch {
      // Ein Block ohne Antwort spielt mit den Angaben der Seite
    }
  }
  return songs.map((song) => found.get(song.id) || fallbackTrack(song));
}
// Nur der zuletzt angetippte Titel spielt: Bei schnellen Tipps kann eine ältere Abfrage später fertig werden und sonst
// den neueren Titel überschreiben
let playTurn = 0;
export function usePlaySongs(from) {
  const player = usePlayerActions();
  return useCallback(
    async (songs, index) => {
      const turn = ++playTurn;
      const tracks = await tracksOf(songs);
      if (turn === playTurn) player.playTracks(tracks, index, { from });
    },
    [player, from]
  );
}
