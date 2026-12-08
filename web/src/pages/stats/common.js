import { useState } from 'react';

// Vier Zeiträume, damit die Leiste am Handy in eine Reihe passt (6.12.: vorher sieben, am Handy drei Reihen vor der
// ersten Zahl). Der Server kennt weiter auch 14, 60 und 90 Tage (server: social/stats.js, Last.fm: server/lastfm.js)
export const RANGES = [
  ['7', 'Woche'],
  ['30', 'Monat'],
  ['365', 'Jahr'],
  ['all', 'Alles'],
];

export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

export const number = new Intl.NumberFormat('de');

// Ob Last.fm in die Ranglisten einfließt; bleibt auf diesem Gerät gespeichert (Standard: an)
const LASTFM_KEY = 'musikapp.stats.lastfm';

export function useLastfmChoice() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(LASTFM_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const set = (value) => {
    setOn(value);
    try {
      localStorage.setItem(LASTFM_KEY, value ? '1' : '0');
    } catch {
      /* ohne Speicher gilt die Wahl bis zum Schließen */
    }
  };
  return [on, set];
}

// Wie im Spotify-Profil: eine Reihe Künstler und Alben, eine kurze Songliste
export const SHORT = { artists: 6, albums: 6, tracks: 5, recent: 5 };

export const minutesOf = (seconds) => number.format(Math.round(seconds / 60));

export const dayLabel = (date, options) => new Date(`${date}T12:00:00`).toLocaleDateString('de', options);

// ── „Dein Jahr“: Rückblick wie Spotify Wrapped, aber aus dem, was die Statistik schon kennt ──
// Der Server liefert nur feste Zeiträume, das Jahr sind darum die letzten 365 Tage (nicht das Kalenderjahr).
// Quellen: /music/stats?range=365 (Jellyfin) und, wenn verbunden, /lastfm/overview?days=365; je Eintrag die höhere Zahl.
export const RECAP_RANGE = '365';

export const NONE = [];
