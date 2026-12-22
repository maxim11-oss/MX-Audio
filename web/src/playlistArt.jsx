import { useEffect, useRef, useState } from 'react';
import { cover, jf } from './api.js';
import { Icon } from './icons.jsx';
import { Cover } from './Cover.jsx';

// Bild für Playlists und Favoriten: vier Cover aus der Liste, bei weniger Alben eines
export const artOf = (items) => {
  const ids = [...new Set((items || []).filter((t) => t.AlbumPrimaryImageTag).map((t) => t.AlbumId))];
  return ids.length >= 4 ? ids.slice(0, 4) : ids.slice(0, 1);
};

// Vier Cover als Mosaik; bei nur einem Album liegt das Cover auf einem kleinen Stapel, damit man die Playlist vom
// Album selbst unterscheidet (bibliothek-plus.css, .single)
const artClass = (ids) => (ids.length === 1 ? 'mix-art list-art single' : 'mix-art list-art');
// Weich einblenden, was erst aus dem Netz kommt; schon Geladenes steht sofort (wie Cover.jsx)
const settle = (img) => {
  if (img && !img.complete) img.dataset.wait = '';
};
const settled = (e) => delete e.currentTarget.dataset.wait;
const Tile = ({ id, size = 260, lazy }) => <img ref={settle} src={cover(id, size)} alt="" decoding="async" loading={lazy ? 'lazy' : undefined} onLoad={settled} />;

export function ListArt({ ids }) {
  // Im Kopf einer Seite: auf Handys mit feinem Bildschirm schärfer
  const size = window.devicePixelRatio > 2 || ids.length === 1 ? 480 : 260;
  return (
    <span className={artClass(ids)}>
      {ids.map((id) => (
        <Tile key={id} id={id} size={size} />
      ))}
    </span>
  );
}

// Schon bekanntes Mosaik einer Playlist (für den Kopf der Seite, solange die Titel noch laden)
export function knownArt(id) {
  restore();
  return mosaics.get(id)?.ids ?? null;
}

// Sagt allen, dass sich eine Playlist geändert hat (Bibliothek, Cover, Seiten laden neu)
export const playlistsChanged = (detail) => window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail }));

// ── Gemeinsamer Zwischenspeicher: Cover-Mosaik und Einträge je Playlist ──
// Beides gilt, bis app:playlists-changed für die Playlist kommt (ohne Kennung: für alle). Die Einträge je Playlist
// (Mitgliedschaft) bleiben nach dem eigenen Speichern aus "Zu Playlist hinzufügen" stehen (patchMembers) und werden
// im Hintergrund nachgelesen, statt verworfen zu werden.
const STORE = 'musikapp.plArt';
const FRESH = 6 * 60 * 60 * 1000;
const mosaics = new Map(); // id -> { ids, t }
const members = new Map(); // id -> { rows: [{ item, entry }], loose, patched } (zuletzt benutzte zuletzt)
const loading = new Map(); // id -> Promise<{ rows, loose }>
const versions = new Map(); // id -> Zähler: Änderung während einer Abfrage, deren Antwort dann nicht mehr gilt
const MEMBER_LIMIT = 80;
const REFRESH_MAX = 1500;
const watchers = new Set();
let loaded = false;
let saveTimer = 0;

function restore() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}');
    for (const [id, value] of Object.entries(raw)) if (value && Array.isArray(value.ids)) mosaics.set(id, value);
  } catch {
    /* ohne Speicher weiter */
  }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(mosaics)));
    } catch {
      /* voll oder gesperrt */
    }
  }, 400);
}

const bump = (id) => {
  versions.set(id, (versions.get(id) || 0) + 1);
  loading.delete(id);
};
const putMembers = (id, value) => {
  members.delete(id);
  members.set(id, value);
  if (members.size > MEMBER_LIMIT) members.delete(members.keys().next().value);
};
const dropMembers = (id) => {
  bump(id);
  members.delete(id);
};

// Nach dem eigenen Speichern stimmen die Eintragskennungen neuer Titel noch nicht (Jellyfin vergibt sie erst): lose.
// Ein kurzer Nachlauf liest die Playlist genau einmal neu, lange Listen bleiben lose (Entfernen liest dann frisch).
const refreshSoon = (id) => {
  const now = members.get(id);
  if (!now?.loose || now.rows.length > REFRESH_MAX) return;
  setTimeout(() => loadMembers(id, { fresh: true }).catch(() => {}), 2500);
};

