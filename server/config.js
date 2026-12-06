import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const clean = (url) => String(url).replace(/\/+$/, '');

// Einstellungen aus einer .env: im Datenordner der App oder neben dem Programm (siehe .env.example)
export function loadConfig(dataDir) {
  for (const file of [path.join(dataDir, '.env'), path.join(ROOT, '.env')]) {
    if (fs.existsSync(file)) process.loadEnvFile(file);
  }
  const env = process.env;
  return {
    port: Number(env.PORT) || 4310,
    dataDir,
    webDir: path.join(ROOT, 'web', 'dist'),
    // Vorschlag im Anmeldeformular; die eingegebene Adresse merkt sich die App selbst
    jellyfin: clean(env.JELLYFIN_URL || ''),
    // Vorschlag für den Last.fm-Benutzernamen im Verbinden-Formular
    lastfmUser: env.LASTFM_USER || '',
    // SongDNA: Genius ergänzt Credits und Samples, wenn MusicBrainz nichts hat (Client Access Token)
    geniusToken: env.GENIUS_TOKEN || '',
    // Zum Anfragen von Musik: Adresse und Schlüssel (in Lidarr unter Einstellungen → Allgemein). Fehlt eins
    // von beiden, gilt Lidarr als nicht eingerichtet.
    lidarr: { url: clean(env.LIDARR_URL || ''), apiKey: env.LIDARR_URL ? env.LIDARR_API_KEY || '' : '' },
  };
}
