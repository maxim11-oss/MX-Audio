import fs from 'node:fs';
import { songKey, versionGroups } from '../web/src/sameSong.js';

// Alle Titel der Bibliothek, schlank (Id, Name, Künstler, Länge, Album): für die Wiedergabezahlen über alle Versionen
// eines Songs (web/src/sameSong.js) und für den Playlist-Import. Jellyfin braucht für die ganze Liste bei 18.000
// Titeln 17–22 s und verlangsamt in dieser Zeit alles andere. Darum liegt die Liste auf der Platte (am PC im
// Datenordner) und ist nach dem Start sofort da; Jellyfin wird nur noch nach dem gefragt, was sich seither geändert hat.
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const TIMING = {
  // Mit Datei: erste Nachfrage nach Änderungen frühestens 60 s nach dem Start (die Oberfläche feuert beim Start ~25
  // Anfragen), dann alle 10 Minuten
  incrementalFirst: MINUTE,
  incrementalEvery: 10 * MINUTE,
  // Die ganze Liste (nur sie bemerkt gelöschte Titel): frühestens 10 Minuten nach dem Start, höchstens alle 24 Stunden
  fullFirst: 10 * MINUTE,
  fullEvery: 24 * HOUR,
  // Ganz ohne Liste (erster Start überhaupt): wie bisher, aber nicht vor 20 s
  coldFirst: 20 * 1000,
  // Sicherheitsabstand für minDateLastSaved (Uhren, Speichern in Jellyfin kurz nach der Anfrage)
  overlap: HOUR,
};
const FILE_VERSION = 1;
const FIELDS = ['Id', 'Name', 'Artists', 'AlbumArtist', 'RunTimeTicks', 'Album'];
const slim = (item) => Object.fromEntries(FIELDS.map((name) => [name, item[name]]));

// Wie store.js: erst wirklich auf das Laufwerk, dann umbenennen. Am Handy gibt es kein openSync (dort wird nichts
// gespeichert, siehe music.js).
function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  const handle = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeFileSync(handle, text);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(tmp, file);
}

