import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api, jf, jfRemembered, reachability } from './api.js';
import Dialog from './Dialog.jsx';
import { tap } from './haptics.js';
import { Icon } from './icons.jsx';
import { useNarrow } from './narrow.js';
import { PlaylistArt, cachedMembers, loadMembers, patchMembers, playlistsChanged, recentPlaylists, rememberPlaylists, setMembers } from './playlistArt.jsx';
import {
  FAVORITES,
  applyChanges,
  expectedResults,
  choose,
  chunks,
  defaultChoice,
  editable,
  failureText,
  haveFromRows,
  mapLimit,
  matches,
  nextChoice,
  orderPlaylists,
  placePopover,
  planChanges,
  sections,
  songsText,
  splitTracks,
  stateOf,
  summarize,
} from './playlistMembership.js';
import { usePlayer } from './player.jsx';
import { loadFavorites, loadFavoriteVersions } from './offline.js';
import { versionIndex } from './sameSong.js';
import { refreshLists, useShares } from './social.js';
import { addToLibrary } from './library.js';
import { dragToClose, slideOut } from './swipe.js';
import { useTablet } from './tablet.js';
import { notice } from './toast.js';
import './add-to-playlist.css';

// "Zu Playlist hinzufügen" wie bei Spotify.
//
// Einbau:
//   <AddToPlaylistHost />                       einmal in der App (etwa neben dem Player)
//   openAddToPlaylist(tracks, anchorElement)    öffnet den Dialog; tracks: [{ id, name, spotify? }], anchor: das
//                                               angetippte Element (PC: Popover daran; Handy/Tablet: Sheet von unten)
//   <AddToPlaylist tracks anchor onClose />     der Dialog selbst, wenn ein Aufrufer ihn lieber selbst rendert
//
// Antippen ändert nur die Auswahl; "Fertig" speichert die Differenz, "Abbrechen" und Esc verwerfen.

// ── Ein einziger Host ───────────────────────────────────────
let current = null;
let counter = 0;
const watchers = new Set();
const emit = () => watchers.forEach((fn) => fn());
const subscribe = (fn) => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};

export function openAddToPlaylist(tracks, anchor) {
  const list = Array.isArray(tracks) ? tracks : tracks ? [tracks] : [];
  if (!list.length) {
    notice('Kein Titel ausgewählt.');
    return;
  }
  current = { tracks: list, anchor: anchor || null, key: (counter += 1) };
  emit();
}

export function closeAddToPlaylist() {
  current = null;
  emit();
}

export function AddToPlaylistHost() {
  const open = useSyncExternalStore(subscribe, () => current);
  if (!open) return null;
  return (
    <AddToPlaylist
      key={open.key}
      tracks={open.tracks}
      anchor={open.anchor}
      onClose={() => {
        if (current === open) closeAddToPlaylist();
      }}
    />
  );
}

// ── Hilfen ──────────────────────────────────────────────────
const rectOf = (anchor) => {
  try {
    const rect = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    return rect && Number.isFinite(rect.bottom) && (rect.width || rect.height) ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height } : null;
  } catch {
    return null;
  }
};

const BIG = 5000;
// Alle Einträge einer Playlist frisch von Jellyfin (für das Speichern); bei sehr langen Playlists mit allen Titeln.
// Der frische Stand ersetzt den Zwischenspeicher gleich mit.
const freshEntries = async (id, count) => {
  const data = await jf(`Playlists/${id}/Items`, { limit: Math.max(BIG, count || 0), enableImages: false, enableUserData: false, enableTotalRecordCount: false });
  const rows = (data.Items || []).map((item) => ({ item: item.Id, entry: item.PlaylistItemId }));
  setMembers(id, rows);
  return rows;
};

// Beim Öffnen sofort da: letzte Playlist-Liste und Favoriten-Zähler aus dem Speicher (danach im Hintergrund erneuert)
const LIST_PARAMS = { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName', fields: 'ChildCount,DateLastMediaAdded,DateCreated' };
let listsMemory = null;
const sameLists = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x.Id === b[i].Id && x.Name === b[i].Name && x.ChildCount === b[i].ChildCount && x.DateLastMediaAdded === b[i].DateLastMediaAdded && Boolean(x.ImageTags?.Primary) === Boolean(b[i].ImageTags?.Primary)));
let favCountMemory = null;

