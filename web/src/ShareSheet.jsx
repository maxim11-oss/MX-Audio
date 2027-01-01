import { useEffect, useState } from 'react';
import { jf } from './api.js';
import { Cover } from './Cover.jsx';
import { Icon } from './icons.jsx';
import { PlaylistArt } from './playlistArt.jsx';
import { createShare, sendPlaylist, sendTrack, socialErrorText, useFriends, useSocialAvailable, watchLists } from './social.js';
import { notice } from './toast.js';
import { initial } from './util.js';
import { useUserImage } from './MyAvatar.jsx';
import { Switch } from './settings/parts.jsx';
import { loadLinks, resetLinks, useLinks } from './links.js';
import { ShareLinkRow } from './ShareLink.jsx';

// „Mit Freund teilen“: ein Titel geht als Karte in den Chat, eine Playlist wird live freigegeben (Lesezugriff über
// die Jellyfin-Freigabe, mit „Darf mitbearbeiten“ auch Schreibzugriff) und als Karte in den Chat gelegt. Die Menüs rufen shareWithFriend(target) auf; Music.jsx
// trägt <ShareSheet Frame={…} /> ein (Frame: das Sheet am Handy, der Dialog am PC wie bei „Zur Playlist hinzufügen“).
// „Link teilen“ (ShareLink.jsx) legt einen öffentlichen Link an, wenn der Dienst das kann; Alben gibt es nur als Link.
// target: { type: 'track' | 'album' | 'playlist', id, name, sub? }

export const shareWithFriend = (target) => window.dispatchEvent(new CustomEvent('app:share', { detail: target }));

// Ein anderes Konto: sein Bild, ohne Bild der Anfangsbuchstabe
export function Avatar({ id, name }) {
  const src = useUserImage(id);
  return (
    <span className="avatar" aria-hidden="true">
      {src ? <img src={src} alt="" draggable="false" /> : initial(name)}
    </span>
  );
}

// Der Eintrag in den Menüs von Titeln und Playlists; ohne Dienst gibt es ihn nicht
export function ShareItem({ target }) {
  const available = useSocialAvailable();
  const { supported } = useLinks();
  if (available !== true || (target.type === 'album' && !supported)) return null;
  return (
    <button role="menuitem" onClick={() => shareWithFriend(target)}>
      {supported ? 'Teilen …' : 'Mit Freund teilen …'}
    </button>
  );
}

export async function shareTo(friend, target) {
  if (target.type === 'track') return sendTrack(friend.id, target.id);
  // Nur ausdrücklich „mitbearbeiten“ wird gesendet: Erneutes Teilen ohne Haken stuft niemanden herunter
  const share = await createShare(target.id, friend.id, target.canEdit ? true : undefined);
  if (!share?.id) throw new Error('keine Freigabe');
  return sendPlaylist(friend.id, share.id);
}

// Verständliche Texte für die Fälle, die beim Teilen vorkommen (409: der Freund hat schon Zugriff, 404: nicht deine Playlist)
export function shareErrorText(err, target, friend) {
  if (target.type === 'playlist' && err?.status === 409) {
    return `${friend.name} hat auf diese Playlist schon Zugriff, zum Beispiel direkt in Jellyfin eingerichtet. Nimm ihn dort zuerst weg, wenn du sie über MX Audio teilen willst.`;
  }
  if (target.type === 'playlist' && err?.status === 404) return 'Du kannst nur Playlists teilen, die dir gehören, und nur mit Freunden.';
  if (err?.status === 429) return `Du hast gerade viel geteilt. Versuch es in ${err.retryAfter || 30} s noch einmal.`;
  if (err?.status === 400 && target.type === 'track') return 'Dieser Titel ist auf dem Server nicht zu finden.';
  return socialErrorText(err);
}

