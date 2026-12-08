// Fenster zum Anlegen, Wählen und Teilen von Playlists
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, jf } from '../../api.js';
import Dialog from '../../Dialog.jsx';
import { useNarrow } from '../../narrow.js';
import { AddToPlaylistHost, openAddToPlaylist } from '../../AddToPlaylist.jsx';
import { slideOut } from '../../swipe.js';
import { tap } from '../../haptics.js';
import { notice } from '../../toast.js';
import { playlistsChanged, rememberPlaylists } from '../../playlistArt.jsx';
import { addToLibrary } from '../../library.js';

// Öffnen von außen: neue Playlist anlegen (ids: Titel, die gleich hineinkommen), Playlist bearbeiten, Titel hinzufügen
export const newPlaylist = (ids) => window.dispatchEvent(new CustomEvent('app:playlist-new', { detail: ids?.length ? { ids } : null }));
export const editPlaylist = (detail) => window.dispatchEvent(new CustomEvent('app:playlist-edit', { detail }));
export const addSongs = (detail) => window.dispatchEvent(new CustomEvent('app:playlist-add-songs', { detail }));

// Rahmen für Erstellen und Auswählen: am Handy ein Bottom-Sheet von unten (full: fast Vollbild), am PC ein Dialog.
// children bekommt die Funktion zum Schließen (am Handy gleitet das Sheet erst hinaus).
export function PlaylistSheet({ label, onClose, full = false, children }) {
  const narrow = useNarrow();
  const sheet = useRef(null);
  const going = useRef(false);
  const leave = useRef(onClose);
  leave.current = onClose;
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => {
    if (going.current) return;
    going.current = true;
    if (!narrow) {
      leave.current();
      return;
    }
    setClosing(true);
    slideOut(sheet.current, () => leave.current());
  }, [narrow]);
  if (!narrow) {
    return (
      <Dialog className="picker pm-picker" label={label} onClose={close} closeOnBackdrop>
        <div className="picker-body">{children(close)}</div>
      </Dialog>
    );
  }
  return (
    <Dialog className={['sheet-host pm-sheet-host', closing && 'closing'].filter(Boolean).join(' ')} label={label} onClose={close} closeOnBackdrop>
      <div className={full ? 'sheet pm-sheet full' : 'sheet pm-sheet'} ref={sheet}>
        <span className="sheet-grip" aria-hidden="true" />
        {children(close)}
      </div>
    </Dialog>
  );
}

// "Neue Playlist" wie bei Spotify: großes Namensfeld mit Vorschlag, "Erstellen" legt an und geht hinein
export function PlaylistCreate({ open }) {
  const [request, setRequest] = useState(null);
  useEffect(() => {
    const onNew = (e) => setRequest({ ids: e.detail?.ids || [], key: Date.now() });
    window.addEventListener('app:playlist-new', onNew);
    return () => window.removeEventListener('app:playlist-new', onNew);
  }, []);
  if (!request) return null;
  return <CreateForm key={request.key} ids={request.ids} open={open} onClose={() => setRequest(null)} />;
}

function CreateForm({ ids, open, onClose }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const typed = useRef(false);

  // Vorschlag "Meine Playlist #N", N = Anzahl der Playlists + 1
  useEffect(() => {
    let alive = true;
    const suggest = (n) => alive && !typed.current && setName(`Meine Playlist #${n}`);
    jf('Items', { includeItemTypes: 'Playlist', recursive: true, limit: 1 })
      .then((data) => suggest((data.TotalRecordCount ?? 0) + 1))
      .catch(() => suggest(1));
    return () => {
      alive = false;
    };
  }, []);
  // Der Vorschlag steht markiert da: Lostippen ersetzt ihn
  useEffect(() => {
    if (name && !typed.current) input.current?.select();
  }, [name]);

  const submit = async (e, close) => {
    e.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await api('/music/playlists', { method: 'POST', body: ids.length ? { name: value, ids } : { name: value } });
      const title = made.name || value;
      tap();
      // Selbst angelegte Playlists stehen gleich in der Bibliothek
      addToLibrary({ type: 'playlist', id: made.id });
      playlistsChanged({ id: made.id, name: title });
      close();
      if (ids.length) {
        rememberPlaylists([made.id]);
        notice(`Zu „${title}“ hinzugefügt`);
      } else {
        // Direkt in die leere Playlist, dort gleich "Titel hinzufügen"
        open({ type: 'playlist', id: made.id, name: title });
        setTimeout(() => addSongs({ id: made.id, name: title }), 150);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <PlaylistSheet label="Neue Playlist" onClose={onClose}>
      {(close) => (
        <form className="pm-create" onSubmit={(e) => submit(e, close)}>
          <h2>Gib deiner Playlist einen Namen</h2>
          <input
            ref={input}
            className="pm-create-name"
            value={name}
            onChange={(e) => {
              typed.current = true;
              setName(e.target.value);
            }}
            maxLength={80}
            placeholder="Name der Playlist"
            aria-label="Name der Playlist"
            autoFocus
            required
          />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="pm-create-actions">
            <button type="button" className="ghost pm-round" onClick={close}>
              Abbrechen
            </button>
            <button className="primary pm-round" disabled={busy || !name.trim()}>
              {busy ? 'Wird erstellt …' : 'Erstellen'}
            </button>
          </div>
        </form>
      )}
    </PlaylistSheet>
  );
}

// "Zur Playlist hinzufügen" wie bei Spotify (AddToPlaylist.jsx). Das Ereignis bleibt, weil auch der große Player es auslöst.
export function PlaylistPicker() {
  useEffect(() => {
    const onOpen = (e) => e.detail?.length && openAddToPlaylist(e.detail);
    window.addEventListener('app:add-to-playlist', onOpen);
    return () => window.removeEventListener('app:add-to-playlist', onOpen);
  }, []);
  return <AddToPlaylistHost />;
}
