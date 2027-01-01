import path from 'node:path';
import express from 'express';
import { createMemo } from './memo.js';
import { libraryLookup } from '../social/requestBook.js';
import { plain } from '../social/requestState.js';
import { MAX_ARTISTS, missingArtists, missingReleases, ownedIndex, seedArtists } from './discoverRule.js';

// Musik, die noch nicht auf dem Server liegt: neue Alben und Singles von Künstlern, die das Konto hört oder mag, und
// ähnliche Künstler. Beides von Deezer: ohne Schlüssel, mit Erscheinungstag, Bild und ähnlichen Künstlern aus einer
// Hand. Hinaus geht nur der Künstlername. Deezer erlaubt 50 Anfragen in 5 Sekunden; hier sind es höchstens etwa 25, eine
// nach der anderen. Jede Antwort wird gemerkt (discover.json), auch über den Neustart.
//
// Die Oberfläche bekommt sofort, was schon bekannt ist, und pending: true, solange im Hintergrund gesucht wird.

const API = 'https://api.deezer.com';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RELEASE_SEEDS = 40;
const SIMILAR_SEEDS = 10;
const GAP = 200; // Pause zwischen zwei Anfragen
const RENEW = 6 * HOUR; // danach sucht ein Abruf neu
const RETRY = 10 * 60 * 1000; // nach einem Fehlschlag frühestens wieder
const OWNED_MS = 5 * 60 * 1000;
const TYPES = { album: 'Album', ep: 'EP', single: 'Single' };

