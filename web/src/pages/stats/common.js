import { useState } from 'react';

// Vier Zeiträume, damit die Leiste am Handy in eine Reihe passt (6.12.: vorher sieben, am Handy drei Reihen vor der
// ersten Zahl). Woche, Monat und Jahr sind Kalenderzeiträume (ab Montag, ab dem Ersten, ab 1. Januar; Maxim 20.12.).
// Der Server kennt weiter auch 14, 30, 60, 90 und 365 Tage (server: social/stats.js, Last.fm: server/lastfm.js)
export const RANGES = [
  ['7', 'Woche'],
  ['month', 'Monat'],
  ['year', 'Jahr'],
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

// So viele zuletzt gehörte Titel zeigt die Statistik (nur mit Last.fm)
export const RECENT = 5;

// „diese Woche“, „dieses Jahr“, … für Sätze. since: erster Tag mit Hördaten, bei „Alles“
const PERIODS = { 7: 'diese Woche', month: 'diesen Monat', year: 'dieses Jahr' };
export const periodText = (range, since) => PERIODS[range] || (since ? `seit ${dayLabel(since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'insgesamt');

export const minutesOf = (seconds) => number.format(Math.round(seconds / 60));

export const dayLabel = (date, options) => new Date(`${date}T12:00:00`).toLocaleDateString('de', options);

export const NONE = [];

// Eigener Name vom letzten Mal (useMusicAccount.js merkt ihn): steht schon da, bevor der Vergleich mit Freunden antwortet
export function lastUserName() {
  try {
    return JSON.parse(localStorage.getItem('musikapp.lastStatus') || 'null')?.userName || '';
  } catch {
    return '';
  }
}
