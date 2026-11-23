import { isNative } from './api.js';

// Merkt sich die letzten Anzeige-Fehler im Speicher des Geräts, damit nach einem schwarzen Bildschirm
// nachzulesen ist, was passiert ist (Einstellungen, Programm, "Anzeige-Fehler"). Es verlässt nichts das Gerät.
const KEY = 'musikapp.errors';
const LIMIT = 5;
// Netzwerkfehler und Abbrüche sind normal (Heimnetz weg, Seite gewechselt) und sagen nichts über die Anzeige
const NOISE = /failed to fetch|networkerror|load failed|network request|abort|timeout|timed out|resizeobserver loop|script error/i;

const lines = (text, count) =>
  String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, count);

// Kurzer Fehlertext zum Lesen und Kopieren: Meldung, Stelle im Code, betroffene Komponenten, Gerät
export function describeError(error, componentStack) {
  const message = error?.message ? `${error.name || 'Error'}: ${error.message}` : String(error);
  const stack = lines(String(error?.stack || '').replace(message, ''), 4);
  const parts = lines(componentStack, 4);
  const agent = navigator.userAgent.match(/(Chrome|Firefox|Safari)\/[\d.]+/)?.[0] || navigator.userAgent.slice(0, 50);
  return [
    message,
    ...(stack.length ? ['', ...stack] : []),
    ...(parts.length ? ['', 'In: ' + parts.join(' < ')] : []),
    '',
    `${isNative ? 'App' : 'Browser'} · ${agent} · ${window.innerWidth}x${window.innerHeight} · ${window.devicePixelRatio}x`,
  ].join('\n');
}

export function readErrors() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function clearErrors() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Ohne Speicher gibt es nichts zu löschen
  }
  window.dispatchEvent(new Event('app:errors'));
}

export function recordError(source, error, componentStack) {
  if (NOISE.test(String(error?.message || error))) return;
  try {
    const text = describeError(error, componentStack);
    const list = readErrors();
    // Derselbe Fehler kurz hintereinander (etwa bei jedem Bild) zählt nur einmal
    if (list[0]?.text === text && Date.now() - list[0].at < 10_000) return;
    list.unshift({ at: Date.now(), source, text });
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, LIMIT)));
    window.dispatchEvent(new Event('app:errors'));
  } catch {
    // Der Fehlerspeicher darf nie selbst einen Fehler auslösen
  }
}

// Fehler außerhalb des Zeichnens (Ereignisse, Versprechen) landen ebenfalls im Speicher
export function installErrorLog() {
  window.addEventListener('error', (event) => recordError('Fehler', event.error || new Error(event.message)));
  window.addEventListener('unhandledrejection', (event) =>
    recordError('Versprechen', event.reason instanceof Error ? event.reason : new Error(String(event.reason)))
  );
}
