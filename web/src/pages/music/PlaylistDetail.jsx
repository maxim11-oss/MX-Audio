// Playlistseite mit Bearbeiten und Vorschlägen
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fromPlaylist } from '../../playsFrom.js';
import { api, jf } from '../../api.js';
import { knownWanted, mayEdit, noteAccess, peekPlaylistInfo, peekPlaylistInfoSync, peekPlaylistSync, playlistInfo, steadyWanted } from '../../warmPlaylists.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import Dialog from '../../Dialog.jsx';
import { matcher, placeWishlist } from '../../importLib.js';
import { addArrived, arrivals } from '../../jetztDa.js';
import { useNarrow } from '../../narrow.js';
import { ShareItem } from '../../ShareSheet.jsx';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { useHeardPlays } from '../../heardPlays.js';
import { usePlaylistEntries } from './usePlaylistEntries.js';
import { tap } from '../../haptics.js';
import { notice, noticeAction } from '../../toast.js';
import { ListArt, artOf, knownArt, playlistsChanged } from '../../playlistArt.jsx';
import { useTint } from '../../tint.js';
import { ZoomableCover } from '../../CoverZoom.jsx';
import { TrackViewMenu, useTrackView } from '../../trackView.jsx';
import { loadPlaylist, peekPlaylist } from '../../offline.js';
import { askRelated, newPlaylistTracks, pickPlaylistTracks, playlistCandidates, smartSuggestions } from '../../recommendations.js';
import { useLoad, usePlaylistsVersion } from './loading.jsx';
import { matchesQuery, tintStyle, ddStyle, titleStep, lengthText, useHeadPast, DetailBar } from './DetailHead.jsx';
import { playlistSortKey, readPlaylistSort, sortPlaylistRows } from './playlistSort.js';
import { ListFilter, NoHits, PendingHead, SortMenu } from './PlaylistParts.jsx';
import { ListFade } from './ListMotion.jsx';
import { Status } from './shared.jsx';
import { loadLibrary } from './lazy.js';
import { PlayButtons, useNow } from './PlayButtons.jsx';
import { editPlaylist, addSongs } from './PlaylistDialogs.jsx';
import { TrackList } from './TrackList.jsx';
import { PlaylistPeople, SharedWith, usePlaylistMembers } from './PlaylistPeople.jsx';
import { smartMix } from '../../smartShuffle.js';
import { moveToFolderDialog } from './FolderDialogs.jsx';
import { useFoldersAvailable } from '../../library.js';

// Umbenennen und Löschen einer Playlist, jeweils mit eigener Rückfrage
function PlaylistEdit({ id, name, mode, onRenamed, onDeleted, onClose }) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const rename = (e) => {
    e.preventDefault();
    run(async () => {
      const result = await api(`/music/playlists/${id}/rename`, { method: 'POST', body: { name: value } });
      playlistsChanged({ id, name: result.name });
      onRenamed(result.name);
    });
  };
  const remove = () =>
    run(async () => {
      await api(`/music/playlists/${id}`, { method: 'DELETE' });
      playlistsChanged({ id, deleted: true });
      onDeleted();
    });

  return (
    <Dialog className="picker" label={mode === 'rename' ? 'Playlist umbenennen' : 'Playlist löschen'} onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        {mode === 'rename' ? (
          <>
            <h2>Playlist umbenennen</h2>
            <form onSubmit={rename}>
              <label>
                Name
                <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} autoFocus required />
              </label>
              <button className="secondary" disabled={busy || !value.trim() || value.trim() === name}>
                Umbenennen
              </button>
            </form>
          </>
        ) : (
          <>
            <h2>„{name}“ löschen?</h2>
            <p className="dim">Die Playlist verschwindet aus Jellyfin. Die Titel selbst bleiben in deiner Bibliothek. Das lässt sich nicht rückgängig machen.</p>
            <button className="secondary danger" onClick={remove} disabled={busy}>
              Playlist löschen
            </button>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="ghost" onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </Dialog>
  );
}