export default function ShareSheet({ Frame }) {
  const [target, setTarget] = useState(null);
  const available = useSocialAvailable();
  // Kann der Dienst Links? Das Blatt steht immer in der Seite, so wissen es die Menüs beim Öffnen schon
  useEffect(() => {
    if (available === true) loadLinks();
    else resetLinks();
  }, [available]);
  useEffect(() => {
    const on = (e) => e.detail?.id && setTarget({ ...e.detail, key: Date.now() });
    window.addEventListener('app:share', on);
    return () => window.removeEventListener('app:share', on);
  }, []);
  if (!target || available !== true) return null;
  return <Body key={target.key} target={target} Frame={Frame} onClose={() => setTarget(null)} />;
}

// Was geteilt wird, mit Bild: Die Menüs geben nur Kennung und Namen mit, Cover und Künstler kommen von Jellyfin
function Shared({ target }) {
  const [item, setItem] = useState(null);
  const playlist = target.type === 'playlist';
  useEffect(() => {
    if (playlist) return undefined;
    let alive = true;
    jf('Items', { ids: target.id })
      .then((data) => alive && setItem(data.Items?.[0] || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [target.id, playlist]);
  const sub = playlist ? 'Playlist' : target.sub || item?.Artists?.join(', ') || item?.AlbumArtist || (target.type === 'album' ? 'Album' : 'Titel');
  return (
    <div className="soc-shared">
      {playlist ? <PlaylistArt id={target.id} imageId={null} size={240} /> : <Cover id={item?.AlbumPrimaryImageTag ? item.AlbumId : item?.ImageTags?.Primary ? item.Id : null} size={240} />}
      <span>
        <strong>{target.name}</strong>
        <small>{sub}</small>
      </span>
    </div>
  );
}

function Body({ target, Frame, onClose }) {
  const { friends, loaded } = useFriends();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => watchLists(), []);
  const playlist = target.type === 'playlist';
  const { supported } = useLinks();
  const forFriends = target.type !== 'album';
  const title = supported ? 'Teilen' : 'Mit Freund teilen';
  // Gemeinsame Playlist: Der Freund darf Titel hinzufügen und entfernen (wie „Mitwirkende“ bei Spotify)
  const [canEdit, setCanEdit] = useState(Boolean(target.canEdit));

  const share = async (friend, close) => {
    setBusy(friend.id);
    setError(null);
    try {
      await shareTo(friend, playlist ? { ...target, canEdit } : target);
      notice(playlist ? (canEdit ? `${friend.name} kann jetzt mitbearbeiten` : `Playlist mit ${friend.name} geteilt`) : `An ${friend.name} gesendet`, 2200);
      close();
    } catch (err) {
      setError(shareErrorText(err, target, friend));
      setBusy(null);
    }
  };

  return (
    <Frame label={title} onClose={onClose}>
      {(close) => (
        <div className="pm-pick soc-share">
          <header className="pm-pick-head">
            <h2>{title}</h2>
          </header>
          <Shared target={target} />
          {supported && <ShareLinkRow target={target} onDone={close} />}
          {supported && forFriends && <h3 className="share-sub">Mit Freund teilen</h3>}
          {playlist && (
            <label className="soc-collab">
              <span>
                <strong>Darf mitbearbeiten</strong>
                <small>Titel hinzufügen und entfernen</small>
              </span>
              <Switch checked={canEdit} onChange={setCanEdit} label="Darf mitbearbeiten" />
            </label>
          )}
          {playlist && (
            <p className="soc-note">{canEdit ? 'Änderungen sehen alle sofort. Rollen änderst du im Playlistkopf unter „Geteilt mit“.' : 'Änderungen sieht dein Freund sofort. Beenden kannst du die Freigabe jederzeit im Chat.'}</p>
          )}
          {forFriends && <div className="pm-pick-list">
            {error && (
              <p className="error soc-error" role="alert">
                {error}
              </p>
            )}
            {!loaded && (
              <div className="soc-skeleton" role="status" aria-label="Freunde werden geladen">
                <span />
                <span />
              </div>
            )}
            {loaded && !friends.length && <p className="widget-note">Du hast noch keine Freunde. Such unter „Freunde“ nach einem Konto und schick eine Anfrage.</p>}
            {friends.length > 0 && (
              <ul>
                {friends.map((friend) => (
                  <li key={friend.id}>
                    <button className="pm-pick-row" onClick={() => share(friend, close)} disabled={busy !== null}>
                      <Avatar id={friend.id} name={friend.name} />
                      <span className="pm-pick-text">
                        <strong>{friend.name}</strong>
                        {busy === friend.id && <small>Wird gesendet …</small>}
                      </span>
                      <span className="soc-send" aria-hidden="true">
                        <Icon name="send" size={18} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>}
        </div>
      )}
    </Frame>
  );
}

// Eine Auswahl aus der eigenen Bibliothek, für „Anhängen“ im Chat und den Lieblingssong im Profil.
// kind: 'track' (Suche ab 2 Zeichen) oder 'playlist' (alle Playlists). onPick(item) bekommt den Jellyfin-Eintrag.
export function ItemPicker({ kind, onPick, disabled }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ items: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const q = query.trim();
  const wait = kind === 'track' && q.length < 2;
  const label = kind === 'track' ? 'Titel suchen' : 'Playlists filtern';

  useEffect(() => {
    if (wait) {
      setState({ items: null, error: null });
      return undefined;
    }
    let alive = true;
    setState((now) => (now.error ? { items: null, error: null } : now));
    const timer = setTimeout(
      () => {
        const request = kind === 'track' ? jf('Items', { includeItemTypes: 'Audio', recursive: true, searchTerm: q, limit: 8, fields: 'AlbumPrimaryImageTag' }) : jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' });
        request
          .then((data) => alive && setState({ items: data.Items || [], error: null }))
          .catch(() => alive && setState({ items: null, error: kind === 'track' ? 'Die Suche hat nicht geklappt.' : 'Die Playlists konnten nicht geladen werden.' }));
      },
      kind === 'track' ? 250 : 0
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, q, wait, attempt]);

  const shown = kind === 'playlist' && q ? state.items?.filter((item) => item.Name.toLowerCase().includes(q.toLowerCase())) : state.items;
  return (
    <div className="soc-pick">
      <label className="search soc-pick-search">
        <Icon name="search" size={18} />
        <input className="bare" type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={label} aria-label={label} />
      </label>
      <div className="soc-pick-list">
        {state.error && (
          <div className="soc-pick-error">
            <p className="error" role="alert">
              {state.error}
            </p>
            <button type="button" className="secondary soc-small" onClick={() => setAttempt((n) => n + 1)}>
              Erneut versuchen
            </button>
          </div>
        )}
        {wait && <p className="widget-note">Gib mindestens zwei Zeichen ein.</p>}
        {!wait && !state.items && !state.error && <p className="widget-note" role="status">{kind === 'track' ? 'Sucht …' : 'Playlists werden geladen …'}</p>}
        {shown && !shown.length && <p className="widget-note">{kind === 'track' ? `Kein Titel mit „${q}“.` : 'Keine Playlist gefunden.'}</p>}
        {shown?.length > 0 && (
          <ul>
            {shown.map((item) => (
              <li key={item.Id}>
                <button type="button" className="soc-pick-row" onClick={() => onPick(item)} disabled={disabled}>
                  {kind === 'track' ? <Cover id={item.AlbumPrimaryImageTag ? item.AlbumId : item.ImageTags?.Primary ? item.Id : null} size={96} /> : <PlaylistArt id={item.Id} imageId={item.ImageTags?.Primary ? item.Id : null} size={96} />}
                  <span className="soc-pick-text">
                    <strong>{item.Name}</strong>
                    {kind === 'track' && <small>{item.Artists?.join(', ') || item.AlbumArtist || ''}</small>}
                    {kind === 'playlist' && item.ChildCount != null && <small>{item.ChildCount} Titel</small>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