// Deezer liefert ohne eigenes Bild eine graue Fläche (leere Kennung in der Adresse)
const picture = (url) => (/^https:\/\//.test(url || '') && !/\/(artist|cover)\/\//.test(url) ? url : null);

export function createDiscover(dataDir, music, { fetchImpl, now = Date.now, gap = GAP } = {}) {
  const memo = (name, keep, limit) => createMemo(path.join(dataDir, `discover-${name}.json`), { field: 'found', limit, keep, now });
  const candidates = memo('artists', (found) => (found.length ? 30 * DAY : 7 * DAY), 1500);
  const discographies = memo('albums', () => 20 * HOUR, 400);
  const relatives = memo('related', () => 30 * DAY, 300);

  // Immer nur eine Anfrage zugleich, mit Abstand
  let line = Promise.resolve();
  function ask(route) {
    const turn = line.then(async () => {
      if (typeof process !== 'undefined' && process.env?.MX_NO_RELATED) throw new Error('Deezer ist abgeschaltet.');
      const res = await (fetchImpl || fetch)(`${API}/${route}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Deezer antwortet mit ${res.status}`);
      const data = await res.json();
      // Zu viele Anfragen meldet Deezer mit Status 200 und einem error-Feld
      if (!Array.isArray(data?.data)) throw new Error(data?.error?.message || 'Deezer antwortet anders als erwartet');
      return data.data;
    });
    line = turn.catch(() => {}).then(() => new Promise((resolve) => setTimeout(resolve, gap)));
    return turn;
  }

  const albumsOf = (id) =>
    discographies.get(String(id), async () =>
      (await ask(`artist/${id}/albums?limit=100`))
        .filter((album) => TYPES[album.record_type])
        .map((album) => ({ title: album.title, type: TYPES[album.record_type], date: album.release_date, image: picture(album.cover_big || album.cover_medium), fans: Number(album.fans) || 0 }))
    );

  // Der Künstler bei Deezer. Namen gibt es doppelt: Es zählt nur, wer etwas herausgebracht hat, das hier auf dem Server liegt
  async function identify(name, owned) {
    const named = await candidates.get(plain(name), async () =>
      (await ask(`search/artist?${new URLSearchParams({ q: name, limit: '10' })}`))
        .filter((hit) => plain(hit.name) === plain(name))
        .sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))
        .slice(0, 3)
        .map((hit) => ({ id: hit.id, name: hit.name }))
    );
    for (const hit of named) {
      const albums = await albumsOf(hit.id);
      if (albums.some((album) => owned.title(name, album.title))) return { ...hit, albums };
    }
    return null;
  }

  // ── Was das Konto hat und hört ──
  const lookup = libraryLookup(async (route) => {
    const url = new URL(route, 'http://x');
    return music.library(url.pathname.slice(1), Object.fromEntries(url.searchParams));
  });
  let ownedKept = null; // { user, at, job }
  function ownedNow(user) {
    if (ownedKept?.user === user && now() - ownedKept.at < OWNED_MS) return ownedKept.job;
    const entry = { user, at: now() };
    entry.job = Promise.all([lookup.albums(), music.libraryTracks()]).then(([albums, tracks]) => ownedIndex({ albums, tracks: tracks || [] }));
    entry.job.catch(() => ownedKept === entry && (ownedKept = null));
    ownedKept = entry;
    return entry.job;
  }

  async function seeds() {
    const items = (params) => music.library('Items', { recursive: 'true', enableImages: 'false', ...params }).then((data) => data?.Items || []);
    const followed = async () => {
      const list = (await music.social?.call('/library', { timeout: 8000 }))?.library || [];
      const ids = list.filter((entry) => entry.type === 'artist').map((entry) => entry.id).slice(0, 100);
      return ids.length ? items({ ids: ids.join(','), enableUserData: 'false' }) : [];
    };
    const [played, liked, favorites, follows] = await Promise.all([
      items({ includeItemTypes: 'Audio', filters: 'IsPlayed', sortBy: 'PlayCount', sortOrder: 'Descending', limit: '400' }),
      items({ includeItemTypes: 'Audio,MusicAlbum', isFavorite: 'true', enableUserData: 'false', limit: '400' }),
      music.library('Artists', { isFavorite: 'true', limit: '100', enableUserData: 'false' }).then((data) => data?.Items || []).catch(() => []),
      followed().catch(() => []),
    ]);
    return seedArtists({ played, liked, artists: [...favorites, ...follows].map((artist) => artist.Name) }, RELEASE_SEEDS);
  }

  // ── Suche im Hintergrund, je Konto ──
  const states = new Map(); // Konto → { releases, artists, at, failedAt, job }
  const userOf = () => music.account?.() || 'konto';
  async function search(state, user) {
    const owned = await ownedNow(user);
    const names = await seeds();
    const releases = [];
    const groups = [];
    let trouble = 0;
    for (const [rank, name] of names.entries()) {
      // Antwortet Deezer mehrmals nicht, ist es gerade weg: nicht weiter anklopfen
      if (trouble >= 3) throw new Error('Deezer antwortet nicht.');
      if (userOf() !== user) return;
      try {
        const artist = await identify(name, owned);
        if (!artist) continue;
        for (const album of artist.albums) releases.push({ artist: name, title: album.title, type: album.type, date: album.date, image: album.image });
        if (rank < SIMILAR_SEEDS) {
          const related = await relatives.get(String(artist.id), async () => (await ask(`artist/${artist.id}/related?limit=20`)).map((one) => ({ id: one.id, name: one.name, image: picture(one.picture_big || one.picture_medium) })));
          groups.push({ seed: name, related });
        }
        // Was schon gefunden ist, steht gleich da
        state.releases = releases.slice();
      } catch {
        trouble += 1;
      }
    }
    state.releases = releases;
    // Zu jedem ähnlichen Künstler das bekannteste Album: Das ist es, was der Knopf anfragt
    const artists = [];
    for (const artist of missingArtists(groups, owned, MAX_ARTISTS)) {
      const albums = await albumsOf(artist.id).catch(() => []);
      const best = [...albums].sort((a, b) => (b.type === 'Album') - (a.type === 'Album') || b.fans - a.fans)[0];
      if (best) artists.push({ name: artist.name, image: artist.image, because: artist.because, album: { title: best.title, type: best.type, date: best.date, image: best.image } });
    }
    state.artists = artists;
    state.at = now();
  }

  function current() {
    const user = userOf();
    if (!states.has(user)) states.set(user, { releases: [], artists: [], at: 0, failedAt: 0, job: null });
    const state = states.get(user);
    if (!state.job && now() - state.at > RENEW && now() - state.failedAt > RETRY) {
      state.job = search(state, user)
        .catch(() => (state.failedAt = now()))
        .finally(() => (state.job = null));
    }
    return { state, user };
  }

  const router = express.Router();
  // { releases: [{ artist, title, type, date, image }], artists: [{ name, image, because, album }], pending }
  router.get('/', async (req, res) => {
    const { state, user } = current();
    const pending = Boolean(state.job);
    if (!state.releases.length && !state.artists.length) return res.json({ releases: [], artists: [], pending });
    // Was inzwischen angekommen ist, fällt auch ohne neue Suche heraus
    const owned = await ownedNow(user).catch(() => null);
    if (!owned) return res.json({ releases: [], artists: [], pending });
    return res.json({
      releases: missingReleases(state.releases, owned, now()),
      artists: state.artists.filter((artist) => !owned.artist(artist.name)),
      pending,
    });
  });
  return { router, settled: () => current().state.job };
}
