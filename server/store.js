import fs from 'node:fs';
import path from 'node:path';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Kleine JSON-Datei für die Anmeldung bei Jellyfin, Last.fm und Spotify und die Wunschlisten importierter Playlists.
// Daneben liegt musikapp.json.bak mit dem letzten Stand, der sich lesen ließ: Ist die Datei nach einem Stromausfall
// leer oder zerschossen, startet die App damit statt gar nicht. Die kaputte Datei bleibt zum Nachsehen liegen.
export class Store {
  constructor(dir) {
    this.file = path.join(dir, 'musikapp.json');
    this.data = { server: null, jellyfin: null, deviceId: null, lastfm: null, spotifyClientId: null, spotify: null, imports: {}, lidarr: null };
    fs.mkdirSync(dir, { recursive: true });
    const main = this.read(this.file);
    if (main.data) {
      Object.assign(this.data, main.data);
      this.backup(main.text);
    } else {
      if (main.broken) this.setAside(main.broken);
      const spare = this.read(`${this.file}.bak`);
      if (spare.data) {
        console.error('Einstellungen aus der Sicherung wiederhergestellt.');
        Object.assign(this.data, spare.data);
        this.save();
      }
    }
    if (!isObject(this.data.imports)) this.data.imports = {};
  }

  read(file) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      const data = JSON.parse(text);
      return isObject(data) ? { text, data } : { broken: new Error('Unerwarteter Inhalt') };
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      // Nicht lesbar heißt nicht kaputt (Rechte, Laufwerk): Dann nichts überschreiben
      if (err.code) throw new Error(`${file} lässt sich nicht lesen: ${err.message}`);
      return { broken: err };
    }
  }

  setAside(reason) {
    console.error(`${this.file} ist beschädigt: ${reason.message}`);
    try {
      fs.renameSync(this.file, `${this.file}.defekt-${Date.now()}`);
    } catch {
      // Bleibt sie liegen, überschreibt sie das nächste Speichern
    }
  }

  // Immer derselbe Inhalt wie die Hauptdatei: Nach dem Abmelden darf auch hier kein Zugang mehr stehen. Auf dem Handy
  // (kein echtes Dateisystem) unnötig, dort ist jedes Schreiben unteilbar.
  backup(text) {
    if (!fs.openSync) return;
    try {
      fs.writeFileSync(`${this.file}.bak`, text, { mode: 0o600 });
    } catch {
      // Ohne Sicherung geht es weiter wie bisher
    }
  }

  save() {
    const tmp = `${this.file}.tmp`;
    const text = JSON.stringify(this.data, null, 2);
    if (fs.openSync) {
      // Erst wirklich auf das Laufwerk, dann umbenennen: Sonst kann nach einem Stromausfall eine leere Datei dastehen
      const handle = fs.openSync(tmp, 'w', 0o600);
      try {
        fs.writeFileSync(handle, text);
        fs.fsyncSync(handle);
      } finally {
        fs.closeSync(handle);
      }
    } else fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.backup(text);
  }
}
