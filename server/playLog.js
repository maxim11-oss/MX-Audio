// Protokoll der Wiedergabe-Störungen: Zeilen mit „[Wiedergabe]“ aus dem Fenster (useTrouble.js) und aus dem eigenen
// Server (hängende Streams in music.js). Unter Linux landen sie zusätzlich im Systemprotokoll (journalctl), unter
// Windows gibt es dafür keine Konsole; dort ist die Datei der einzige Weg zu sehen, was beim Stillstand los war
// (12.12.2026: der PC eines Freundes). Die Datei liegt im Datenordner der App (Windows: %APPDATA%\musikapp\wiedergabe.log).
import fs from 'node:fs';
import path from 'node:path';

// Größer wird die Datei nicht: dann wandert sie nach wiedergabe.log.1 (eine ältere bleibt), und es geht neu los
export const PLAY_LOG_MAX = 1024 * 1024;

export function createPlayLog(dir, { max = PLAY_LOG_MAX, echo = console.log } = {}) {
  const file = path.join(dir, 'wiedergabe.log');
  let size = null;
  function write(line) {
    const text = `${new Date().toISOString()} ${line}\n`;
    echo?.(line);
    try {
      if (size == null) size = fs.existsSync(file) ? fs.statSync(file).size : 0;
      if (size + text.length > max) {
        fs.renameSync(file, `${file}.1`);
        size = 0;
      }
      fs.appendFileSync(file, text);
      size += Buffer.byteLength(text);
    } catch {
      // Kein Platz oder kein Schreibrecht: das Protokoll ist nur eine Hilfe, die Wiedergabe geht vor
      size = null;
    }
  }
  return { file, write };
}
