import { useEffect, useMemo, useState } from 'react';
import { jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { ago } from '../format.js';
import { Icon } from '../icons.jsx';
import { PlaylistArt } from '../playlistArt.jsx';
import { usePlayerActions } from '../player.jsx';
import { Avatar, ItemPicker } from '../ShareSheet.jsx';
import { blockUser, loadProfile, removeFriend, saveMe, socialErrorText, useMyProfile, useProfile } from '../social.js';
import { notice } from '../toast.js';
import { playTrackById } from './Chat.jsx';

// Das Profil: Name, Bio, Lieblingssong, Playlists, „Hört gerade“ und „Zuletzt gehört“. Das eigene Profil lässt sich
// bearbeiten; bei Freunden gibt es Nachricht, Freund entfernen und Blockieren (die beiden mit Bestätigung).

// Jellyfins Zeitstempel kommen ohne Zone (UTC)
const when = (at) => {
  const text = String(at || '');
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
};
const since = (at) => new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

export default function Profile({ id, single, onBack, onMessage, onGone, open }) {
  const state = useProfile(id);
  const me = useMyProfile();
  const player = usePlayerActions();
  const isMe = me.profile?.id === id;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(null); // 'remove' | 'block'
  useEffect(() => {
    loadProfile(id).catch(() => {});
  }, [id]);

  const profile = state?.profile;
  const pinned = profile?.pinnedPlaylistIds;
  // Lieblingssong und angeheftete Playlists nachschlagen: Playlists sieht man nur, wenn sie mit einem geteilt sind
  const wanted = useMemo(() => [profile?.favoriteTrackId, ...(pinned || [])].filter(Boolean).join(','), [profile?.favoriteTrackId, pinned]);
  const [items, setItems] = useState({});
  useEffect(() => {
    if (!wanted) {
      setItems({});
      return undefined;
    }
    let alive = true;
    jf('Items', { ids: wanted })
      .then((data) => alive && setItems(Object.fromEntries((data.Items || []).map((item) => [item.Id, item]))))
      .catch(() => alive && setItems({}));
    return () => {
      alive = false;
    };
  }, [wanted]);

  const head = (
    <header className="prof-top">
      {single && (
        <button className="icon-btn" onClick={onBack} aria-label="Zurück" title="Zurück">
          <Icon name="back" size={22} />
        </button>
      )}
      {!single && onBack && (
        <button className="ghost prof-back" onClick={onBack}>
          <Icon name="back" size={16} /> Zum Chat
        </button>
      )}
    </header>
  );

  if (!profile) {
    return (
      <section className="prof" aria-label="Profil">
        {head}
        <p className={state?.error ? 'error soc-error soc-pad' : 'widget-note soc-pad'} role={state?.error ? 'alert' : undefined}>
          {state?.gone ? 'Dieses Profil gibt es nicht oder ist für dich nicht sichtbar.' : state?.error || 'Lädt …'}
        </p>
      </section>
    );
  }

  const favorite = items[profile.favoriteTrackId];
  const playlists = (pinned || []).map((pid) => items[pid]).filter(Boolean);
  const recent = state.recent || [];
  const first = profile.name;
  const now = profile.now;

  const confirm = async () => {
    const kind = asking;
    setAsking(null);
    try {
      if (kind === 'remove') {
        await removeFriend(id);
        notice(`${first} ist nicht mehr dein Freund`, 2200);
      } else {
        await blockUser(id);
        notice(`${first} ist blockiert`, 2200);
      }
      onGone();
    } catch (err) {
      notice(socialErrorText(err));
    }
  };

  return (
    <section className="prof" aria-label={`Profil von ${first}`}>
      {head}
      <div className="prof-body">
        <div className="prof-id">
          <Avatar name={first} />
          <div>
            <h2>{first}</h2>
            <p className="dim">{isMe ? 'Das bist du' : profile.since ? `Freunde seit ${since(profile.since)}` : 'Freund'}</p>
          </div>
        </div>
        {profile.bio && <p className="prof-bio">{profile.bio}</p>}
        {!profile.bio && isMe && !editing && <p className="dim">Du hast noch keine Bio.</p>}

        {isMe ? (
          !editing && (
            <div className="prof-actions">
              <button className="secondary" onClick={() => setEditing(true)}>
                <Icon name="edit" size={16} /> Profil bearbeiten
              </button>
            </div>
          )
        ) : (
          <div className="prof-actions">
            <button className="primary" onClick={() => onMessage(id)}>
              <Icon name="send" size={16} /> Nachricht
            </button>
            <button className="secondary danger" onClick={() => setAsking('remove')}>
              Freund entfernen
            </button>
            <button className="secondary danger" onClick={() => setAsking('block')}>
              Blockieren
            </button>
          </div>
        )}

        {editing && <Editor profile={me.profile || profile} favorite={favorite} onClose={() => setEditing(false)} onSaved={() => loadProfile(id).catch(() => {})} />}

        {favorite && (
          <section className="prof-block" aria-label="Lieblingssong">
            <h3>Lieblingssong</h3>
            <TrackRow item={favorite} player={player} />
          </section>
        )}

        {playlists.length > 0 && (
          <section className="prof-block" aria-label="Playlists">
            <h3>Playlists</h3>
            <div className="prof-playlists">
              {playlists.map((list) => (
                <button key={list.Id} className="prof-list" onClick={() => open({ type: 'playlist', id: list.Id, name: list.Name })}>
                  <PlaylistArt id={list.Id} imageId={list.ImageTags?.Primary ? list.Id : null} size={240} />
                  <strong>{list.Name}</strong>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="prof-block" aria-label="Hört gerade">
          <h3>Hört gerade</h3>
          {now ? (
            <button className="prof-now" onClick={() => playTrackById(player, now.item.id, now.item, { label: 'Von ' + first, name: first })} title="Abspielen">
              <Cover id={now.item.hasImage ? now.item.albumId : null} size={160} />
              <span className="track-title">
                <small className={now.playing && !now.paused ? 'live' : ''}>{now.playing ? (now.paused ? 'pausiert' : 'hört gerade') : `zuletzt ${ago(Date.now() - now.secondsAgo * 1000)}`}</small>
                <strong>{now.item.name}</strong>
                <small>{now.item.artist}</small>
              </span>
            </button>
          ) : profile.showNow === false && !isMe ? (
            <p className="dim">{first} zeigt nicht, was gerade läuft.</p>
          ) : (
            <p className="dim">{isMe && profile.showNow === false ? 'Deine Freunde sehen nicht, was du hörst. Das stellst du in den Einstellungen unter Konten ein.' : 'Gerade ist nichts bekannt.'}</p>
          )}
        </section>

        <section className="prof-block" aria-label="Zuletzt gehört">
          <h3>Zuletzt gehört</h3>
          {profile.showRecent === false ? (
            <p className="dim">{isMe ? 'Dein Verlauf ist für Freunde aus. Das stellst du in den Einstellungen unter Konten ein.' : `${first} zeigt den Verlauf nicht.`}</p>
          ) : state.loading && !recent.length ? (
            <p className="widget-note">Lädt …</p>
          ) : !recent.length ? (
            <p className="dim">Noch nichts gehört.</p>
          ) : (
            <ul className="prof-recent">
              {recent.map((entry, i) => (
                <li key={`${entry.track.id}-${i}`}>
                  <button onClick={() => playTrackById(player, entry.track.id, entry.track, { label: 'Von ' + first, name: first })} title="Abspielen">
                    <Cover id={entry.track.hasImage ? entry.track.albumId : null} size={96} />
                    <span className="track-title">
                      <strong>{entry.track.name}</strong>
                      <small>{entry.track.artist}</small>
                    </span>
                    <span className="mono dim">{ago(when(entry.at))}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {asking && (
        <Dialog className="picker soc-confirm" label={asking === 'remove' ? 'Freund entfernen' : 'Blockieren'} onClose={() => setAsking(null)} closeOnBackdrop>
          <div className="picker-body">
            <h2>{asking === 'remove' ? `${first} als Freund entfernen?` : `${first} blockieren?`}</h2>
            <p>
              {asking === 'remove'
                ? `Der Chat wird für euch beide gelöscht, und geteilte Playlists sind für euch beide nicht mehr freigegeben. Ihr könnt euch später wieder eine Anfrage schicken.`
                : `Der Chat wird für euch beide gelöscht, geteilte Playlists enden, und ${first} kann dich nicht mehr finden oder anfragen. Du kannst die Sperre später aufheben.`}
            </p>
            <div className="soc-confirm-actions">
              <button className="secondary danger" onClick={confirm}>
                {asking === 'remove' ? 'Entfernen' : 'Blockieren'}
              </button>
              <button className="ghost" onClick={() => setAsking(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function TrackRow({ item, player }) {
  const artist = item.Artists?.join(', ') || item.AlbumArtist || '';
  return (
    <button className="prof-now" onClick={() => playTrackById(player, item.Id, { name: item.Name, artist, albumId: item.AlbumId, hasImage: Boolean(item.AlbumPrimaryImageTag) })} title="Abspielen">
      <Cover id={item.AlbumPrimaryImageTag ? item.AlbumId : null} size={160} />
      <span className="track-title">
        <strong>{item.Name}</strong>
        <small>{artist}</small>
      </span>
    </button>
  );
}

// Bio, Lieblingssong und angeheftete Playlists des eigenen Profils
function Editor({ profile, favorite, onClose, onSaved }) {
  const [bio, setBio] = useState(profile.bio || '');
  const [song, setSong] = useState(profile.favoriteTrackId ? { id: profile.favoriteTrackId, name: favorite?.Name || 'Aktueller Lieblingssong' } : null);
  const [picked, setPicked] = useState(() => new Set(profile.pinnedPlaylistIds || []));
  const [lists, setLists] = useState(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' })
      .then((data) => alive && setLists(data.Items || []))
      .catch(() => alive && setLists([]));
    return () => {
      alive = false;
    };
  }, []);

  const toggle = (listId) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(listId)) {
        if (next.size >= 12) return now;
        next.add(listId);
      }
      return next;
    });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveMe({ bio: bio.trim(), favoriteTrackId: song?.id || null, pinnedPlaylistIds: [...picked] });
      onSaved();
      onClose();
    } catch (err) {
      setError(socialErrorText(err));
      setBusy(false);
    }
  };

  return (
    <form className="prof-edit" onSubmit={save}>
      <label className="prof-field">
        <strong>Bio</strong>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={3} placeholder="Ein, zwei Sätze über dich" />
        <small className="mono dim">{[...bio].length} / 160</small>
      </label>

      <div className="prof-field">
        <strong>Lieblingssong</strong>
        {song && !searching && (
          <p className="prof-song">
            <span>{song.name}</span>
            <button type="button" className="ghost" onClick={() => setSong(null)}>
              Entfernen
            </button>
          </p>
        )}
        {!searching ? (
          <button type="button" className="secondary" onClick={() => setSearching(true)}>
            {song ? 'Anderen wählen' : 'Song wählen'}
          </button>
        ) : (
          <>
            <ItemPicker
              kind="track"
              onPick={(item) => {
                setSong({ id: item.Id, name: item.Name });
                setSearching(false);
              }}
            />
            <button type="button" className="ghost" onClick={() => setSearching(false)}>
              Abbrechen
            </button>
          </>
        )}
      </div>

      <div className="prof-field">
        <strong>Playlists im Profil</strong>
        <small className="dim">Freunde sehen nur Playlists, die du mit ihnen teilst. Höchstens 12.</small>
        {!lists && <p className="widget-note">Lädt …</p>}
        {lists && !lists.length && <p className="dim">Du hast noch keine Playlists.</p>}
        {lists?.length > 0 && (
          <ul className="prof-pins">
            {lists.map((list) => (
              <li key={list.Id}>
                <label>
                  <input type="checkbox" checked={picked.has(list.Id)} onChange={() => toggle(list.Id)} />
                  <span>{list.Name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && (
        <p className="error soc-error" role="alert">
          {error}
        </p>
      )}
      <div className="prof-actions">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Speichert …' : 'Speichern'}
        </button>
        <button className="ghost" type="button" onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}
