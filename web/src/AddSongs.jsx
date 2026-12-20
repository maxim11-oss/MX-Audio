import { useEffect, useRef, useState } from 'react';
import { api, jf } from './api.js';
import { Cover } from './Cover.jsx';
import { tap } from './haptics.js';
import { Icon } from './icons.jsx';
import { loadPlaylist } from './offline.js';
import { toTrack } from './player.jsx';
import { pickPlaylistTracks, playlistCandidates } from './recommendations.js';
import { rovingKeys } from './rovingKeys.js';
import { noteAdded } from './social.js';
import { notice } from './toast.js';

// "Zu dieser Playlist hinzufügen": geöffnet über app:playlist-add-songs mit detail { id, name }.
// Bewusst kein showModal: Das hier ist ein nicht-modales <dialog>, damit der Hinweis (toast.js, hängt am body)
// über der Ansicht sichtbar bleibt; die Zurück-Taste der Android-App schließt es trotzdem (dialog[open]).
// Entscheidung zum Haken: Ein in dieser Sitzung hinzugefügter Titel lässt sich per Antippen wieder entfernen
// (die Eintrags-Kennung wird dann frisch aus der Playlist gesucht). Titel, die schon vorher drin waren, zeigen
// einen Haken und sind nicht antippbar, damit nichts versehentlich verschwindet.

const AUDIO = { includeItemTypes: 'Audio', recursive: true };

export default function AddSongs() {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    const open = (e) => e.detail?.id && setTarget({ id: e.detail.id, name: e.detail.name || '' });
    window.addEventListener('app:playlist-add-songs', open);
    return () => window.removeEventListener('app:playlist-add-songs', open);
  }, []);
  if (!target) return null;
  return <Picker key={target.id} {...target} onClose={() => setTarget(null)} />;
}

