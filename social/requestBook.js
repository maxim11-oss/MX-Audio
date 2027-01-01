// Merkt sich je Konto, was es bei Lidarr angefragt hat, und fragt Lidarr und Jellyfin nach dem Stand (requestState.js).
// Läuft im Vergleichsdienst für alle Konten und in der App, solange der Dienst das noch nicht kann. Kommt deshalb ohne
// fremde Pakete aus.
import { albumKey, sameArtist, stateOf } from './requestState.js';

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = 24 * 60 * 60 * 1000;
export const MAX_REQUESTS = 300; // je Konto, die ältesten fallen heraus
const KEEP_HERE = 30 * DAY; // so lange steht Erledigtes noch in der Liste
const LIDARR_MS = 10 * 1000; // Lidarrs Antworten gelten so lange
const LIBRARY_MS = 60 * 1000;
const QUEUE_PAUSE = 2 * 60 * 1000; // scheitert die Warteschlange, so lange nicht wieder fragen
const SETTLE_MS = 2 * 60 * 1000;
const AT_ONCE = 4;

const text = (value, max = 200) => String(value ?? '').slice(0, max);

// Bringt einen Eintrag in Form; null, wenn er unbrauchbar ist
export function cleanRequest(input) {
  const id = String(input?.id || '').toLowerCase();
  const title = text(input?.title).trim();
  if (!MBID.test(id) || !title) return null;
  const at = Number(input.at);
  return {
    id,
    kind: input.kind === 'artist' ? 'artist' : 'album',
    title,
    artist: text(input.artist),
    image: /^https:\/\//.test(input.image || '') ? text(input.image, 500) : null,
    track: text(input.track),
    release: /^\d{4}-\d{2}-\d{2}/.test(input.release || '') ? input.release.slice(0, 10) : '',
    at: Number.isFinite(at) && at > 0 ? Math.min(Math.floor(at), Date.now()) : Date.now(),
  };
}

// Die Alben der Bibliothek. get(pfad) fragt Jellyfin und liefert das JSON, sonst wirft es
export function libraryLookup(get) {
  return {
    async albums() {
      const query = new URLSearchParams({ includeItemTypes: 'MusicAlbum', recursive: 'true', fields: 'ProviderIds,DateCreated', enableImages: 'false', enableUserData: 'false', limit: '30000' });
      const items = (await get(`/Items?${query}`))?.Items;
      if (!Array.isArray(items)) throw new Error('Jellyfin antwortet anders als erwartet.');
      return items.map((item) => ({
        id: item.Id,
        name: item.Name || '',
        artists: [item.AlbumArtist, ...(item.AlbumArtists || []).map((artist) => artist?.Name)].filter(Boolean),
        group: String(item.ProviderIds?.MusicBrainzReleaseGroup || '').toLowerCase(),
        created: Date.parse(item.DateCreated) || 0,
      }));
    },
    async tracks(id) {
      const query = new URLSearchParams({ parentId: id, includeItemTypes: 'Audio', recursive: 'true', enableImages: 'false', enableUserData: 'false', limit: '1' });
      return Number((await get(`/Items?${query}`))?.TotalRecordCount) || 0;
    },
  };
}