// Mitgliedschaft einer Playlist aus dem Zwischenspeicher: Map Titel-Id -> Eintragskennungen; loose = nach eigenem
// Speichern ohne Kennungen neuer Titel (Entfernen liest dann beim Speichern frisch)
const haveOf = (members, ids) => {
  const value = haveFromRows(members.rows, ids);
  if (members.loose) value.loose = true;
  return value;
};
const seedHave = (lists, ids) => {
  const out = new Map();
  for (const list of lists || []) {
    const hit = cachedMembers(list.Id);
    if (hit) out.set(list.Id, haveOf(hit, ids));
  }
  return out;
};

// Welche der Titel sind Favorit? Map Titel-Id -> Ids mit Herz (frisch von Jellyfin). Wie bei Spotify zählt auch eine
// andere Version desselben Songs (Single und Album, sameSong.js): Der Titel gilt dann als Favorit, und Entfernen
// nimmt das Herz von jeder dieser Versionen.
async function favoriteState(ids) {
  const state = new Map();
  const [versions] = await Promise.all([
    loadFavoriteVersions()
      .then((data) => versionIndex(data.Items))
      .catch(() => versionIndex([])),
    mapLimit(chunks(ids, 100), 4, async (block) => {
      const data = await jf('Items', { ids: block.join(','), enableImages: false });
      for (const item of data.Items || []) state.set(item.Id, { item, own: Boolean(item.UserData?.IsFavorite) });
    }),
  ]);
  const out = new Map();
  for (const [id, { item, own }] of state) {
    const liked = [...(own ? [id] : []), ...versions.others(item)];
    if (liked.length) out.set(id, [...new Set(liked)]);
  }
  return out;
}

const NEW_PREFIX = 'new:';
// Feste Höhen der Listenteile (passen zu add-to-playlist.css)
const ROW_H = 60;
const HEAD_H = 36;
const OVERSCAN = 320;

// Das eigentliche Speichern, unabhängig vom Dialog (der ist da meist schon zu)
async function finishSave(plan, ids, io, getPlayer) {
  let results;
  try {
    results = await applyChanges(plan, ids, io, { trusted: true, limit: 4 });
  } catch (err) {
    results = plan.map(({ target }) => ({ id: target.id, name: target.name, kind: target.kind, status: 'failed', added: 0, removed: 0, error: err?.message || 'Das hat nicht geklappt.' }));
  }
  const summary = summarize(results);
  // Alle verständigen, die zeigen, was sich geändert hat: Bibliothek, Cover, Seiten, Herz
  const touched = [];
  for (const result of results) {
    const entry = plan.find((job) => job.target.id === result.id);
    if (result.kind === 'favorites') {
      // Nicht gespeicherte Titel: Herz zurücknehmen (bei Komplettausfall alle)
      const undo = result.status === 'failed' ? result.failedIds || [] : [];
      if (undo.length) getPlayer()?.markFavorite?.(undo, entry?.choice !== 'on');
      if (result.status !== 'failed' || result.changedIds?.length || undo.length) playlistsChanged({ id: FAVORITES, favorites: true });
      continue;
    }
    if (result.status === 'failed' && !result.added && !result.removed && !result.createdId) {
      // Es hat nichts geändert, trotzdem die Anzeige am Server ausrichten
      playlistsChanged({ id: result.id, name: result.name });
      continue;
    }
    const id = result.createdId || result.id;
    // Neu angelegte Playlists stehen gleich in der Bibliothek
    if (result.createdId) addToLibrary({ type: 'playlist', id: result.createdId });
    playlistsChanged({ id, name: result.name });
    if (result.added > 0) touched.push(id);
  }
  if (touched.length) rememberPlaylists(touched);
  if (!summary.ok) notice(failureText(summary), 6000);
}