function Picker({ id, name, onClose }) {
  const [tab, setTab] = useState('mix');
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const [lists, setLists] = useState({ mix: null, recent: null, search: null });
  const [error, setError] = useState('');
  const [inList, setInList] = useState(() => new Set());
  const [added, setAdded] = useState(() => new Set());
  const [busy, setBusy] = useState(() => new Set());
  const dialog = useRef(null);
  const changed = useRef(false);
  const input = useRef(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el.open) el.show();
    input.current?.focus({ preventScroll: true });
    return () => el.close();
  }, []);

  const close = () => {
    if (changed.current) window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail: { id } }));
    onClose();
  };

  // Was schon in der Playlist ist, dann Empfehlungen und Zuletzt gehört
  useEffect(() => {
    let alive = true;
    const set = (key, items) => alive && setLists((old) => ({ ...old, [key]: items }));
    loadPlaylist(id)
      .then(async (list) => {
        const entries = (list?.Items || []).filter((entry) => entry.Type === 'Audio');
        const have = new Set(entries.map((entry) => entry.Id));
        if (alive) setInList(have);
        const recent = jf('Items', { ...AUDIO, filters: 'IsPlayed', sortBy: 'DatePlayed', sortOrder: 'Descending', limit: 50 })
          .then((data) => data.Items || [], () => []);
        recent.then((rows) => set('recent', rows));
        if (entries.length) {
          try {
            const candidates = await playlistCandidates(entries, jf);
            set('mix', pickPlaylistTracks(candidates, entries, { limit: 50 }));
          } catch (err) {
            if (alive) setError(err.message || 'Die Empfehlungen konnten nicht geladen werden.');
            set('mix', []);
          }
        } else {
          // Eine leere Playlist hat noch keinen Stil. Zuletzt Gehörtes geht vor Favoriten.
          const rows = await recent;
          if (rows.length) return set('mix', rows);
          const favorites = await jf('Items', { ...AUDIO, isFavorite: true, sortBy: 'Random', limit: 50 }).catch(() => ({ Items: [] }));
          set('mix', favorites.Items || []);
        }
      })
      .catch((err) => {
        if (!alive) return;
        setError(err.message || 'Das Laden hat nicht geklappt.');
        set('mix', []);
        set('recent', []);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  // Suche: ab zwei Zeichen, nach 250 ms Ruhe
  useEffect(() => {
    const text = term.trim();
    if (text.length < 2) {
      setQuery('');
      return undefined;
    }
    const timer = setTimeout(() => setQuery(text), 250);
    return () => clearTimeout(timer);
  }, [term]);
  useEffect(() => {
    if (!query) {
      setLists((old) => ({ ...old, search: null }));
      return undefined;
    }
    let alive = true;
    setLists((old) => ({ ...old, search: undefined }));
    jf('Items', { ...AUDIO, searchTerm: query, limit: 40 })
      .then((found) => alive && setLists((old) => ({ ...old, search: found.Items || [] })))
      .catch((err) => {
        if (!alive) return;
        setError(err.message || 'Die Suche hat nicht geklappt.');
        setLists((old) => ({ ...old, search: [] }));
      });
    return () => {
      alive = false;
    };
  }, [query]);

  const flag = (setter, key, on) =>
    setter((old) => {
      const next = new Set(old);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const toggle = async (item) => {
    if (busy.has(item.Id) || inList.has(item.Id)) return;
    const adding = !added.has(item.Id);
    tap(10);
    setError('');
    flag(setBusy, item.Id, true);
    try {
      if (adding) {
        await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: [item.Id] } });
        noteAdded(id, 1);
        changed.current = true;
        flag(setAdded, item.Id, true);
        notice(`Zu „${name}“ hinzugefügt`);
      } else {
        // Jüngsten Eintrag dieses Titels suchen, das ist der gerade hinzugefügte
        const list = await loadPlaylist(id);
        const entry = (list?.Items || []).filter((e) => e.Id === item.Id && e.PlaylistItemId).pop();
        if (!entry) throw new Error('Der Titel ist in der Playlist nicht mehr zu finden.');
        await api(`/music/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: [entry.PlaylistItemId] } });
        flag(setAdded, item.Id, false);
        notice(`Aus „${name}“ entfernt`);
      }
    } catch (err) {
      setError(err.message || 'Das hat nicht geklappt.');
    }
    flag(setBusy, item.Id, false);
  };

  const searching = term.trim().length >= 2;
  const items = searching ? lists.search : tab === 'mix' ? lists.mix : lists.recent;
  const loading = items === null || items === undefined;

  return (
    <>
      <div className="pl-scrim" onClick={close} />
      <dialog
        ref={dialog}
        className="pl-sheet pl-add pl-float"
        aria-label="Zu dieser Playlist hinzufügen"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <header className="pl-bar pl-bar-search">
          <button className="pl-back" onClick={close} aria-label="Zurück">
            <Icon name="back" size={22} />
          </button>
          <label className="pl-search">
            <Icon name="search" size={18} />
            <input ref={input} className="bare" type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Suchen" aria-label="Suchen" enterKeyHint="search" />
          </label>
        </header>
        <div className="pl-add-head">
          <h2>Zu „{name}“ hinzufügen</h2>
          {!searching && (
            <div className="pl-chips" role="tablist" aria-label="Vorschläge" onKeyDown={rovingKeys}>
              <button role="tab" aria-selected={tab === 'mix'} tabIndex={tab === 'mix' ? 0 : -1} className={tab === 'mix' ? 'on' : ''} onClick={() => setTab('mix')}>
                Empfohlen
              </button>
              <button role="tab" aria-selected={tab === 'recent'} tabIndex={tab === 'recent' ? 0 : -1} className={tab === 'recent' ? 'on' : ''} onClick={() => setTab('recent')}>
                Zuletzt gehört
              </button>
            </div>
          )}
        </div>
        <div className="pl-body">
          {error && <p className="error" role="alert">{error}</p>}
          {loading ? (
            <p className="dim pl-hint">Lädt …</p>
          ) : !items.length ? (
            <p className="dim pl-hint">{searching ? 'Nichts gefunden. Prüf die Schreibweise.' : 'Hier gibt es noch nichts. Such oben nach einem Titel.'}</p>
          ) : (
            <ul className="pl-songs">
              {items.map((item) => {
                const track = toTrack(item);
                const checked = added.has(item.Id) || inList.has(item.Id);
                return (
                  <li key={item.Id}>
                    <span className="pl-thumb">
                      <Cover id={track.imageId} size={96} />
                    </span>
                    <span className="pl-meta">
                      <strong>{track.name}</strong>
                      <small>{track.artist}</small>
                    </span>
                    <button
                      className={checked ? 'pl-plus on' : 'pl-plus'}
                      aria-label={checked ? `${track.name} ist in der Playlist` : `${track.name} hinzufügen`}
                      aria-pressed={checked}
                      disabled={busy.has(item.Id) || inList.has(item.Id)}
                      onClick={() => toggle(item)}
                    >
                      <Icon name={checked ? 'check' : 'plus'} size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </dialog>
    </>
  );
}