const sameJson = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
// Gleicher Titel wie zuvor? (flach, bei verschachtelten Werten per JSON)
function sameItem(a, b) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.is(a[k], b[k]) || (typeof a[k] === 'object' && a[k] && typeof b[k] === 'object' && JSON.stringify(a[k]) === JSON.stringify(b[k])));
}
// Neue Antwort der Playlist: unveränderte Einträge behalten ihr altes Objekt, und ändert sich gar nichts, bleibt das
// ganze alte Ergebnis. So zeichnen sich nach einem stillen Neuladen weder die gemerkten Zeilen noch die Sortierung neu.
function settlePlaylist(prev, list, wanted) {
  if (!prev) return { ...list, wanted };
  const before = prev.Items || [];
  const old = new Map(before.map((item) => [item.PlaylistItemId || item.Id, item]));
  const Items = (list.Items || []).map((item) => {
    const hit = old.get(item.PlaylistItemId || item.Id);
    return hit && sameItem(hit, item) ? hit : item;
  });
  const others = Object.keys(list).filter((k) => k !== 'Items');
  const same =
    wanted === prev.wanted &&
    Items.length === before.length &&
    Items.every((item, n) => item === before[n]) &&
    others.length === Object.keys(prev).length - 2 &&
    others.every((k) => Object.is(list[k], prev[k]));
  return same ? prev : { ...list, Items, wanted };
}