window.addEventListener('app:playlists-changed', (e) => {
  const id = e.detail?.id;
  if (id) {
    mosaics.delete(id);
    const own = members.get(id);
    // Eigenes Speichern (vorher gepatcht): Stand behalten und nachlesen. Echo: Einträge haben sich nicht geändert.
    if (e.detail.echo) {
      /* Mitgliedschaft bleibt */
    } else if (own?.patched && !e.detail.deleted) {
      putMembers(id, { ...own, patched: false });
      refreshSoon(id);
    } else {
      dropMembers(id);
    }
  } else {
    mosaics.clear();
    for (const key of [...members.keys()]) dropMembers(key);
  }
  save();
  watchers.forEach((fn) => fn(id));
  // Jellyfin baut nach einer Änderung kurz später eine eigene Collage als Cover; der Server verwirft sie (music.js,
  // etwa 5 s danach). Ein Nachlauf danach, damit Bibliothek und Playlist-Seite wieder das Mosaik zeigen.
  if (id && !e.detail.echo && !e.detail.deleted) setTimeout(() => playlistsChanged({ id, echo: true }), 7000);
});

// Getrennte Warteschlangen: Mitgliedschaft (für "ist schon drin?") geht vor, Mosaik-Bilder laufen nebenher
function lane(limit) {
  const queue = [];
  let running = 0;
  const pump = () => {
    while (running < limit && queue.length) {
      const job = queue.shift();
      running += 1;
      job().finally(() => {
        running -= 1;
        pump();
      });
    }
  };
  return (work) =>
    new Promise((resolve, reject) => {
      queue.push(() => work().then(resolve, reject));
      pump();
    });
}
const memberLane = lane(4);
const mosaicLane = lane(2);

const loadMosaic = (id) =>
  mosaicLane(() => jf(`Playlists/${id}/Items`, { limit: 30 })).then((data) => {
    const ids = artOf(data.Items);
    mosaics.set(id, { ids, t: Date.now() });
    save();
    return ids;
  });

// Die Einträge einer Playlist (nur Kennungen: Titel-Id und PlaylistItemId) für "ist schon drin?" und Entfernen.
// Sofort aus dem Speicher, sonst eine Abfrage (nur die nötigen Felder); fresh liest neu und ersetzt den Stand erst,
// wenn die Antwort da ist. Ergebnis: { rows: [{ item, entry }], loose }
export const cachedMembers = (id) => {
  const hit = members.get(id);
  if (hit) putMembers(id, hit);
  return hit;
};
export function loadMembers(id, { fresh = false, count = 0 } = {}) {
  if (!fresh && members.has(id)) return Promise.resolve(cachedMembers(id));
  if (loading.has(id)) return loading.get(id);
  const version = versions.get(id) || 0;
  const job = memberLane(() => jf(`Playlists/${id}/Items`, { limit: Math.max(5000, count || 0), enableImages: false, enableUserData: false, enableTotalRecordCount: false })).then((data) => {
    const value = { rows: (data.Items || []).map((item) => ({ item: item.Id, entry: item.PlaylistItemId })), loose: false, patched: false };
    if ((versions.get(id) || 0) === version) putMembers(id, value);
    return value;
  });
  const done = () => loading.get(id) === job && loading.delete(id);
  job.then(done, done);
  loading.set(id, job);
  return job;
}
export const playlistEntries = (id) => loadMembers(id).then((value) => value.rows);

// Frisch gelesene Einträge übernehmen (exakt)
export function setMembers(id, rows) {
  bump(id);
  putMembers(id, { rows, loose: false, patched: false });
}
// Eigenes Speichern: Titel dazu (Eintragskennung noch unbekannt) oder Einträge weg; nur wo schon ein Stand da ist.
// Eine neue Playlist bekommt gleich ihren Stand (create).
export function patchMembers(id, { add = [], remove = [], create = false } = {}) {
  const now = members.get(id);
  bump(id);
  if (!now && !create) return;
  let rows = now?.rows || [];
  if (remove.length) {
    const gone = new Set(remove);
    rows = rows.filter((row) => !gone.has(row.entry));
  }
  if (add.length) rows = rows.concat(add.map((item) => ({ item, entry: null })));
  putMembers(id, { rows, loose: (now?.loose ?? false) || add.length > 0, patched: true });
}

