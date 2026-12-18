import { useEffect, useState } from 'react';
import { Icon } from '../../icons.jsx';
import { Avatar, shareWithFriend } from '../../ShareSheet.jsx';
import { PLAYLIST_MEMBERS_CHANGED, playlistMembers, revokeShare, setShareRole, socialErrorText, useShares, useSocialAvailable } from '../../social.js';
import { notice } from '../../toast.js';
import { PlaylistSheet } from './PlaylistDialogs.jsx';

// Gemeinsame Playlists wie bei Spotify: im Kopf die Profilbilder und Namen aller Beteiligten, ein Tipp darauf öffnet
// „Geteilt mit“ mit Ersteller, Mitwirkenden und Mithörenden. Der Ersteller ändert dort die Rollen.
// Die Daten kommen vom Vergleichsdienst (social/shares.js, /playlists/:id/members); bis die Antwort da ist, steht der
// letzte bekannte Stand.

const known = new Map(); // Playlist-Id → letzte Antwort

// Lädt die Beteiligten, sobald die Playlist geteilt ist (eigene Freigabe oder die eines Freundes). Ungeteilt: null.
export function usePlaylistMembers(id) {
  const available = useSocialAvailable();
  const shares = useShares();
  const shared = shares.outgoing.some((share) => share.playlistId === id && !share.revokePending) || shares.incoming.some((share) => share.playlistId === id);
  // Rollen und Freigaben ändern sich auch in anderen Fenstern; der Schlüssel lädt dann neu
  const key = [...shares.outgoing, ...shares.incoming]
    .filter((share) => share.playlistId === id)
    .map((share) => `${share.id}:${share.canEdit ? 1 : 0}:${share.revokePending ? 1 : 0}`)
    .join(',');
  const [data, setData] = useState(() => known.get(id) || null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const again = (e) => e.detail === id && setTurn((n) => n + 1);
    window.addEventListener(PLAYLIST_MEMBERS_CHANGED, again);
    return () => window.removeEventListener(PLAYLIST_MEMBERS_CHANGED, again);
  }, [id]);
  useEffect(() => {
    setData(known.get(id) || null);
    if (available !== true || !shared) {
      if (shares.loaded && !shared) known.delete(id);
      return undefined;
    }
    let alive = true;
    playlistMembers(id)
      .then((answer) => {
        if (!alive || !answer?.owner) return;
        known.set(id, answer);
        setData(answer);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, available, shared, shares.loaded, key, turn]);
  return shared && data?.members?.length ? data : null;
}

// Was der Ersteller selbst beigetragen hat: alles, was nicht die Mitwirkenden gemeldet haben
const ownerAdded = (data, total) => Math.max(0, total - data.members.reduce((sum, m) => sum + (m.added || 0), 0));
const names = (people) => {
  const list = people.map((p) => p.name);
  if (list.length <= 2) return list.join(' und ');
  return `${list[0]}, ${list[1]} und ${list.length - 2} weitere`;
};
const songs = (n) => (n === 1 ? '1 Titel hinzugefügt' : `${n} Titel hinzugefügt`);

// Die Zeile im Kopf: bis zu drei Profilbilder, dazu die Namen (Ersteller zuerst, dann Mitwirkende)
export function PlaylistPeople({ data, onOpen }) {
  const people = [data.owner, ...data.members.filter((m) => m.canEdit), ...data.members.filter((m) => !m.canEdit)];
  const credited = [data.owner, ...data.members.filter((m) => m.canEdit)];
  return (
    <button className="pl-people" onClick={onOpen} aria-label={`Geteilt mit ${names(people)}. Details anzeigen`}>
      <span className="pl-faces" aria-hidden="true">
        {people.slice(0, 3).map((p) => (
          <Avatar key={p.id} id={p.id} name={p.name} />
        ))}
      </span>
      <span className="pl-names">{names(credited.length > 1 ? credited : people)}</span>
    </button>
  );
}

// „Geteilt mit“: am Handy von unten, am PC als Dialog
export function SharedWith({ data, total, name, playlistId, onClose }) {
  const mine = data.owner.me;
  const [busy, setBusy] = useState(null);
  const change = async (member, value) => {
    setBusy(member.id);
    try {
      if (value === 'remove') {
        await revokeShare(member.shareId);
        notice(`${member.name} hat keinen Zugriff mehr`, 2200);
      } else {
        await setShareRole(member.shareId, value === 'edit');
        notice(value === 'edit' ? `${member.name} kann jetzt mitbearbeiten` : `${member.name} hört jetzt nur mit`, 2200);
      }
      window.dispatchEvent(new CustomEvent(PLAYLIST_MEMBERS_CHANGED, { detail: playlistId }));
    } catch (err) {
      notice(socialErrorText(err), 3000);
    } finally {
      setBusy(null);
    }
  };
  return (
    <PlaylistSheet label="Geteilt mit" onClose={onClose}>
      {(close) => (
        <div className="pm-pick pl-shared">
          <header className="pm-pick-head">
            <p className="pl-shared-kind">
              <Icon name="friends" size={16} /> Gemeinsame Playlist
            </p>
            <h2>Geteilt mit</h2>
          </header>
          <ul className="pl-shared-list">
            <li>
              <Avatar id={data.owner.id} name={data.owner.name} />
              <span className="pl-shared-text">
                <strong>{data.owner.me ? `${data.owner.name} (du)` : data.owner.name}</strong>
                <small>{songs(ownerAdded(data, total))}</small>
              </span>
              <span className="pl-role">Ersteller</span>
            </li>
            {data.members.map((member) => (
              <li key={member.id}>
                <Avatar id={member.id} name={member.name} />
                <span className="pl-shared-text">
                  <strong>{member.me ? `${member.name} (du)` : member.name}</strong>
                  {member.canEdit && <small>{songs(member.added || 0)}</small>}
                </span>
                {mine && member.shareId ? (
                  <select
                    className="pl-role pl-role-pick"
                    value={member.canEdit ? 'edit' : 'listen'}
                    disabled={busy !== null}
                    onChange={(e) => change(member, e.target.value)}
                    aria-label={`Rolle von ${member.name}`}
                  >
                    <option value="edit">Mitwirkend</option>
                    <option value="listen">Hört mit</option>
                    <option value="remove">Entfernen</option>
                  </select>
                ) : (
                  <span className="pl-role">{member.canEdit ? 'Mitwirkend' : 'Hört mit'}</span>
                )}
              </li>
            ))}
          </ul>
          {mine && (
            <button
              className="secondary pl-invite"
              onClick={() => {
                close();
                setTimeout(() => shareWithFriend({ type: 'playlist', id: playlistId, name, canEdit: true }), 60);
              }}
            >
              <Icon name="plus" size={16} /> Freunde einladen
            </button>
          )}
        </div>
      )}
    </PlaylistSheet>
  );
}