// imageId: das eigene Bild der Playlist aus dem Raster; ohne eines setzt sich der Kopf aus Covern der Titel zusammen
export function PlaylistDetail({ id, name: initialName, imageId }) {
  const [name, setName] = useState(initialName);
  const [editing, setEditing] = useState(null); // 'rename' | 'delete'
  const [problem, setProblem] = useState(null);
  const [note, setNote] = useState(null);
  const [searching, setSearching] = useState(false);
  // Gemeinsame Playlist: wer beteiligt ist (null, solange sie nicht geteilt ist) und ob „Geteilt mit“ offen ist
  const people = usePlaylistMembers(id);
  const { playTracks } = usePlayerActions();
  const folders = useFoldersAvailable();
  const [showPeople, setShowPeople] = useState(false);
  // Anfragen bei Lidarr: wie weit (done von total), null wenn nichts läuft
  const [asking, setAsking] = useState(null);
  // Änderungen von außen (Bearbeiten, Titel hinzufügen, Auswahl): Name übernehmen, bei Löschen zurück, sonst gebündelt
  // still neu laden (nur wenn es diese Playlist trifft). Die Wunschliste des Imports (/import/lists) holt nur ein
  // Ereignis ohne Kennung (etwa der Import) oder "Fehlende suchen" neu; wantedStale zählt das hoch.
  const wantedCache = useRef(null); // { id, items, token }
  const wantedStale = useRef(0);
  const version = usePlaylistsVersion((e) => {
    const d = e.detail;
    if (d?.id && d.id !== id) return false;
    if (d?.deleted) {
      window.history.back();
      return false;
    }
    if (d?.name) setName(d.name);
    if (!d?.id || d.wanted) wantedStale.current += 1;
    return true;
  });
  // Die Playlist selbst: Beschreibung und eigenes Bild (kann sich im Bearbeiten ändern)
  const info = useLoad(() => playlistInfo(id), [id], () => peekPlaylistInfo(id), version, () => peekPlaylistInfoSync(id));
  const description = info.data?.Overview?.trim();
  const ownImage = info.data ? (info.data.ImageTags?.Primary ? id : null) : imageId;
  const last = useRef(null); // { id, data }
  const { data, error } = useLoad(
    () => {
      const token = wantedStale.current;
      const known = wantedCache.current;
      const reuse = known && known.id === id && known.token === token;
      return Promise.all([loadPlaylist(id), reuse ? known : api(`/import/lists/${id}`).catch(() => null)]).then(([list, wanted]) => {
        // Scheitert die Abfrage der Wunschliste, gilt die zuletzt bekannte
        let items = wanted ? wanted.items || [] : knownWanted(id);
        if (!reuse && wanted) {
          const prev = wantedCache.current;
          if (prev && prev.id === id && sameJson(prev.items, items)) items = prev.items;
          wantedCache.current = { id, items, token };
          noteAccess(id, wanted);
        }
        items = steadyWanted(id, items);
        return settlePlaylist(last.current?.id === id ? last.current.data : null, list, items);
      });
    },
    [id],
    () =>
      peekPlaylist(id).then(
        (list) =>
          list &&
          api(`/import/lists/${id}`)
            .catch(() => ({ items: [] }))
            .then((wanted) => {
              noteAccess(id, wanted);
              return { ...list, wanted: steadyWanted(id, wanted.items || []) };
            })
      ),
    version,
    // Im Arbeitsspeicher (api.js, vorgeladen von warmPlaylists.js): die Zeilen stehen schon im ersten Zeichnen
    () => {
      const list = peekPlaylistSync(id);
      return list && { ...list, wanted: knownWanted(id) };
    }
  );
  if (data) last.current = { id, data };
  // Beim Neuladen nach einer Änderung bleibt die bisherige Liste stehen, statt kurz zu verschwinden
  const shown = data || (last.current?.id === id ? last.current.data : null);
  // Solange die Titel laden: das Mosaik, das die Bibliothek schon kennt
  const art = useMemo(() => (shown ? artOf(shown.Items) : knownArt(id) || []), [shown, id]);
  const tint = useTint(ownImage || art);
  // Leiste oben: am Handy, sobald der Titel unter ihr verschwindet (wie auf der Albumseite), am PC erst mit dem Kopf
  const [headRef, headPast] = useHeadPast();
  const [titleRef, titlePast] = useHeadPast();
  // Spalte „Wiedergaben“ (nur wenn eingeschaltet, trackView.jsx): gezählt wie die Statistik, wie auf Albumseiten.
  // Der Server nimmt höchstens 300 Titel; bei längeren Playlists bleiben die Zellen danach leer.
  const playlistColumns = useTrackView('playlist');
  const narrowPage = useNarrow();
  const past = narrowPage ? titlePast : headPast;
  const playsShown = playlistColumns.plays && !narrowPage;
  const playIds = playsShown && shown ? shown.Items.filter((item) => item.Type === 'Audio').slice(0, 300).map((item) => item.Id).join(',') : '';
  const heard = useHeardPlays(playIds);
  // Spalten „Hinzugefügt von“ und „Hinzugefügt am“
  const entries = usePlaylistEntries(id, (playlistColumns.by || playlistColumns.added) && !narrowPage, shown?.Items);
  const [query, setQuery] = useState('');
  // Sortierung: wechselt die Playlist, wird die gemerkte der neuen gelesen
  const [sortState, setSortState] = useState(() => readPlaylistSort(id));
  const sort = sortState.id === id ? sortState : readPlaylistSort(id);
  const chooseSort = (by) => {
    // Dieselbe Sortierung noch einmal: Richtung drehen
    const next = by === 'custom' ? { id, by, desc: false } : { id, by, desc: sort.by === by ? !sort.desc : false };
    setSortState(next);
    try {
      if (next.by === 'custom') localStorage.removeItem(playlistSortKey(id));
      else localStorage.setItem(playlistSortKey(id), JSON.stringify({ by: next.by, desc: next.desc }));
    } catch {
      // Ohne Speicher gilt die Wahl nur, bis die Seite schließt
    }
  };
  // Sortieren und Platzhalter einfügen kostet bei 5000 Titeln: nur neu, wenn sich Daten oder Sortierung ändern
  const view = useMemo(() => {
    if (!shown) return null;
    const rows = sortPlaylistRows(placeWishlist(shown.Items.filter((item) => item.Type === 'Audio'), shown.wanted), { by: sort.by, desc: sort.desc });
    const tracks = rows.filter((item) => !item.Missing);
    return { rows, tracks, missing: rows.length - tracks.length };
  }, [shown, sort.by, sort.desc]);
  const listItems = useMemo(() => (view ? (query ? view.rows.filter((item) => matchesQuery(item, query)) : view.rows) : null), [view, query]);
  if (!shown) return <PendingHead name={name} imageId={ownImage} art={art} tint={tint} error={error} />;
  // Angezeigte Reihenfolge: Abspielen (Knopf oben und ab einer Zeile) und Suche folgen ihr. Entfernen trifft den
  // Eintrag über item.PlaylistItemId und bleibt deshalb bei jeder Sortierung richtig; Umsortieren per Ziehen gibt es
  // in dieser Ansicht nicht.
  const { rows, tracks, missing } = view;
  const busyMissing = searching || Boolean(asking);
  // Smart Shuffle (smartShuffle.js): gemischt, nach je drei Titeln eine passende Empfehlung (smartSuggestions), die noch
  // nicht in der Playlist steht. Ohne Empfehlungen ist es schlichtes Mischen.
  const smartShuffle = async () => {
    const own = tracks.filter((item) => !item.local && !item.spotify).map(toTrack);
    if (!own.length) return;
    let suggestions = [];
    try {
      suggestions = (await smartSuggestions(id, tracks.map(toTrack), jf, askRelated(api))).map(toTrack);
    } catch {
      notice('Keine Empfehlungen erreichbar, nur gemischt', 2500);
    }
    playTracks(smartMix(own, suggestions), 0, { shuffle: false, from: fromPlaylist(id, name) });
  };
  // Sucht die fehlenden Titel noch einmal in der Bibliothek und ergänzt, was inzwischen da ist
  const retry = async () => {
    setProblem(null);
    setNote(null);
    setSearching(true);
    try {
      const find = matcher(await loadLibrary(true));
      const found = arrivals(shown.wanted, new Set(tracks.map((item) => item.Id)), find);
      const ids = found.ids;
      if (await addArrived(api, id, found)) {
        wantedStale.current += 1;
        playlistsChanged({ id });
      }
      setNote(ids.length ? (ids.length === 1 ? '1 Titel ist jetzt da und wurde ergänzt.' : `${ids.length} Titel sind jetzt da und wurden ergänzt.`) : 'Von den fehlenden Titeln ist noch keiner in der Bibliothek.');
    } catch (err) {
      setProblem(err.message);
    }
    setSearching(false);
  };
  // Alle fehlenden Titel bei Lidarr anfragen: Der Server findet je Titel das Album und fragt es an (requests.js);
  // dasselbe Album nur einmal. Was Lidarr lädt, kommt nach und nach; dann ergänzt "Fehlende erneut suchen".
  const requestMissing = async () => {
    setProblem(null);
    setNote(null);
    const list = shown.wanted.filter((entry) => !entry.id);
    const albums = new Set();
    let missed = 0;
    setAsking({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      try {
        const answer = await api('/requests/track', { method: 'POST', body: { artist: entry.artist, title: entry.title, album: entry.album || '' } });
        if (answer.ok) albums.add(answer.album);
        else missed += 1;
      } catch (err) {
        if (err.status === 409) {
          setProblem('Lidarr ist nicht eingerichtet. Verbinden geht unter Anfragen.');
          break;
        }
        missed += 1;
      }
      setAsking({ done: i + 1, total: list.length });
    }
    setAsking(null);
    const asked = albums.size === 1 ? '1 Album bei Lidarr angefragt' : `${albums.size} Alben bei Lidarr angefragt`;
    setNote(`${asked}${missed ? `, zu ${missed} Titeln kennt Lidarr kein Album` : ''}. Was geladen ist, holt „Fehlende erneut suchen“ in die Playlist.`);
  };
  const remove = async (item) => {
    setProblem(null);
    try {
      await api(`/music/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: [item.PlaylistItemId] } });
      playlistsChanged({ id });
      // Rückgängig legt den Titel wieder an, allerdings am Ende der Playlist
      noticeAction(`„${item.Name}“ entfernt`, 'Rückgängig', async () => {
        try {
          await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: [item.Id] } });
          playlistsChanged({ id });
        } catch (err) {
          notice(err.message);
        }
      });
    } catch (err) {
      setProblem(err.message);
    }
  };
  return (
    <>
      <DetailBar title={name} tint={tint} past={past} items={tracks} from={fromPlaylist(id, name)} />
      <header ref={headRef} className={rows.length ? 'detail tinted dd-head' : 'detail tinted dd-head bib-empty-head'} style={{ ...tintStyle(tint), ...ddStyle(tint, ownImage || art) }}>
        {ownImage ? <ZoomableCover id={ownImage} size={520} label={`Cover von ${name} groß anzeigen`} /> : art.length > 0 ? <ListArt ids={art} /> : <span className="mix-art list-art pm-art empty pm-art-head"><Icon name="musik" size={48} /></span>}
        <div>
          <h1 ref={titleRef} className={titleStep(name)}>{name}</h1>
          {description && <p className="pm-desc">{description}</p>}
          <p className="dd-meta">
            Playlist ·{' '}
            {people && (
              <>
                <PlaylistPeople data={people} onOpen={() => setShowPeople(true)} />
                {' · '}
              </>
            )}
            {tracks.length} Titel{tracks.length > 0 && ` · ${lengthText(tracks)}`}{missing > 0 && ` · ${missing} nicht vorhanden`}
          </p>
          <p className="detail-meta">
            {people ? (
              <>
                <PlaylistPeople data={people} onOpen={() => setShowPeople(true)} />
                {' · '}
              </>
            ) : (
              'Playlist · '
            )}
            {tracks.length} Titel{tracks.length > 0 && ` · ${lengthText(tracks)}`}{missing > 0 && ` · ${missing} nicht vorhanden`}
          </p>
          <PlayButtons
            items={tracks}
            from={fromPlaylist(id, name)}
            pin={{ type: 'playlist', id, name, imageId: ownImage || null, sub: `Playlist · ${tracks.length} Titel` }}
            download={{ type: 'playlist', id, name, imageId: ownImage || null, sub: `Playlist · ${tracks.length} Titel` }}
            libInMenu={narrowPage && mayEdit(id)}
            extra={
              !narrowPage && <>
                <button className="secondary pm-act" onClick={() => editPlaylist({ id, name, imageId: ownImage || null })} aria-label="Bearbeiten" title="Bearbeiten">
                  <Icon name="edit" size={16} /> <span className="btn-text">Bearbeiten</span>
                </button>
                <button className="secondary pm-act" onClick={() => addSongs({ id, name })} aria-label="Titel hinzufügen" title="Titel hinzufügen">
                  <Icon name="plus" size={16} /> <span className="btn-text">Titel hinzufügen</span>
                </button>
                <TrackViewMenu kind="playlist" />
              </>
            }
            // Am Handy stehen in der Reihe nur Herunterladen, Menü, Zufall und Abspielen (wie bei Spotify); der Rest ist im Menü
            top={
              narrowPage && (
                <>
                  <button role="menuitem" onClick={() => addSongs({ id, name })}>Titel hinzufügen</button>
                  <button role="menuitem" onClick={() => editPlaylist({ id, name, imageId: ownImage || null })}>Bearbeiten</button>
                </>
              )
            }
            more={
              <>
                {narrowPage && missing > 0 && !busyMissing && (
                  <>
                    <button role="menuitem" onClick={requestMissing}>Fehlende anfragen</button>
                    {mayEdit(id) && <button role="menuitem" onClick={retry}>Fehlende suchen</button>}
                  </>
                )}
                {tracks.length > 0 && <button role="menuitem" onClick={smartShuffle}>Smart Shuffle</button>}
                {folders && <button role="menuitem" onClick={() => moveToFolderDialog({ id, name })}>In Ordner verschieben …</button>}
                <ShareItem target={{ type: 'playlist', id, name }} />
                <button role="menuitem" onClick={() => setEditing('rename')}>Playlist umbenennen</button>
                <button role="menuitem" onClick={() => setEditing('delete')}>Playlist löschen</button>
              </>
            }
          />
          {showPeople && people && <SharedWith data={people} total={tracks.length} name={name} playlistId={id} onClose={() => setShowPeople(false)} />}
          {editing && (
            <PlaylistEdit
              id={id}
              name={name}
              mode={editing}
              onClose={() => setEditing(null)}
              onRenamed={(next) => {
                setName(next);
                setEditing(null);
              }}
              onDeleted={() => {
                setEditing(null);
                window.history.back();
              }}
            />
          )}
          {/* Knopfreihe wie bei Spotify (Hinzufügen, Mixen …), hier mit den Aktionen der Playlist */}
          <div className="chip-actions">
            {/* Am Handy nur, solange etwas läuft (Fortschritt); gestartet wird es dort im Menü */}
            {missing > 0 && (!narrowPage || busyMissing) && (
              <>
                {(!narrowPage || asking) && <button className="chip-action" onClick={requestMissing} disabled={searching || Boolean(asking)}>
                  <Icon name="rdt" size={16} /> {asking ? `Frage an … ${asking.done}/${asking.total}` : 'Fehlende anfragen'}
                </button>}
                {mayEdit(id) && (!narrowPage || searching) && (
                  <button className="chip-action" onClick={retry} disabled={searching || Boolean(asking)}>
                    <Icon name="search" size={16} /> {searching ? 'Suche …' : 'Fehlende suchen'}
                  </button>
                )}
              </>
            )}
          </div>
          {rows.length > 1 && (
            <div className="chip-actions bib-tools">
              {rows.length > 8 && <ListFilter query={query} onQuery={setQuery} />}
              <SortMenu sort={sort} onSort={chooseSort}>
                {sort.by !== 'custom' && !narrowPage && (
                  <button className="ghost pl-sort-dir" onClick={() => chooseSort(sort.by)} aria-label={sort.desc ? 'Absteigend, Richtung ändern' : 'Aufsteigend, Richtung ändern'} title="Richtung ändern">
                    <Icon name={sort.desc ? 'chevron-down' : 'chevron-up'} size={16} />
                  </button>
                )}
              </SortMenu>
            </div>
          )}
          {note && <p className="dim playlist-note" role="status">{note}</p>}
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      </header>
      {rows.length === 0 ? (
        <div className="pm-empty">
          <h2>Noch keine Titel</h2>
          <p>Such dir welche aus oder nimm im Menü eines Titels „Zur Playlist hinzufügen“.</p>
          <button className="primary pm-round pm-empty-btn" onClick={() => addSongs({ id, name })}>
            <Icon name="plus" size={20} /> Titel hinzufügen
          </button>
        </div>
      ) : (
        <ListFade k={`${sort.by}|${sort.desc}`}>
          <TrackList items={listItems} showAlbum table view="playlist" plays={heard} entries={entries} onRemove={remove} from={fromPlaylist(id, name)} />
          {query && !listItems.length && <NoHits query={query} />}
        </ListFade>
      )}
      {tracks.length > 0 && !query && <PlaylistSuggestions key={id} id={id} name={name} have={tracks} />}
    </>
  );
}

function PlaylistSuggestions({ id, name, have }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(() => new Set());
  const recent = useRef([]);
  const playlist = useRef(have);
  const added = useRef([]);
  playlist.current = have;
  useEffect(() => {
    const stillMissing = newPlaylistTracks(have);
    added.current = added.current.filter(stillMissing);
  }, [have]);

  const load = useCallback(async (isCurrent = () => true) => {
    setBusy(true);
    setFailed(false);
    try {
      const candidates = await playlistCandidates(playlist.current, jf);
      if (!isCurrent()) return;
      const picks = pickPlaylistTracks(candidates, [...playlist.current, ...added.current], { recent: recent.current });
      recent.current = [...recent.current.slice(-2), picks];
      setRows(picks);
    } catch {
      if (!isCurrent()) return;
      setFailed(true);
      setRows((now) => now || []);
    }
    setBusy(false);
  }, []);
  useEffect(() => {
    let active = true;
    load(() => active);
    return () => { active = false; };
  }, [load]);

  const add = async (item) => {
    if (adding.has(item.Id)) return;
    tap();
    setAdding((now) => new Set(now).add(item.Id));
    try {
      await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: [item.Id] } });
      added.current.push(item);
      setRows((now) => now.filter((row) => row.Id !== item.Id));
      notice(`„${item.Name}“ hinzugefügt`);
      playlistsChanged({ id });
    } catch (err) {
      notice(err.message);
    }
    setAdding((now) => {
      const next = new Set(now);
      next.delete(item.Id);
      return next;
    });
  };

  // Erst mit den Empfehlungen: Der Vergleich geht über die ganze Playlist und hielt sonst schon das Öffnen auf
  const loaded = Boolean(rows);
  const isNew = useMemo(() => (loaded ? newPlaylistTracks(have) : null), [loaded, have]);
  const shown = rows?.filter(isNew);
  // Antippen spielt den Titel wie bei Spotify; danach laufen die übrigen Empfehlungen weiter
  const player = usePlayerActions();
  const { trackId } = useNow();
  const play = (item) => {
    tap();
    const queue = shown.map(toTrack);
    player.playTracks(queue, shown.indexOf(item), { from: fromPlaylist(id, name) });
  };
  return (
    <section className="pm-sug" aria-label="Empfohlene Titel">
      <div className="pm-sug-head">
        <h2>Empfohlene Titel</h2>
        <button className="ghost pm-round" onClick={() => load()} disabled={busy || adding.size > 0}>
          Aktualisieren
        </button>
      </div>
      {failed && <p className="widget-note" role="status">Empfehlungen konnten gerade nicht geladen werden.</p>}
      {(!rows || (busy && !shown.length)) ? (
        <Status />
      ) : !shown.length ? (
        !failed && <p className="widget-note">Keine passenden Titel gefunden.</p>
      ) : (
        <ul className={busy ? 'pm-sug-list busy' : 'pm-sug-list'}>
          {shown.map((item) => {
            const track = toTrack(item);
            return (
              <li key={item.Id} className={trackId === item.Id ? 'now' : undefined}>
                <button className="pm-sug-play" onClick={() => play(item)} aria-label={`${item.Name} abspielen`} aria-current={trackId === item.Id || undefined}>
                  <Cover id={track.imageId} size={96} />
                  <span className="pm-sug-text">
                    <strong>{item.Name}</strong>
                    <small>{[track.artist, track.album].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
                <button className="pm-add" onClick={() => add(item)} disabled={busy || adding.has(item.Id)} aria-label={`${item.Name} zur Playlist hinzufügen`} title="Hinzufügen">
                  <Icon name="plus" size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
