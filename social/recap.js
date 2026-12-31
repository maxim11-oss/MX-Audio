// Ein ganzer Jahresrückblick im Chat (Maxims Wunsch vom 21.12.2026): Der Absender schickt die Zahlen seines Rückblicks
// mit, der Freund sieht ihn in seiner App mit allen Animationen. Hier wird alles auf bekannte Felder und Grenzen
// gebracht. Bildadressen gehen nicht mit (keine fremden Server im Chat des anderen): Nur Bibliotheks-Kennungen, die
// App des Empfängers sucht fehlende Bilder selbst. null, wenn die Daten unbrauchbar sind.

import { personalScenes } from './recapPersonal.js';
import { cleanText } from './limits.js';

const HEX = /^[0-9a-f]{32}$/i;
const TAG = /^[0-9a-zA-Z_-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SECONDS = 400 * 86400;

// Wie Chattexte: ohne Steuer- und unsichtbare Zeichen, einzeilig
const text = (value, max) => (typeof value === 'string' ? cleanText(value).slice(0, max) : '');
const count = (value, max = 1e9) => (Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : 0);
const id = (value) => (typeof value === 'string' && HEX.test(value) ? value : null);
const date = (value) => (typeof value === 'string' && DATE.test(value) ? value : null);

function entry(raw, kind) {
  if (!raw || typeof raw !== 'object') return null;
  const name = text(raw.name, 150);
  if (!name) return null;
  const out = { name, plays: count(raw.plays) };
  if (kind !== 'artist') out.artist = text(raw.artist, 150);
  if (kind === 'artist') out.time = count(raw.time, MAX_SECONDS);
  if (kind === 'track') {
    const item = raw.item;
    const albumId = item && id(item.AlbumId);
    if (albumId) out.item = { Id: id(item.Id) || albumId, AlbumId: albumId, ...(typeof item.AlbumPrimaryImageTag === 'string' && TAG.test(item.AlbumPrimaryImageTag) && { AlbumPrimaryImageTag: item.AlbumPrimaryImageTag }) };
  } else if (id(raw.id)) {
    out.id = raw.id;
    out.hasImage = raw.hasImage === true;
  }
  return out;
}

const list = (value, max, kind) => (Array.isArray(value) ? value.slice(0, max).map((raw) => entry(raw, kind)).filter(Boolean) : []);
const span = (raw, max = 40) => (raw && typeof raw === 'object' && text(raw.label, max) ? { label: text(raw.label, max), seconds: count(raw.seconds, MAX_SECONDS) } : null);

export function cleanRecap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const daily = Array.isArray(raw.daily) && raw.daily.length <= 366 ? raw.daily.map((s) => count(s, 86400)) : [];
  const weekdays = Array.isArray(raw.weekdays) && raw.weekdays.length === 7 ? raw.weekdays.map((s) => count(s, MAX_SECONDS)) : Array(7).fill(0);
  const best = raw.best && date(raw.best.date) ? { date: raw.best.date, seconds: count(raw.best.seconds, 86400) } : null;
  const streak = raw.streak && date(raw.streak.start) && date(raw.streak.end) ? { length: count(raw.streak.length, 366), start: raw.streak.start, end: raw.streak.end } : null;
  const weekday = raw.weekday && Number.isInteger(raw.weekday.index) && raw.weekday.index >= 0 && raw.weekday.index <= 6 && span(raw.weekday, 20) ? { index: raw.weekday.index, ...span(raw.weekday, 20) } : null;
  const genres = Array.isArray(raw.genres)
    ? raw.genres.slice(0, 3).filter((g) => Array.isArray(g) && text(g[0], 60)).map((g) => [text(g[0], 60), count(g[1])])
    : [];
  const recap = {
    ...personalScenes(raw),
    period: text(raw.period, 60),
    seconds: count(raw.seconds, MAX_SECONDS),
    estimated: raw.estimated === true,
    activeDays: count(raw.activeDays, 366),
    daily,
    best,
    streak,
    songs: count(raw.songs),
    artistCount: count(raw.artistCount),
    artistCountIsMin: raw.artistCountIsMin === true,
    artists: list(raw.artists, 5, 'artist'),
    albums: list(raw.albums, 1, 'album'),
    tracks: list(raw.tracks, 5, 'track'),
    genres,
    month: span(raw.month),
    weekdays,
    weekday,
  };
  // Ein Rückblick ohne Hörzeit und ohne Titel ist keiner
  if (!recap.seconds && !recap.tracks.length && !recap.artists.length) return null;
  return recap;
}
