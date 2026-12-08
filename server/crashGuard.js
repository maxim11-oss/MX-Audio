import fs from 'node:fs';
import path from 'node:path';

// Abstürze abfangen: Fehler im Hauptprozess und im eingebauten Server landen in einer Protokolldatei und,
// sobald das Fenster geladen ist, im Speicher der Anzeige-Fehler (web/src/errorLog.js, Einstellungen, Programm).
// Ein Fehler in einer einzelnen Anfrage oder einem Hintergrundauftrag beendet den Prozess nicht.

export const ERROR_KEY = 'musikapp.errors';
const LOG_LIMIT = 200_000;
const STORE_LIMIT = 5;

// Kurzer Text zu einem Fehler: Meldung und die ersten Zeilen der Herkunft
export function describeCrash(error) {
  const message = error?.message ? `${error.name || 'Error'}: ${error.message}` : String(error);
  const stack = String(error?.stack || '')
    .replace(message, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4);
  return [message, ...(stack.length ? ['', ...stack] : [])].join('\n');
}

// Höchstens `max` Neustarts des Fensters innerhalb von `windowMs` (Endlosschleife vermeiden)
export function createRestartLimiter({ max = 3, windowMs = 5 * 60 * 1000, now = Date.now } = {}) {
  let times = [];
  return {
    // true: neu laden erlaubt (und gezählt); false: Grenze erreicht
    allow() {
      const t = now();
      times = times.filter((at) => t - at < windowMs);
      if (times.length >= max) return false;
      times.push(t);
      return true;
    },
    reset() {
      times = [];
    },
  };
}

// Neue Liste der Anzeige-Fehler mit den Einträgen aus dem Hauptprozess vorn (gleiche Form wie recordError)
export function mergeErrors(existing, entries, limit = STORE_LIMIT) {
  const list = Array.isArray(existing) ? existing : [];
  return [...entries.slice().reverse(), ...list].slice(0, limit);
}

// JavaScript für das Fenster: trägt die Einträge in den Fehlerspeicher der Oberfläche ein
export function injectionScript(entries) {
  return `(() => { try {
    const key = ${JSON.stringify(ERROR_KEY)};
    const entries = ${JSON.stringify(entries)};
    let list = []; try { list = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
    if (!Array.isArray(list)) list = [];
    localStorage.setItem(key, JSON.stringify([...entries.slice().reverse(), ...list].slice(0, ${STORE_LIMIT})));
    window.dispatchEvent(new Event('app:errors'));
  } catch {} })()`;
}

// Protokoll in dataDir/abstuerze.log (wird bei Überlänge halbiert) und eine Warteliste für die Oberfläche
export function createCrashLog(dir, { now = Date.now, platform = process.platform } = {}) {
  const file = path.join(dir, 'abstuerze.log');
  let pending = [];
  const write = (line) => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(file) && fs.statSync(file).size > LOG_LIMIT) {
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(-LOG_LIMIT / 2));
      }
      fs.appendFileSync(file, line);
    } catch {
      // Das Protokoll darf nie selbst zum Absturz führen
    }
  };
  return {
    file,
    record(source, error) {
      const at = now();
      const text = `${describeCrash(error)}\n\nPC · ${platform}`;
      write(`${new Date(at).toISOString()} · ${source}\n${text}\n\n`);
      pending = [{ at, source, text }, ...pending].slice(0, STORE_LIMIT);
    },
    // Wartende Einträge herausgeben (und leeren)
    take() {
      const out = pending;
      pending = [];
      return out;
    },
    hasPending: () => pending.length > 0,
  };
}

// Fängt nicht abgefangene Fehler und Versprechen des Prozesses ab
export function installCrashHandlers(log, target = process) {
  target.on('uncaughtException', (error) => {
    log.record('Hauptprozess', error);
    console.error('uncaughtException:', error?.stack || error);
  });
  target.on('unhandledRejection', (reason) => {
    log.record('Versprechen (Hauptprozess)', reason instanceof Error ? reason : new Error(String(reason)));
    console.error('unhandledRejection:', reason?.stack || reason);
  });
}
