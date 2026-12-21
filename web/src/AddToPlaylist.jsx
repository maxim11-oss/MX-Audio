import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api, jfRemembered, jf, reachability } from './api.js';
import Dialog from './Dialog.jsx';
import { tap } from './haptics.js';
import { Icon } from './icons.jsx';
import { useNarrow } from './narrow.js';
import { cachedMembers, loadMembers, patchMembers, recentPlaylists } from './playlistArt.jsx';
import {
  FAVORITES,
  expectedResults,
  choose,
  defaultChoice,
  editable,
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
import { loadFavorites } from './offline.js';
import { noteAdded, refreshLists, useShares } from './social.js';
import { dragToClose, slideOut } from './swipe.js';
import { useTablet } from './tablet.js';
import { notice } from './toast.js';
import { LIST_PARAMS, NEW_PREFIX, ROW_H, HEAD_H, favoriteState, finishSave, freshEntries, haveOf, memory, rectOf, sameLists, seedHave } from './addtoplaylist/data.js';
import { Row } from './addtoplaylist/Row.jsx';
import { closeAddToPlaylist, getCurrent, openAddToPlaylist, subscribe } from './addtoplaylist/store.js';
import { useVirtualRows } from './addtoplaylist/useVirtualRows.js';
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

export function AddToPlaylistHost() {
  const open = useSyncExternalStore(subscribe, getCurrent);
  if (!open) return null;
  return (
    <AddToPlaylist
      key={open.key}
      tracks={open.tracks}
      anchor={open.anchor}
      onClose={() => {
        if (getCurrent() === open) closeAddToPlaylist();
      }}
    />
  );
}

export { openAddToPlaylist };

export default function AddToPlaylist({ tracks, anchor, onClose }) {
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
  const [lists, setLists] = useState(() => memory.lists);
  const [loadError, setLoadError] = useState(null);
  const [fav, setFav] = useState(() => ({ count: memory.favCount, have: null }));
  const [have, setHave] = useState(() => seedHave(memory.lists, ids)); // Playlist -> Map | 'error'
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
  const shut = useCallback((then) => {
    if (going.current) return;
    going.current = true;
    const gone = () => {
      leave.current();
      if (then) setTimeout(then);
    };
    if (!sheet || !panel.current) {
      gone();
      return;
    }
    setClosing(true);
    slideOut(panel.current, gone);
  }, [sheet]);
  const close = useCallback(() => shut(), [shut]);

  // Herunterziehen schließt das Sheet (nur wenn die Liste ganz oben steht, sonst scrollt sie)
  useEffect(() => {
    if (!sheet) return undefined;
    return dragToClose(panel.current, {
      target: () => panel.current,
      enabled: () => !going.current && (scroller.current?.scrollTop ?? 0) <= 0,
      scroller: () => scroller.current,
      onLeave: () => setClosing(true),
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
        memory.lists = next;
        if (live) setLists((now) => (sameLists(now, next) ? now : next));
      })
      .catch((err) => live && !listsShown.current && setLoadError(err));
    // Wie die Favoritenseite: derselbe Song auf Single und Album zählt einmal (sameSong.js)
    loadFavorites()
      .then((data) => {
        memory.favCount = data.TotalRecordCount ?? null;
        if (live) setFav((now) => ({ ...now, count: memory.favCount }));
      })
      .catch(() => {});
    favoriteState(ids)
      .then((have_) => live && setFav((now) => ({ ...now, have: have_ })))
      .catch(() => live && setFav((now) => ({ ...now, have: 'error' })));
    return () => {
      live = false;
    };
  }, [ids, generation, offline]);

  // Freigaben von Freunden sind nur lesbar, außer man wirkt mit: Wer sie kennt, blendet die übrigen aus. Das Laden der Freigaben darf nicht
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
  }, [shares.loaded]);

  // Gemeinsame Playlists (der Freund hat mich als Mitwirkenden eingetragen) bleiben wählbar
  const readOnlyKey = shares.incoming
    .filter((share) => !share.canEdit)
    .map((share) => share.playlistId)
    .sort()
    .join(',');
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
  const favTarget = useMemo(() => ({ id: FAVORITES, kind: 'favorites', name: 'Lieblingstitel', have: fav.have instanceof Map ? fav.have : null }), [fav.have]);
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
      { id: FAVORITES, kind: 'favorites', name: 'Lieblingstitel', search: 'Lieblingstitel Favoriten', count: fav.count, initial: initialOf(fav.have) },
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

  const virt = useRef(null);
  const bodyOn = ids.length > 0 && !offline && !loadError;
  const noMatch = Boolean(playlists) && Boolean(query.trim()) && !parts.saved.length && !parts.rest.length && !shownNews.length;
  const layoutKey = `${naming}|${shownNews.length}|${playlists ? 1 : 0}|${noMatch}|${flat.list.length ? 1 : 0}`;
  const { shownRows, offset, setWin, pendingFocus } = useVirtualRows({ flat, scroller, virt, panel, bodyOn, layoutKey, tabId });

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
        noteAdded(id, part.length);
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
    // Herzen sofort setzen, ohne Anfrage (die macht applyChanges)
    for (const job of jobs) if (job.target.kind === 'favorites') live?.markFavorite?.(job.choice === 'on' ? job.add : job.remove, job.choice === 'on');
    // Bestätigt wird, sobald der Dialog weg ist: Ein Hinweis davor hängt im Dialog und verschwindet mit ihm
    const gone = new Promise((resolve) => shut(resolve));
    if (expected) gone.then(() => notice(expected, 2600));
    finishSave(jobs, wanted, io, () => playerRef.current, gone);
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
