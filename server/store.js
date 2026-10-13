import fs from 'node:fs';
import path from 'node:path';

// Kleine JSON-Datei für die Anmeldung bei Jellyfin, Last.fm und Spotify und die Wunschlisten importierter Playlists
export class Store {
  constructor(dir) {
    this.file = path.join(dir, 'musikapp.json');
    this.data = { server: null, jellyfin: null, deviceId: null, lastfm: null, spotifyClientId: null, spotify: null, imports: {}, lidarr: null };
    fs.mkdirSync(dir, { recursive: true });
    try {
      Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (err) {
      if (err.code !== 'ENOENT') throw new Error(`${this.file} ist beschädigt: ${err.message}`);
    }
  }

  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
