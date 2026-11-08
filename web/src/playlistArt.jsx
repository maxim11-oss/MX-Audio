import { useEffect, useRef, useState } from 'react';
import { cover, jf } from './api.js';
import { Icon } from './icons.jsx';
import { Cover } from './Cover.jsx';

// Bild für Playlists und Favoriten: vier Cover aus der Liste, bei weniger Alben eines
export const artOf = (items) => {
  const ids = [...new Set((items || []).filter((t) => t.AlbumPrimaryImageTag).map((t) => t.AlbumId))];
  return ids.length >= 4 ? ids.slice(0, 4) : ids.slice(0, 1);
};

export function ListArt({ ids }) {
  return (
    <span className="mix-art list-art">
      {ids.map((id) => (
        <img key={id} src={cover(id, 260)} alt="" />
      ))}
    </span>
  );
}

// Sagt allen, dass sich eine Playlist geändert hat (Bibliothek, Cover, Seiten laden neu)
export const playlistsChanged = (detail) => window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail }));

// ── Gemeinsamer Zwischenspeicher: Cover-Mosaik und Einträge je Playlist ──
// Beides gilt, bis app:playlists-changed für die Playlist kommt (ohne Kennung: für alle).
const STORE = 'musikapp.plArt';
const FRESH = 6 * 60 * 60 * 1000;
const mosaics = new Map(); // id -> { ids, t }
const entries = new Map(); // id -> Promise<[{ item, entry }]>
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

window.addEventListener('app:playlists-changed', (e) => {
  const id = e.detail?.id;
  if (id) {
    mosaics.delete(id);
    entries.delete(id);
  } else {
    mosaics.clear();
    entries.clear();
  }
  save();
  watchers.forEach((fn) => fn(id));
  // Jellyfin baut nach einer Änderung kurz später eine eigene Collage als Cover; der Server verwirft sie (music.js).
  // Zwei Nachladungen, damit Bibliothek und Playlist-Seite danach wieder das Mosaik zeigen.
  if (id && !e.detail.echo && !e.detail.deleted) {
    for (const ms of [4000, 11000]) setTimeout(() => playlistsChanged({ id, echo: true }), ms);
  }
});

// Höchstens drei Abfragen gleichzeitig, damit eine lange Bibliothek Jellyfin nicht überrollt
const queue = [];
let running = 0;
function pump() {
  while (running < 3 && queue.length) {
    const job = queue.shift();
    running += 1;
    job().finally(() => {
      running -= 1;
      pump();
    });
  }
}
const later = (work) =>
  new Promise((resolve, reject) => {
    queue.push(() => work().then(resolve, reject));
    pump();
  });

const loadMosaic = (id) =>
  later(() => jf(`Playlists/${id}/Items`, { limit: 30 })).then((data) => {
    const ids = artOf(data.Items);
    mosaics.set(id, { ids, t: Date.now() });
    save();
    return ids;
  });

// Alle Einträge einer Playlist (nur Kennungen): Titel-Id und PlaylistItemId, für "ist schon drin?" und Entfernen
export function playlistEntries(id) {
  if (!entries.has(id)) {
    const job = later(() => jf(`Playlists/${id}/Items`, { limit: 5000, enableImages: false, enableUserData: false })).then((data) =>
      data.Items.map((item) => ({ item: item.Id, entry: item.PlaylistItemId }))
    );
    job.catch(() => entries.get(id) === job && entries.delete(id));
    entries.set(id, job);
  }
  return entries.get(id);
}

// Cover einer Playlist: eigenes Bild, sonst 2x2-Mosaik aus den ersten Alben, leer ein Notensymbol.
// Das Mosaik lädt erst, wenn die Kachel ins Bild kommt.
export function PlaylistArt({ id, imageId, size = 240, className }) {
  if (imageId) return <Cover id={imageId} size={size} className={className} />;
  return <Mosaic id={id} />;
}

function Mosaic({ id }) {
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

  const empty = ids && !ids.length;
  return (
    <span ref={node} className={empty || !ids ? 'mix-art list-art pm-art empty' : 'mix-art list-art pm-art'}>
      {ids?.length ? ids.map((cid) => <img key={cid} src={cover(cid, 260)} alt="" loading="lazy" decoding="async" />) : <Icon name="musik" size={22} />}
    </span>
  );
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
