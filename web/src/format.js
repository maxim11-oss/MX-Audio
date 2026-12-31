export function clock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

const relative = new Intl.RelativeTimeFormat('de', { numeric: 'auto' });

export function ago(date) {
  const diff = (new Date(date).getTime() - Date.now()) / 1000;
  if (!Number.isFinite(diff)) return '';
  const steps = [[60, 'second'], [60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month'], [Infinity, 'year']];
  let value = diff;
  for (const [size, unit] of steps) {
    if (Math.abs(value) < size) return relative.format(Math.round(value), unit);
    value /= size;
  }
  return '';
}

// Zeitstempel aus dem Verlauf (Playback Reporting): ohne Zone, in der Ortszeit des Servers (siehe social/stats.js), mit
// sieben Nachkommastellen. Steht eine Zone dabei, gilt sie.
export function serverTime(at) {
  const text = String(at || '').trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1');
  return new Date(text);
}

// Hördauer in Worten
export function span(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} Std. ${rest} Min.` : `${hours} Std.`;
}

// Formatierer entstehen einmal im Modul: Sie anzulegen kostet rund fünfzigmal so viel wie eine Zahl zu schreiben
const numbers = new Intl.NumberFormat('de');
export const count = (n) => numbers.format(n);

// „1 Titel“, „1.204 Titel“
export const plural = (n, one, many) => `${count(n)} ${n === 1 ? one : many}`;

// Uhrzeit „09:05“; ohne gültiges Datum leer
const times = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
export const timeOfDay = (at) => {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : times.format(date);
};

// Der Tag in Ortszeit („2026-12-21“)
export const dayKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// Zahl und Einheit bleiben zusammen (geschütztes Leerzeichen): Am Handy brach „5 Std. 43 Min.“ sonst mitten durch
export const keep = (text) => String(text).replace(/ /g, ' ');

// „1 Wiedergabe“, „2 Wiedergaben“
export const playsText = (n) => keep(`${count(n)} ${n === 1 ? 'Wiedergabe' : 'Wiedergaben'}`);

// Kurzform für enge Stellen: „1 Mal“, „11 Mal“ (kein Malzeichen, Maxim 25.12.)
export const timesText = (n) => keep(`${count(n)} Mal`);
