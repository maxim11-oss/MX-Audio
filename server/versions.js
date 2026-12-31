import fs from 'node:fs';
import { fetchAllPages } from '../web/src/jfPages.js';
import { songKey, versionGroups } from '../web/src/sameSong.js';

// Alle Titel der Bibliothek, schlank (Id, Name, Künstler, Länge, Album): für die Wiedergabezahlen über alle Versionen
// eines Songs (web/src/sameSong.js) und für den Playlist-Import. Jellyfin braucht für die ganze Liste bei 18.000
// Titeln 17–22 s und verlangsamt in dieser Zeit alles andere. Darum wird die Liste auf jedem Gerät
// gespeichert (am PC im Datenordner, am Handy in native/listStorage.js) und ist nach dem Start sofort da; Jellyfin wird
// nur noch nach dem gefragt, was sich seither geändert hat.
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const TIMING = {
  // Mit gespeicherter Liste: erste Nachfrage nach Änderungen frühestens 60 s nach dem Start (die Oberfläche feuert beim Start ~25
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
// Ganze Listen kommen in Seiten, und jede wird sofort verkleinert: Eine einzige Antwort (rund 16 MB) hielt am Handy die
// Oberfläche an
const PAGE = 2000;
// So viele Millisekunden rechnet das Ordnen nach Songs am Stück, dann ist die Oberfläche dran
const SLICE = 8;
const FILE_VERSION = 1;
const FIELDS = ['Id', 'Name', 'Artists', 'AlbumArtist', 'RunTimeTicks', 'Album'];
const slim = (item) => Object.fromEntries(FIELDS.map((name) => [name, item[name]]));

// Wie store.js: erst wirklich auf das Laufwerk, dann umbenennen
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

// Speicher am PC: eine Datei
export const fileStorage = (file) => ({
  async load() {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  },
  save: async (data) => writeAtomic(file, JSON.stringify(data)),
  drop: async () => fs.rmSync(file, { force: true }),
});
// Ohne Speicher gilt die Liste nur bis zum Beenden
const NO_STORAGE = { load: async () => null, save: async () => {}, drop: async () => {} };

// storage: { load, save(data), drop }, alle mit Promise. Nach drop darf kein früheres save mehr etwas zurückschreiben.
// who(): Kennzeichen des Kontos (Server und Benutzer) oder null, solange keiner verbunden ist
// fetchItems(params): Jellyfin fragen, bringt { Items } (null: nicht verbunden); enrich: Gastkünstler einsetzen
// heavy: Schlange für schwere Abfragen (heavy.js); sinceStart: Millisekunden seit dem Prozessstart
export function createVersions({ storage = NO_STORAGE, who, fetchItems, enrich = (data) => data, heavy = (job) => job(), sinceStart = () => Infinity, timing = TIMING, now = Date.now }) {
  let list = null; // { who, at, fullAt, map: Map(Id → Titel), items: [], tracks, songs }
  let generation = 0; // zählt Konto- und Abmeldewechsel hoch: Antworten eines alten Kontos werden verworfen
  let running = null; // { full, promise }
  let timer = null;
  let savedAt = 0; // Zeitpunkt der Liste, die zuletzt gespeichert wurde
  let lastTry = 0; // letzter Versuch, ob geglückt oder nicht: bei Fehlern nicht im Sekundentakt nachfragen

  const build = (owner, at, fullAt, map) => ({ who: owner, at, fullAt, map, items: [...map.values()], tracks: null, songs: null });
  async function read() {
    const mine = generation;
    try {
      const saved = await storage.load();
      // Inzwischen abgemeldet: Der alte Stand gilt nicht mehr
      if (mine !== generation) return;
      if (saved?.v !== FILE_VERSION || typeof saved.who !== 'string' || !Array.isArray(saved.items) || !Number.isFinite(saved.at)) return;
      const items = saved.items.filter((item) => item && typeof item.Id === 'string');
      list = build(saved.who, saved.at, Number.isFinite(saved.fullAt) ? saved.fullAt : saved.at, new Map(items.map((item) => [item.Id, item])));
      savedAt = saved.at;
    } catch (err) {
      console.error(`Titelliste ist nicht lesbar und wird neu geladen: ${err.message}`);
    }
  }
  // Der gespeicherte Stand, einmal gelesen. Alles, was die Liste braucht, wartet zuerst darauf (scheitert nie); sonst
  // gälte sie als nicht vorhanden, und Jellyfin müsste die ganze Bibliothek noch einmal schicken.
  let reading = null;
  const opened = () => (reading ??= read());

  function save() {
    const { who: owner, at, fullAt, items } = list;
    return storage.save({ v: FILE_VERSION, who: owner, at, fullAt, items }).then(
      () => (savedAt = at),
      (err) => console.error(`Titelliste nicht gespeichert: ${err.message}`)
    );
  }
  function drop() {
    list = null;
    storage.drop().catch((err) => console.error(`Titelliste nicht gelöscht: ${err.message}`));
  }

  // Die Liste eines anderen Kontos oder Servers gilt nicht
  function current() {
    const owner = who();
    if (list && list.who !== owner) drop();
    return owner ? list : null;
  }

  // Alles, was Jellyfin liefert, kommt mit Gastkünstlern in die Liste (credits.enrichAll)
  async function ask(extra) {
    const page = async (params) => {
      const data = await fetchItems(params);
      // Mittendrin abgemeldet: Eine halbe Liste darf nicht als ganze gelten
      if (!data) throw new Error('Jellyfin ist nicht verbunden.');
      return { Items: enrich(data).Items.map(slim), TotalRecordCount: data.TotalRecordCount };
    };
    // Feste Reihenfolge, sonst fehlen zwischen zwei Seiten Titel; das Datum trennt gleiche Namen
    const params = { includeItemTypes: 'Audio', recursive: 'true', enableUserData: 'false', enableImages: 'false', sortBy: 'SortName,DateCreated', ...extra };
    return (await fetchAllPages(page, params, PAGE)).Items;
  }

  async function load(full) {
    const owner = who();
    if (!owner) return null;
    const mine = generation;
    await opened();
    if (mine !== generation) return [];
    const before = current();
    const incremental = !full && before;
    const started = now();
    lastTry = started;
    const fetched = await (incremental ? ask({ minDateLastSaved: new Date(before.at - timing.overlap).toISOString() }) : heavy(() => ask({})));
    // Inzwischen abgemeldet oder anderes Konto: die Antwort gehört niemandem mehr
    if (mine !== generation || who() !== owner) return current()?.items || [];
    // Wegen des Abstands (overlap) kommt derselbe Titel eine Stunde lang immer wieder: Es zählt nur, was wirklich anders ist
    const fresh = incremental ? fetched.filter((item) => JSON.stringify(item) !== JSON.stringify(before.map.get(item.Id))) : fetched;
    if (incremental && !fresh.length) {
      // Nichts geändert: nur der Zeitpunkt rückt vor. Gespeichert wird er selten und nur, wenn der alte beim nächsten
      // Start wieder dieselben Titel holen würde
      before.at = started;
      if (fetched.length && started - savedAt > HOUR) save();
      return before.items;
    }
    const map = incremental ? new Map(before.map) : new Map();
    for (const item of fresh) map.set(item.Id, item);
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
  async function next() {
    await opened();
    const mine = current();
    const sinceBoot = sinceStart();
    const retry = lastTry + timing.incrementalEvery - now();
    if (!mine) return { full: true, wait: Math.max(timing.coldFirst - sinceBoot, lastTry ? lastTry + MINUTE - now() : 0, 0) };
    const full = Math.max(0, timing.fullFirst - sinceBoot, mine.fullAt + timing.fullEvery - now(), retry);
    const incremental = Math.max(0, timing.incrementalFirst - sinceBoot, mine.at + timing.incrementalEvery - now(), retry);
    return full <= incremental ? { full: true, wait: full } : { full: false, wait: incremental };
  }
  async function plan() {
    const { full, wait } = await next();
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (who()) await refresh(full).catch(() => {});
      plan();
    }, Math.max(wait, 1000));
    timer.unref?.();
  }

  // Die Liste für die Wiedergabezahlen. Mit Liste wartet das nie auf Jellyfin. Ohne: bis zu 2 s, sonst gilt jeder
  // Eintrag für sich (leere Liste); vor Ablauf der Anlaufzeit wird dafür auch nichts angestoßen.
  async function items() {
    await opened();
    const mine = current();
    if (mine) return mine.items;
    if (!running && sinceStart() < timing.coldFirst) return [];
    return Promise.race([refresh(true).catch(() => []), new Promise((resolve) => setTimeout(resolve, 2000, []))]);
  }

  // Einmal je Stand der Liste: Titel nach Id und nach Song. Vorher ging jede Frage nach Wiedergaben alle 20.000 Titel durch,
  // am Handy mitten in der Oberfläche. In Stücken (SLICE), denn am Handy fragt schon die Startseite danach.
  const songsOf = (mine) => (mine.songs ??= sortSongs(mine.items));
  async function sortSongs(all) {
    const byKey = new Map();
    let since = performance.now();
    for (const item of all) {
      if (performance.now() - since > SLICE) {
        await new Promise((resolve) => setTimeout(resolve));
        since = performance.now();
      }
      const key = songKey(item);
      if (!key) continue;
      const same = byKey.get(key);
      if (same) same.push(item);
      else byKey.set(key, [item]);
    }
    return byKey;
  }

  return {
    start: plan,
    items,
    // versionGroups (sameSong.js) über die ganze Bibliothek; hinein kommen nur die Titel, die denselben Song meinen können
    async groups(ids, cap) {
      const all = await items().catch(() => []);
      const mine = current();
      if (!mine || mine.items !== all) return versionGroups(all, ids, cap);
      const songs = await songsOf(mine);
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
      await opened();
      if (!current()) await refresh(true);
      else if (fresh) await refresh(false);
      const mine = current();
      if (!mine) throw new Error('Jellyfin ist nicht verbunden.');
      mine.tracks ??= mine.items.map((item) => ({ id: item.Id, title: item.Name || '', artist: item.Artists?.join(', ') || item.AlbumArtist || '', album: item.Album || '' }));
      return mine.tracks;
    },
    refresh,
    next,
    // Abgemeldet oder anderes Konto: die Liste auch im Speicher verwerfen
    forget() {
      generation++;
      running = null;
      reading = Promise.resolve();
      drop();
    },
  };
}