// file: Pfad der Datei (null: nur im Speicher)
// who(): Kennzeichen des Kontos (Server und Benutzer) oder null, solange keiner verbunden ist
// fetchItems(params): Jellyfin fragen, bringt { Items } (null: nicht verbunden); enrich: Gastkünstler einsetzen
// heavy: Schlange für schwere Abfragen (heavy.js); sinceStart: Millisekunden seit dem Prozessstart
export function createVersions({ file = null, who, fetchItems, enrich = (data) => data, heavy = (job) => job(), sinceStart = () => Infinity, timing = TIMING, now = Date.now }) {
  let list = null; // { who, at, fullAt, map: Map(Id → Titel), items: [], tracks, songs }
  let generation = 0; // zählt Konto- und Abmeldewechsel hoch: Antworten eines alten Kontos werden verworfen
  let running = null; // { full, promise }
  let timer = null;
  let savedAt = 0; // Zeitpunkt der Liste, den die Datei zuletzt trug
  let lastTry = 0; // letzter Versuch, ob geglückt oder nicht: bei Fehlern nicht im Sekundentakt nachfragen

  function read() {
    if (!file) return;
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved?.v !== FILE_VERSION || typeof saved.who !== 'string' || !Array.isArray(saved.items) || !Number.isFinite(saved.at)) return;
      const items = saved.items.filter((item) => item && typeof item.Id === 'string');
      list = build(saved.who, saved.at, Number.isFinite(saved.fullAt) ? saved.fullAt : saved.at, new Map(items.map((item) => [item.Id, item])));
      savedAt = saved.at;
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`${file} ist nicht lesbar und wird neu geladen: ${err.message}`);
    }
  }
  const build = (owner, at, fullAt, map) => ({ who: owner, at, fullAt, map, items: [...map.values()], tracks: null, songs: null });
  read();

  function save() {
    if (!file || !list) return;
    try {
      writeAtomic(file, JSON.stringify({ v: FILE_VERSION, who: list.who, at: list.at, fullAt: list.fullAt, items: list.items }));
      savedAt = list.at;
    } catch (err) {
      console.error(`${file} nicht gespeichert: ${err.message}`);
    }
  }

  // Die Liste eines anderen Kontos oder Servers gilt nicht
  function current() {
    const owner = who();
    if (list && list.who !== owner) {
      list = null;
      if (file) fs.rmSync(file, { force: true });
    }
    return owner ? list : null;
  }

  // Alles, was Jellyfin liefert, kommt mit Gastkünstlern in die Liste (credits.enrichAll)
  async function ask(extra) {
    const data = await fetchItems({ includeItemTypes: 'Audio', recursive: 'true', enableUserData: 'false', enableImages: 'false', limit: '200000', ...extra });
    return data ? enrich(data).Items.map(slim) : null;
  }

  async function load(full) {
    const owner = who();
    if (!owner) return null;
    const mine = generation;
    const before = current();
    const incremental = !full && before;
    const started = now();
    lastTry = started;
    const fetched = await (incremental ? ask({ minDateLastSaved: new Date(before.at - timing.overlap).toISOString() }) : heavy(() => ask({})));
    // Inzwischen abgemeldet oder anderes Konto: die Antwort gehört niemandem mehr
    if (!fetched || mine !== generation || who() !== owner) return current()?.items || [];
    if (incremental && !fetched.length) {
      // Nichts geändert: nur der Zeitpunkt rückt vor, die Datei nur ab und zu (der Zeitpunkt darin soll nicht uralt werden)
      before.at = started;
      if (started - savedAt > HOUR) save();
      return before.items;
    }
    const map = incremental ? new Map(before.map) : new Map();
    for (const item of fetched) map.set(item.Id, item);
    list = build(owner, started, incremental ? before.fullAt : started, map);
    save();
    return list.items;
  }

  // Eine Auffrischung läuft höchstens einmal; wer währenddessen fragt, wartet auf dieselbe. Eine vollständige, die
  // eine laufende teilweise überholt, kommt danach.
  function refresh(full = false) {
    if (running) return running.full || !full ? running.promise : running.promise.catch(() => {}).then(() => refresh(true));
    const entry = { full };
    entry.promise = load(full).finally(() => {
      if (running === entry) running = null;
    });
    running = entry;
    return entry.promise;
  }

  // Wann ist die nächste Auffrischung dran, und welche?
  function next() {
    const mine = current();
    const sinceBoot = sinceStart();
    const retry = lastTry + timing.incrementalEvery - now();
    if (!mine) return { full: true, wait: Math.max(timing.coldFirst - sinceBoot, lastTry ? lastTry + MINUTE - now() : 0, 0) };
    const full = Math.max(0, timing.fullFirst - sinceBoot, mine.fullAt + timing.fullEvery - now(), retry);
    const incremental = Math.max(0, timing.incrementalFirst - sinceBoot, mine.at + timing.incrementalEvery - now(), retry);
    return full <= incremental ? { full: true, wait: full } : { full: false, wait: incremental };
  }
  function plan() {
    clearTimeout(timer);
    const { full, wait } = next();
    timer = setTimeout(async () => {
      if (who()) await refresh(full).catch(() => {});
      plan();
    }, Math.max(wait, 1000));
    timer.unref?.();
  }

  // Die Liste für die Wiedergabezahlen. Mit Liste wartet das nie auf Jellyfin. Ohne: bis zu 2 s, sonst gilt jeder
  // Eintrag für sich (leere Liste); vor Ablauf der Anlaufzeit wird dafür auch nichts angestoßen.
  async function items() {
    const mine = current();
    if (mine) return mine.items;
    if (!running && sinceStart() < timing.coldFirst) return [];
    return Promise.race([refresh(true).catch(() => []), new Promise((resolve) => setTimeout(resolve, 2000, []))]);
  }

  // Einmal je Stand der Liste: Titel nach Id und nach Song. Vorher ging jede Frage nach Wiedergaben alle 20.000 Titel durch,
  // am Handy mitten in der Oberfläche.
  function songsOf(mine) {
    if (mine.songs) return mine.songs;
    const byKey = new Map();
    for (const item of mine.items) {
      const key = songKey(item);
      if (!key) continue;
      const same = byKey.get(key);
      if (same) same.push(item);
      else byKey.set(key, [item]);
    }
    return (mine.songs = byKey);
  }

  return {
    start: plan,
    items,
    // versionGroups (sameSong.js) über die ganze Bibliothek; hinein kommen nur die Titel, die denselben Song meinen können
    async groups(ids, cap) {
      const all = await items().catch(() => []);
      const mine = current();
      if (!mine || mine.items !== all) return versionGroups(all, ids, cap);
      const songs = songsOf(mine);
      const near = new Set();
      for (const id of ids) {
        const item = mine.map.get(id);
        if (!item) continue;
        for (const same of songs.get(songKey(item)) || [item]) near.add(same);
      }
      return versionGroups(near, ids, cap);
    },
    // Für den Playlist-Import: title/artist/album; fresh stößt eine Auffrischung an und wartet darauf
    async tracks(fresh = false) {
      if (!current()) await refresh(true);
      else if (fresh) await refresh(false);
      const mine = current();
      if (!mine) throw new Error('Jellyfin ist nicht verbunden.');
      mine.tracks ??= mine.items.map((item) => ({ id: item.Id, title: item.Name || '', artist: item.Artists?.join(', ') || item.AlbumArtist || '', album: item.Album || '' }));
      return mine.tracks;
    },
    refresh,
    next,
    // Abgemeldet oder anderes Konto: Liste und Datei verwerfen
    forget() {
      generation++;
      list = null;
      running = null;
      if (file) fs.rmSync(file, { force: true });
    },
  };
}