async function each(items, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

// data:    { [Konto]: { [Kennung]: Eintrag } }, save() schreibt es weg
// lidarr:  fragt Lidarr (wie in service.js); null: kein Lidarr eingetragen
// library: libraryLookup(…)
export function createRequestBook({ data, save, lidarr, library, now = Date.now }) {
  // Eine Frage, deren Antwort eine Weile gilt; gleichzeitige Fragen teilen sie sich. Scheitert sie: undefined
  const kept = new Map();
  function ask(key, ms, load, pause = ms) {
    const hit = kept.get(key);
    if (hit && now() < hit.until) return hit.job;
    const entry = { until: Infinity };
    entry.job = load().then(
      (value) => ((entry.until = now() + ms), value),
      () => ((entry.until = now() + pause), undefined)
    );
    kept.set(key, entry);
    if (kept.size > 1000) for (const [old, one] of kept) if (now() >= one.until) kept.delete(old);
    return entry.job;
  }

  const albums = () => ask('library', LIBRARY_MS, () => library.albums(), LIDARR_MS);
  const queue = () => (lidarr ? ask('queue', LIDARR_MS, async () => (await lidarr('queue?pageSize=500&includeArtist=true&includeAlbum=true', { timeout: 10000 })).records, QUEUE_PAUSE) : Promise.resolve(undefined));
  const lidarrAlbum = (entry) => (lidarr && entry.kind === 'album' ? ask(`album:${entry.id}`, LIDARR_MS, async () => (await lidarr(`album?foreignAlbumId=${entry.id}`, { timeout: 15000 }))[0] || null) : Promise.resolve(undefined));

  // Der Treffer in der Bibliothek: zuerst über die Kennung von MusicBrainz, sonst über Name und Künstler
  async function findIn(entry) {
    const list = await albums();
    if (!list) return undefined;
    const byArtist = (album) => album.artists.some((name) => sameArtist(name, entry.artist || entry.title));
    // Bei einem Künstler zählen die Alben statt der Titel: Er ist da, sobald eins dazukam
    if (entry.kind === 'artist') {
      const own = list.filter(byArtist).sort((a, b) => b.created - a.created);
      return own.length ? { id: own[0].id, tracks: own.length } : null;
    }
    let hits = list.filter((album) => album.group === entry.id);
    if (!hits.length) hits = list.filter((album) => albumKey(album.name) === albumKey(entry.title) && byArtist(album));
    let best = null;
    // Liegt das Album in mehreren Ausgaben da, zählt die vollständigste
    for (const album of hits.slice(0, 4)) {
      const tracks = await ask(`tracks:${album.id}`, LIBRARY_MS, () => library.tracks(album.id), LIDARR_MS);
      if (tracks === undefined) return undefined;
      if (tracks > 0 && (!best || tracks > best.tracks)) best = { id: album.id, tracks };
    }
    return best;
  }

  const factsOf = async (entry, withLibrary = true) => {
    const [found, album, loads] = await Promise.all([withLibrary ? findIn(entry) : null, lidarrAlbum(entry), queue()]);
    return { found, album, queue: loads };
  };

  const mine = (user) => (data[user] ||= {});
  const listed = (user) => Object.values(mine(user)).sort((a, b) => b.at - a.at);

  // Fragt den Stand aller offenen Anfragen des Kontos neu ab und hält fest, was sich nicht mehr ändert
  async function refresh(user) {
    let changed = false;
    for (const entry of listed(user)) {
      if (entry.hereAt && now() - entry.hereAt > KEEP_HERE) {
        delete mine(user)[entry.id];
        changed = true;
      }
    }
    const states = new Map();
    await each(listed(user).filter((entry) => !entry.hereAt), async (entry) => {
      const facts = await factsOf(entry);
      // Was gleich nach der Anfrage schon da lag, war vorher da
      if (entry.before === undefined && facts.found !== undefined) {
        entry.before = now() - entry.at < SETTLE_MS ? facts.found?.tracks || 0 : 0;
        changed = true;
      }
      if (Number(facts.album?.statistics?.trackFileCount) > (entry.before || 0) && !entry.filesAt) {
        entry.filesAt = now();
        changed = true;
      }
      const state = stateOf(entry, facts, now());
      states.set(entry.id, state);
      // Inzwischen neu angefragt oder entfernt: Dann gilt der alte Befund nicht mehr
      if (state.state === 'here' && mine(user)[entry.id] === entry) {
        Object.assign(entry, { hereAt: now(), itemId: state.itemId, note: state.text });
        changed = true;
      }
    });
    if (changed) save();
    return listed(user).map((entry) => answer(entry, states.get(entry.id)));
  }

  const answer = (entry, state) => ({
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    artist: entry.artist,
    image: entry.image,
    track: entry.track,
    release: entry.release,
    at: entry.at,
    before: entry.before || 0,
    filesAt: entry.filesAt || 0,
    seen: Boolean(entry.seen),
    ...(entry.hereAt ? { state: 'here', text: entry.note || '', itemId: entry.itemId, hereAt: entry.hereAt } : state || { state: 'requested', text: '' }),
  });

  // Anfragen eines Kontos festhalten. Liegen vom Album schon Titel da, zählt später nur, was dazukommt.
  // look false: nicht gleich in der Bibliothek nachsehen, das holt der erste Abruf der Liste nach
  async function add(user, inputs, { look = true } = {}) {
    const entries = (Array.isArray(inputs) ? inputs : [inputs]).slice(0, MAX_REQUESTS).map(cleanRequest).filter(Boolean);
    await each(entries, async (entry) => {
      const known = mine(user)[entry.id];
      const found = look ? await findIn(entry) : undefined;
      if (known && !known.hereAt) entry.before = known.before;
      else if (found !== undefined) entry.before = found?.tracks || 0;
      if (known && !known.hereAt) {
        entry.track ||= known.track;
        entry.image ||= known.image;
      }
      mine(user)[entry.id] = entry;
      kept.delete(`album:${entry.id}`);
    });
    for (const old of listed(user).slice(MAX_REQUESTS)) delete mine(user)[old.id];
    if (entries.length) save();
    return entries.length;
  }

  // Die Meldung „jetzt da“ hat dieses Konto gesehen
  function seen(user, ids) {
    let changed = false;
    for (const id of Array.isArray(ids) ? ids : []) {
      const entry = Object.hasOwn(mine(user), id) ? mine(user)[id] : null;
      if (!entry?.hereAt || entry.seen) continue;
      entry.seen = true;
      changed = true;
    }
    if (changed) save();
  }

  // Aus der Liste nehmen; an Lidarr ändert das nichts
  function remove(user, id) {
    if (!Object.hasOwn(mine(user), id)) return;
    delete mine(user)[id];
    save();
  }

  // Der Stand fremd geführter Anfragen nach diesem Lidarr (die App mit eigenem Lidarr, der Dienst ohne)
  async function inspect(list) {
    const out = [...list];
    await each(out.map((_, i) => i), async (i) => {
      if (out[i].state !== 'here') out[i] = { ...out[i], progress: undefined, ...stateOf(out[i], await factsOf(out[i], false), now()) };
    });
    return out;
  }

  return { add, list: refresh, seen, remove, inspect, entries: listed };
}

// Die Routen des Dienstes: GET /requests, POST /requests { requests }, POST /requests/seen { ids }, DELETE /requests/{id}.
// Jedes Konto sieht nur, was es selbst angefragt hat. null: kennt diese Route nicht
export function createRequestRoutes({ store, jellyfin, lidarr }) {
  const { data, save } = store.open('requests');
  const get = async (route) => {
    const res = await jellyfin(route);
    if (!res.ok) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
    return res.json();
  };
  const book = createRequestBook({ data, save, lidarr, library: libraryLookup(get) });
  return async function handle(user, method, pathname, body) {
    if (method === 'GET' && pathname === '/requests') return { lidarr: Boolean(lidarr), requests: await book.list(user) };
    if (method === 'POST' && pathname === '/requests') return { added: await book.add(user, (await body())?.requests) };
    if (method === 'POST' && pathname === '/requests/seen') {
      book.seen(user, (await body())?.ids);
      return { ok: true };
    }
    const one = /^\/requests\/([0-9a-f-]{36})$/.exec(pathname);
    if (method === 'DELETE' && one) {
      book.remove(user, one[1]);
      return { ok: true };
    }
    return null;
  };
}