export default AddToPlaylist;
export function AddToPlaylist({ tracks, anchor, onClose }) {
  const list = Array.isArray(tracks) ? tracks : [];
  // Wer den Dialog selbst rendert, reicht oft bei jedem Zeichnen eine neue Liste herein: nur der Inhalt zählt
  const split = splitTracks(list);
  const splitKey = `${split.ids.join(',')}|${split.skipped}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { ids, skipped } = useMemo(() => split, [splitKey]);
  const narrow = useNarrow();
  const tablet = useTablet();
  const sheet = narrow || tablet;
  const player = usePlayer();
  const playerRef = useRef(player);
  playerRef.current = player;
  const shares = useShares();

  const [generation, setGeneration] = useState(0);
  const [lists, setLists] = useState(() => listsMemory);
  const [loadError, setLoadError] = useState(null);
  const [fav, setFav] = useState(() => ({ count: favCountMemory, have: null }));
  const [have, setHave] = useState(() => seedHave(listsMemory, ids)); // Playlist -> Map | 'error'
  const [sharesChecked, setSharesChecked] = useState(shares.loaded);
  const [selection, setSelection] = useState(() => new Map());
  const [news, setNews] = useState([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState(null);
  const [offline, setOffline] = useState(() => reachability() === false);
  const [closing, setClosing] = useState(false);
  const [rove, setRove] = useState(null);
  const [place, setPlace] = useState(null);

  const panel = useRef(null);
  const scroller = useRef(null);
  const search = useRef(null);
  const title = useRef(null);
  const going = useRef(false);
  const leave = useRef(onClose);
  leave.current = onClose;
  const first = useRef(rectOf(anchor));
  const counts = useRef(new Map()); // Playlist -> Anzahl beim Laden (für freshEntries)

  // ── Schließen ──
  const close = useCallback(() => {
    if (going.current) return;
    going.current = true;
    if (!sheet || !panel.current) {
      leave.current();
      return;
    }
    setClosing(true);
    slideOut(panel.current, () => leave.current());
  }, [sheet]);

  // Herunterziehen schließt das Sheet (nur wenn die Liste ganz oben steht, sonst scrollt sie)
  useEffect(() => {
    if (!sheet) return undefined;
    return dragToClose(panel.current, {
      target: () => panel.current,
      enabled: () => !going.current && (scroller.current?.scrollTop ?? 0) <= 0,
      scroller: () => scroller.current,
      onClose: () => {
        going.current = true;
        leave.current();
      },
    });
  }, [sheet]);

  // ── Platz am PC: Popover am Anker, immer im Fenster ──
  useLayoutEffect(() => {
    if (sheet) return undefined;
    const update = () => setPlace(placePopover(anchor?.isConnected === false ? first.current : rectOf(anchor) || first.current, { width: window.innerWidth, height: window.innerHeight }));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [sheet, anchor]);

  // Fokus: am PC ins Suchfeld, am Handy auf die Überschrift (sonst springt die Tastatur auf)
  useEffect(() => {
    (sheet ? title.current : search.current)?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onReach = (e) => setOffline(e.detail === false);
    window.addEventListener('app:reachability', onReach);
    return () => window.removeEventListener('app:reachability', onReach);
  }, []);

  // ── Laden: Playlists, Favoriten, Freigaben ──
  // Stand vom letzten Mal steht sofort da und bleibt stehen, bis die frische Antwort kommt (kein Leeren, kein Skelett)
  const seededFor = useRef(ids);
  const listsShown = useRef(Boolean(lists));
  listsShown.current = Boolean(lists);
  useEffect(() => {
    if (!ids.length || offline) return undefined;
    let live = true;
    setLoadError(null);
    setFav((now) => ({ ...now, have: null }));
    // Andere Titel als beim ersten Zeichnen: der übernommene Stand gilt nicht mehr
    if (seededFor.current !== ids) {
      seededFor.current = ids;
      setHave(new Map());
    }
    if (!listsShown.current) {
      jfRemembered('Items', LIST_PARAMS)
        .then((hit) => live && hit?.Items && setLists((now) => now ?? hit.Items))
        .catch(() => {});
    }
    jf('Items', LIST_PARAMS)
      .then((data) => {
        const next = data.Items || [];
        listsMemory = next;
        if (live) setLists((now) => (sameLists(now, next) ? now : next));
      })
      .catch((err) => live && !listsShown.current && setLoadError(err));
    // Wie die Favoritenseite: derselbe Song auf Single und Album zählt einmal (sameSong.js)
    loadFavorites()
      .then((data) => {
        favCountMemory = data.TotalRecordCount ?? null;
        if (live) setFav((now) => ({ ...now, count: favCountMemory }));
      })
      .catch(() => {});
    favoriteState(ids)
      .then((have_) => live && setFav((now) => ({ ...now, have: have_ })))
      .catch(() => live && setFav((now) => ({ ...now, have: 'error' })));
    return () => {
      live = false;
    };
  }, [ids, generation, offline]);

  // Freigaben von Freunden sind nur lesbar: Wer sie kennt, blendet sie aus. Das Laden der Freigaben darf nicht
  // ewig dauern; ohne Antwort bleibt es bei dem, was Jellyfin liefert (ein Schreibversuch scheitert dann sauber).
  useEffect(() => {
    if (shares.loaded) {
      setSharesChecked(true);
      return undefined;
    }
    let live = true;
    const done = () => live && setSharesChecked(true);
    Promise.race([refreshLists(), new Promise((resolve) => setTimeout(resolve, 2500))]).then(done, done);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shares.loaded]);

  const readOnlyKey = shares.incoming.map((share) => share.playlistId).sort().join(',');
  const playlists = useMemo(() => {
    if (!lists || !sharesChecked) return null;
    return orderPlaylists(editable(lists, readOnlyKey.split(',').filter(Boolean)), recentPlaylists());
  }, [lists, sharesChecked, readOnlyKey]);

  // Wo liegt der Titel schon? Aus dem Speicher sofort, den Rest Playlist für Playlist (Mitgliedschaft hat eine eigene
  // Warteschlange vor den Mosaik-Bildern), gesammelt in die Anzeige übernommen
  useEffect(() => {
    if (!playlists) return undefined;
    let live = true;
    const buffer = new Map();
    let timer = 0;
    const flush = () => {
      timer = 0;
      if (!live || !buffer.size) return;
      const batch = new Map(buffer);
      buffer.clear();
      setHave((now) => new Map([...now, ...batch]));
    };
    const seeded = seedHave(playlists, ids);
    if (seeded.size) setHave((now) => new Map([...now, ...seeded]));
    const todo = [];
    for (const list of playlists) {
      counts.current.set(list.Id, list.ChildCount || 0);
      const hit = cachedMembers(list.Id);
      // Lose Stände (nach eigenem Speichern) bis 1500 Einträge werden still nachgelesen, längere bleiben lose
      if (!hit || (hit.loose && hit.rows.length <= 1500)) todo.push([list, Boolean(hit)]);
    }
    mapLimit(todo, 6, async ([list, again]) => {
      if (!live) return;
      let value;
      try {
        value = haveOf(await loadMembers(list.Id, { fresh: again, count: list.ChildCount }), ids);
      } catch {
        // Ein Fehler beim stillen Nachlesen lässt den bisherigen Stand stehen
        if (again) return;
        value = 'error';
      }
      buffer.set(list.Id, value);
      if (!timer) timer = setTimeout(flush, 60);
    }).then(() => {
      clearTimeout(timer);
      flush();
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [playlists, ids]);

  // ── Zeilen ──
  const favTarget = useMemo(() => ({ id: FAVORITES, kind: 'favorites', name: 'Lieblingssongs', have: fav.have instanceof Map ? fav.have : null }), [fav.have]);
  const targets = useMemo(
    () => [
      favTarget,
      ...(playlists || []).map((list) => ({ id: list.Id, kind: 'playlist', name: list.Name, have: have.get(list.Id) instanceof Map ? have.get(list.Id) : null })),
      ...news.map((item) => ({ id: item.id, kind: 'new', name: item.name, createdId: item.createdId, have: new Map() })),
    ],
    [favTarget, playlists, have, news]
  );
  const plan = useMemo(() => planChanges(ids, targets, selection), [ids, targets, selection]);

  const rows = useMemo(() => {
    if (!playlists) return [];
    const initialOf = (have_) => (have_ === 'error' ? 'error' : have_ instanceof Map ? stateOf(have_, ids) : 'pending');
    const out = [
      { id: FAVORITES, kind: 'favorites', name: 'Lieblingssongs', search: 'Lieblingssongs Favoriten', count: fav.count, initial: initialOf(fav.have) },
    ];
    for (const list of playlists) {
      out.push({ id: list.Id, kind: 'playlist', name: list.Name, count: list.ChildCount ?? null, imageId: list.ImageTags?.Primary ? list.Id : null, initial: initialOf(have.get(list.Id)) });
    }
    return out;
  }, [playlists, have, fav.count, fav.have, ids]);
  const initialById = useMemo(() => new Map(rows.map((row) => [row.id, row.initial])), [rows]);
  const parts = useMemo(() => sections(rows, query), [rows, query]);
  const shownNews = useMemo(() => news.filter((item) => matches(item.name, query)), [news, query]);

  // Anzeige: Überschriften und Zeilen haben feste Höhen, gezeichnet werden nur die im und um das Fenster
  // (Bibliotheken mit Tausenden Playlists bleiben flüssig; Suche und Antippen kosten nur ein paar Zeilen)
  const flat = useMemo(() => {
    const list = [];
    let y = 0;
    const push = (item, h) => {
      list.push({ ...item, y, h });
      y += h;
    };
    for (const [id, text, group] of [
      ['head-saved', 'Gespeichert in', parts.saved],
      ['head-rest', 'Zuletzt geändert', parts.rest],
    ]) {
      if (!group.length) continue;
      push({ kind: 'head', id, text }, HEAD_H);
      for (const row of group) push({ kind: 'row', id: row.id, row }, ROW_H);
    }
    return { list, total: y, at: new Map(list.map((entry, i) => [entry.id, i])) };
  }, [parts]);
  const navIds = useMemo(() => [...shownNews.map((item) => item.id), ...flat.list.filter((entry) => entry.kind === 'row').map((entry) => entry.id)], [shownNews, flat]);
  const tabId = navIds.includes(rove) ? rove : navIds[0];

  const [win, setWin] = useState({ top: 0, h: 560 });
  const [offset, setOffset] = useState(0);
  const virt = useRef(null);
  const pendingFocus = useRef(null);
  const bodyOn = ids.length > 0 && !offline && !loadError;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      setWin((now) => (now.top === el.scrollTop && now.h === el.clientHeight ? now : { top: el.scrollTop, h: el.clientHeight }));
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    el.addEventListener('scroll', soon, { passive: true });
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
    watch?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', soon);
      watch?.disconnect();
    };
  }, [bodyOn]);
  // Wo die Liste im Scrollbereich beginnt (darüber stehen Neue Playlist, neue Zeilen, Hinweise)
  useLayoutEffect(() => {
    const top = virt.current?.offsetTop ?? 0;
    setOffset((now) => (now === top ? now : top));
  });
  // Eine Zeile, die per Pfeiltaste angesteuert wurde und erst jetzt gezeichnet ist, bekommt den Fokus
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const el = panel.current?.querySelector(`[data-row="${id}"]`);
    if (el) {
      pendingFocus.current = null;
      el.focus({ preventScroll: true });
    }
  });

  const shownRows = useMemo(() => {
    const list = flat.list;
    const from = win.top - offset - OVERSCAN;
    const to = win.top + win.h - offset + OVERSCAN;
    // erste Zeile, die unter "from" noch hineinragt (binäre Suche)
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].y + list[mid].h <= from) lo = mid + 1;
      else hi = mid;
    }
    const keep = new Set();
    for (let i = lo; i < list.length && list[i].y < to; i++) keep.add(i);
    // Die Zeile mit dem Tab-Stopp und eine angesteuerte Zeile bleiben immer gezeichnet
    for (const id of [tabId, pendingFocus.current]) if (flat.at.has(id)) keep.add(flat.at.get(id));
    return [...keep].sort((a, b) => a - b).map((i) => list[i]);
  }, [flat, win, offset, tabId]);

  // Antippen: nur die Auswahl ändern. Neue Playlists verschwinden beim Abwählen wieder.
  const latest = useRef({});
  latest.current = { selection, initialById, news };
  const toggle = useCallback((id) => {
    const { initialById: initial, news: fresh } = latest.current;
    setProblem(null);
    if (id.startsWith(NEW_PREFIX)) {
      setNews(fresh.filter((item) => item.id !== id));
      setSelection((s) => {
        const next = new Map(s);
        next.delete(id);
        return next;
      });
      return;
    }
    const known = initial.get(id);
    if (known === undefined || known === 'error') return;
    // Noch nicht geprüft: antippbar wie "keiner drin"; beim Speichern wird so eine Playlist frisch gelesen
    // (planChanges: fresh), damit keine Duplikate entstehen
    const state = known === 'pending' ? 'none' : known;
    // Aus dem jeweils neuesten Stand weiterrechnen, auch wenn mehrere Tipps vor dem nächsten Zeichnen eintreffen
    setSelection((prev) => choose(prev, id, state, nextChoice(state, prev.get(id) ?? defaultChoice(state))));
  }, []);

  // Neue Playlist: Name eingeben, Zeile erscheint angehakt; angelegt wird sie mit "Fertig"
  const addNew = (e) => {
    e.preventDefault();
    const value = name.trim().slice(0, 80);
    if (!value) return;
    const id = `${NEW_PREFIX}${Date.now()}`;
    setNews((now) => [{ id, name: value }, ...now]);
    setSelection((now) => new Map(now).set(id, 'on'));
    setNaming(false);
    setName('');
    setQuery('');
    setProblem(null);
    requestAnimationFrame(() => panel.current?.querySelector(`[data-row="${id}"]`)?.focus());
    // Am Handy kann es im Weg stehen: nach oben scrollen, damit die Zeile zu sehen ist
    scroller.current?.scrollTo({ top: 0 });
  };

  // ── Speichern ──
  const io = useMemo(
    () => ({
      entries: (id) => freshEntries(id, counts.current.get(id)),
      // Der Zwischenspeicher der Einträge wird nach jedem geklappten Päckchen gezielt nachgeführt (patchMembers)
      create: async (listName, part) => {
        const made = await api('/music/playlists', { method: 'POST', body: { name: listName, ids: part } });
        if (made?.id) patchMembers(made.id, { add: part, create: true });
        return made;
      },
      add: async (id, part) => {
        const done = await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: part } });
        patchMembers(id, { add: part });
        return done;
      },
      remove: async (id, part) => {
        const done = await api(`/music/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: part } });
        patchMembers(id, { remove: part });
        return done;
      },
      favoriteState,
      setFavorite: (id, wanted) => api(`/music/favorite/${id}`, { method: 'POST', body: { favorite: wanted } }),
    }),
    []
  );

  // Optimistisch: Dialog zu und Bestätigung sofort, gespeichert wird im Hintergrund (auch nach dem Schließen).
  // Beim Öffnen geprüfter Stand (have) gilt für Duplikate: kein erneutes Lesen der Playlists oder Favoriten.
  // Fehler: Hinweis mit der Meldung, Anzeige wird über app:playlists-changed wieder dem Server angeglichen.
  const save = () => {
    if (going.current || !plan.length) return;
    if (reachability() === false) {
      setProblem('Offline: Jellyfin ist gerade nicht erreichbar. Playlists lassen sich nur ändern, wenn es erreichbar ist.');
      return;
    }
    const jobs = plan;
    const wanted = ids;
    const live = playerRef.current;
    const expected = summarize(expectedResults(jobs)).saved;
    tap();
    if (expected) notice(expected, 2400);
    // Herzen sofort setzen, ohne Anfrage (die macht applyChanges)
    for (const job of jobs) if (job.target.kind === 'favorites') live?.markFavorite?.(job.choice === 'on' ? job.add : job.remove, job.choice === 'on');
    close();
    finishSave(jobs, wanted, io, () => playerRef.current);
  };

  // ── Tastatur: Pfeile, Pos1/Ende, Enter im Suchfeld geht zur ersten Zeile ──
  // Reihenfolge: Suchfeld, Neue Playlist, neue Zeilen, Liste. Zeilen außerhalb des Fensters sind nicht gezeichnet:
  // Dann wird erst dorthin gescrollt, und der Fokus folgt im nächsten Durchgang.
  const focusId = (id) => {
    if (id === 'search') {
      search.current?.focus();
      return;
    }
    if (id === 'new') {
      panel.current?.querySelector('.atp-new')?.focus();
      return;
    }
    const el = panel.current?.querySelector(`[data-row="${id}"]`);
    if (el) {
      el.focus();
      el.scrollIntoView({ block: 'nearest' });
      return;
    }
    const at = flat.at.get(id);
    const box = scroller.current;
    if (at === undefined || !box) return;
    const entry = flat.list[at];
    const top = offset + entry.y;
    box.scrollTop = top < box.scrollTop ? top : top + entry.h - box.clientHeight;
    pendingFocus.current = id;
    setWin({ top: box.scrollTop, h: box.clientHeight });
  };
  const onKeys = (e) => {
    const target = e.target;
    if (target === search.current && e.key === 'Enter') {
      e.preventDefault();
      if (navIds.length) focusId(navIds[0]);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || target.closest('.atp-name')) return;
    if (target.tagName === 'INPUT' && (e.key === 'Home' || e.key === 'End')) return;
    const here = target === search.current ? 'search' : target.classList.contains('atp-new') ? 'new' : target.dataset?.row;
    if (!here) return;
    const seq = ['search', ...(naming ? [] : ['new']), ...navIds];
    const at = seq.indexOf(here);
    if (at < 0) return;
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: seq.length - navIds.length, End: seq.length - 1 }[e.key];
    e.preventDefault();
    focusId(seq[Math.max(0, Math.min(seq.length - 1, next))]);
  };

  const waiting = rows.some((row) => row.initial === 'pending');
  const unreachable = offline;
  const empty = !ids.length;
  const query_ = query.trim();
  const what = list.length === 1 && ids.length === 1 ? `„${list[0].name || 'Titel'}“` : ids.length ? songsText(ids.length) : '';

  const rowProps = (row) => ({ id: row.id, kind: row.kind, name: row.name, count: row.count, imageId: row.imageId, initial: row.initial, choice: selection.get(row.id) ?? defaultChoice(row.initial), tab: row.id === tabId, onToggle: toggle, onFocusRow: setRove });
  const className = ['atp-host', sheet ? 'atp-sheet-mode' : 'atp-pop-mode', closing && 'closing'].filter(Boolean).join(' ');
  const style = sheet || !place ? undefined : place;

  return (
    <Dialog className={className} label="Zu Playlist hinzufügen" onClose={close} closeOnBackdrop>
      <div className="atp-panel" ref={panel} style={style} onKeyDown={onKeys}>
        {sheet && <span className="atp-grip" aria-hidden="true" />}
        <header className="atp-header">
          <h2 className="atp-title" tabIndex={-1} ref={title}>
            Zu Playlist hinzufügen
          </h2>
          {what && <p className="atp-what">{what}</p>}
        </header>

        {empty && (
          <div className="atp-body atp-message">
            <p>Titel von Spotify liegen nicht in deiner Jellyfin-Bibliothek und lassen sich deshalb nicht zu einer Playlist hinzufügen.</p>
          </div>
        )}
        {!empty && unreachable && (
          <div className="atp-body atp-message" role="alert">
            <p>Offline: Jellyfin ist gerade nicht erreichbar. Playlists lassen sich nur ändern, wenn es erreichbar ist.</p>
          </div>
        )}
        {!empty && !unreachable && loadError && (
          <div className="atp-body atp-message" role="alert">
            <p>{loadError.message || 'Die Playlists konnten nicht geladen werden.'}</p>
            <button type="button" className="atp-retry" onClick={() => setGeneration((n) => n + 1)}>
              Erneut versuchen
            </button>
          </div>
        )}

        {!empty && !unreachable && !loadError && (
          <>
            {skipped > 0 && <p className="atp-note">{skipped === 1 ? '1 Titel von Spotify wird übersprungen.' : `${skipped} Titel von Spotify werden übersprungen.`}</p>}
            <label className="atp-search">
              <Icon name="search" size={18} />
              <input
                ref={search}
                className="bare"
                type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (scroller.current) scroller.current.scrollTop = 0;
                }}
                placeholder="Playlist suchen"
                aria-label="Playlist suchen"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
              />
            </label>
            <div className="atp-scroll" ref={scroller}>
              {naming ? (
                <form className="atp-new atp-name" onSubmit={addNew}>
                  <span className="atp-new-icon">
                    <Icon name="plus" size={20} />
                  </span>
                  <input
                    className="bare"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      // Esc beendet nur die Namenseingabe, nicht den ganzen Dialog
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setNaming(false);
                        setName('');
                        requestAnimationFrame(() => panel.current?.querySelector('.atp-new')?.focus());
                      }
                    }}
                    maxLength={80}
                    placeholder="Name der Playlist"
                    aria-label="Name der neuen Playlist"
                    autoComplete="off"
                    autoFocus
                  />
                  <button type="submit" className="atp-link" disabled={!name.trim()}>
                    Anlegen
                  </button>
                </form>
              ) : (
                <button type="button" className="atp-new" data-nav onClick={() => setNaming(true)}>
                  <span className="atp-new-icon">
                    <Icon name="plus" size={20} />
                  </span>
                  <span>Neue Playlist</span>
                </button>
              )}

              {shownNews.length > 0 && (
                <div className="atp-group" role="group" aria-label="Neue Playlists">
                  {shownNews.map((item) => (
                    <Row key={item.id} id={item.id} kind="new" name={item.name} count={null} initial="none" choice="on" tab={item.id === tabId} onToggle={toggle} onFocusRow={setRove} />
                  ))}
                </div>
              )}

              <div className="atp-sep" role="separator" />

              {!playlists && (
                <div className="atp-skeleton" role="status" aria-label="Playlists werden geladen">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              )}
              {/* Nur für Screenreader: Ein sichtbarer Hinweis würde die Liste beim Prüfen verschieben */}
              <span className="atp-sr" role="status">
                {playlists && waiting ? 'Prüft, wo der Titel schon liegt.' : ''}
              </span>
              {playlists && query_ && !parts.saved.length && !parts.rest.length && !shownNews.length && <p className="atp-note">Keine Playlist mit „{query_}“.</p>}
              {flat.list.length > 0 && (
                <div className="atp-virt" ref={virt} role="group" aria-label="Playlists" style={{ height: flat.total }}>
                  {shownRows.map((entry) =>
                    entry.kind === 'head' ? (
                      <h3 key={entry.id} className="atp-section atp-abs" style={{ top: entry.y, height: entry.h }}>
                        {entry.text}
                      </h3>
                    ) : (
                      <div key={entry.id} className="atp-abs" style={{ top: entry.y, height: entry.h }}>
                        <Row {...rowProps(entry.row)} />
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {problem && (
          <p className="atp-problem" role="alert">
            {problem}
          </p>
        )}
        <footer className="atp-footer">
          <button type="button" className="atp-cancel" onClick={close}>
            {empty ? 'Schließen' : 'Abbrechen'}
          </button>
          {plan.length > 0 && (
            <button type="button" className="atp-done" onClick={save} disabled={offline}>
              Fertig
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  );
}

// Eine Zeile: Cover, Name, Anzahl und rundes Häkchen. Nur einfache Werte als Eigenschaften, damit eine Auswahl
// nur die geänderte Zeile neu zeichnet (große Bibliotheken).
const Row = memo(function Row({ id, kind, name, count, imageId, initial, choice, tab, onToggle, onFocusRow }) {
  const pending = initial === 'pending';
  const broken = initial === 'error';
  // Ungeprüfte Zeilen sind antippbar; das Häkchen zeigt "Prüft", bis etwas angetippt ist
  const mark = pending && choice === 'off' ? 'pending' : broken ? 'error' : choice;
  const sub = kind === 'new' ? 'Wird mit „Fertig“ angelegt' : broken ? 'Konnte nicht geprüft werden' : count != null ? songsText(count) : pending ? 'Prüft …' : '';
  return (
    <button
      type="button"
      className="atp-row"
      role="checkbox"
      aria-checked={choice === 'partial' ? 'mixed' : choice === 'on'}
      aria-disabled={broken || undefined}
      data-nav
      data-row={id}
      tabIndex={tab ? 0 : -1}
      onClick={() => onToggle(id)}
      onFocus={() => onFocusRow(id)}
    >
      <span className="atp-art" aria-hidden="true">
        {kind === 'favorites' ? (
          <span className="atp-liked">
            <Icon name="heart-full" size={20} />
          </span>
        ) : kind === 'new' ? (
          <span className="atp-liked plain">
            <Icon name="plus" size={20} />
          </span>
        ) : (
          <PlaylistArt id={id} imageId={imageId} size={96} />
        )}
      </span>
      <span className="atp-text">
        <strong>{name}</strong>
        {sub && <small>{sub}</small>}
      </span>
      <span className={`atp-check ${mark}`} aria-hidden="true">
        {choice === 'on' && !broken && <Icon name="check" size={13} />}
      </span>
    </button>
  );
});