// Cover einer Playlist: eigenes Bild, sonst 2x2-Mosaik aus den ersten Alben, leer ein Notensymbol.
// Das Mosaik lädt erst, wenn die Kachel ins Bild kommt.
export function PlaylistArt({ id, imageId, size = 240, className }) {
  if (imageId) return <Cover id={imageId} size={size} className={className} />;
  return <Mosaic id={id} size={size} />;
}

// Kennungen der Cover einer Playlist: [Ref für die Kachel, Ids oder null (noch unbekannt)]
function useMosaic(id) {
  restore();
  const node = useRef(null);
  const [ids, setIds] = useState(() => mosaics.get(id)?.ids ?? null);
  const [seen, setSeen] = useState(false);
  const [bump, setBump] = useState(0);

  useEffect(() => {
    const cached = mosaics.get(id);
    setIds(cached?.ids ?? null);
  }, [id]);

  useEffect(() => {
    const on = (changed) => {
      if (changed && changed !== id) return;
      setIds(null);
      setBump((n) => n + 1);
    };
    watchers.add(on);
    return () => watchers.delete(on);
  }, [id]);

  useEffect(() => {
    const el = node.current;
    if (!el || seen) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return undefined;
    }
    const watch = new IntersectionObserver((list) => list.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '300px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [seen]);

  useEffect(() => {
    if (!seen) return undefined;
    const cached = mosaics.get(id);
    if (cached && Date.now() - cached.t < FRESH) return undefined;
    let alive = true;
    loadMosaic(id)
      .then((next) => alive && setIds(next))
      .catch(() => alive && setIds((now) => now ?? []));
    return () => {
      alive = false;
    };
  }, [id, seen, bump]);

  return [node, ids];
}

function Mosaic({ id, size }) {
  const [node, ids] = useMosaic(id);
  if (ids?.length) {
    // Am PC dieselbe Größe wie im Kopf der Seite (ListArt): Dort steht das Mosaik beim Öffnen dann sofort. Auf dichten
    // Handys nimmt der Kopf ohnehin schärfere Bilder, da genügt je Kachel die halbe Breite des Ganzen.
    const tile = window.devicePixelRatio > 2 ? (ids.length > 1 ? size / 2 : size) : 260;
    return (
      <span ref={node} className={`${artClass(ids)} pm-art`}>
        {ids.map((cid) => (
          <Tile key={cid} id={cid} size={tile} lazy />
        ))}
      </span>
    );
  }
  // Das Notensymbol heißt „leer“; solange noch geladen wird, steht nur die ruhige Fläche da
  return (
    <span ref={node} className="mix-art list-art pm-art empty">
      {ids && <Icon name="musik" size={22} />}
    </span>
  );
}

// Ein Viertel der Mappe: im Raster am Handy rund 50 Punkte breit
const folderTile = () => (window.devicePixelRatio > 2 ? 120 : 260);
// Ordner: eine Mappe mit Reiter, darin die Cover der ersten vier Playlists (lists: [{ id, imageId }])
export function FolderArt({ lists = [] }) {
  return (
    <span className="liked-art folder-art" aria-hidden="true">
      <span className="folder-in">{lists.length ? lists.slice(0, 4).map((list) => (list.imageId ? <Tile key={list.id} id={list.imageId} size={folderTile()} lazy /> : <FolderTile key={list.id} id={list.id} />)) : <Icon name="folder" size={22} />}</span>
    </span>
  );
}
function FolderTile({ id }) {
  const [node, ids] = useMosaic(id);
  return <span ref={node}>{ids?.length > 0 && <Tile id={ids[0]} size={folderTile()} lazy />}</span>;
}

// ── Zuletzt benutzte Playlists (für die Auswahl "Zur Playlist hinzufügen") ──
const RECENT = 'musikapp.plRecent';
export function recentPlaylists() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function rememberPlaylists(ids) {
  try {
    const next = [...ids, ...recentPlaylists().filter((id) => !ids.includes(id))].slice(0, 12);
    localStorage.setItem(RECENT, JSON.stringify(next));
  } catch {
    /* ohne Speicher weiter */
  }
}
