import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { Cover } from '../../Cover.jsx';
import Dialog from '../../Dialog.jsx';
import { Icon } from '../../icons.jsx';
import { keep, span } from '../../format.js';
import { Plays } from './Plays.jsx';
import Art from '../../Art.jsx';
import { showProfile, useFriends, watchLists } from '../../social.js';
import { recordError } from '../../errorLog.js';
import { groupWho, listenersOf, songWho, useWho, whoProps } from '../music/PlaysWho.jsx';
import { number } from './common.js';
import { useLibraryImages } from './useLibraryImages.js';
import { rangeLine, timeOf, sources } from './statsMath.js';
import { Face, Listeners } from './People.jsx';
import { fold } from './coverKey.js';

// Die Seite hinter einer Kachel, wie Spotifys Streamingstatistik: Zeitraum, ein Satz mit der Gesamtzahl, darunter
// die Rangliste mit großen Bildern. Pfeile zeigen, wie sich der Platz gegenüber dem Zeitraum davor verändert hat
// (nach Last.fm). kind: 'tracks' | 'artists' | 'albums'. group: die Listen aller Freunde zusammen (groupLists),
// dann mit Profilbildern oben und wer wie viel beigetragen hat
// Künstler eines Eintrags kann Text oder Objekt sein
const artistName = (entry) => (typeof entry.artist === 'object' ? entry.artist?.name : entry.artist) || '';

export function StatPage({ kind, range, period, data, fm, artists, tracks, albums, group, users, lastfm, open, onSearch, onClose }) {
  const [before, setBefore] = useState(null);
  const hasGroup = Boolean(group);
  useEffect(() => {
    // Beim Wechsel des Zeitraums oder in die Gruppenansicht stehen keine Pfeile vom alten Stand mehr da
    setBefore(null);
    if (!lastfm || range === 'all' || hasGroup) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}&before=1`)
      .then((answer) => alive && setBefore(answer))
      .catch((err) => {
        // Ohne Vergleich lieber keine Pfeile als falsche
        if (alive) recordError('Statistik: Platzpfeile', err);
      });
    return () => {
      alive = false;
    };
  }, [range, lastfm, hasGroup]);
  const go = (action) => {
    onClose();
    setTimeout(action, 60);
  };
  const { friends: mine } = useFriends();
  // Die Freundesliste lädt sonst erst auf der Freunde-Seite
  useEffect(() => watchLists(), []);
  const totals = fm?.totals || {};
  const title = (group ? 'Eure ' : '') + { tracks: 'Top-Titel', artists: 'Top-Künstler', albums: 'Top-Alben' }[kind];
  const count = group
    ? kind === 'tracks'
      ? group.count
      : 0
    : {
        tracks: Math.max(data?.tracks || 0, totals.tracks || 0),
        artists: Math.max(totals.artists || 0, artists.length),
        albums: Math.max(totals.albums || 0, albums.length),
      }[kind];
  const noun = { tracks: 'Titel', artists: 'Künstler', albums: 'Alben' }[kind];
  // Eine Gesamtzahl nur, wo sie wirklich bekannt ist: Titel zählt der Server, Künstler und Alben nur Last.fm.
  // Sonst stünde da die Länge der Liste („10 Künstler“), obwohl es mehr waren.
  const exact = kind === 'tracks' || (kind === 'artists' && totals.artists > 0) || (kind === 'albums' && totals.albums > 0);
  // Platz im Zeitraum davor, nach Namen (Künstler) bzw. Name und Künstler
  const keyOf = (entry) => (kind === 'artists' ? fold(entry.name) : `${fold(entry.name)}|${fold(artistName(entry))}`);
  const previous = new Map();
  if (before) {
    const source = { tracks: before.tracks, artists: before.artists, albums: before.albums }[kind] || [];
    source.forEach((entry, i) => previous.set(kind === 'artists' ? fold(entry.name) : `${fold(entry.name)}|${fold(artistName(entry))}`, i));
  }
  const rows = useMemo(() => (group ? group[kind] : { tracks, artists, albums }[kind]).slice(0, 10), [kind, group, tracks, artists, albums]);
  // Die Listen der Gruppe kommen vollständig aus der Bibliothek, da gibt es nichts nachzuschlagen
  const withImage = useLibraryImages(group ? 'none' : kind, rows);
  // Wer wie viel: bei den Freunden aus den Hörern der Zeile, bei „Ich“ für Songs aus der Bibliothek vom Server
  const [whoBox, showWho] = useWho();
  const meId = users?.find((u) => u.me)?.id;
  const whoOf = (entry, index) =>
    group
      ? whoProps(showWho, { key: `${kind}-${index}`, people: listenersOf(entry.listeners, meId) })
      : kind === 'tracks' && entry.item?.Id
      ? whoProps(showWho, { key: `${kind}-${index}`, load: songWho(entry.item.Id) })
      : kind !== 'tracks' && entry.id
      ? whoProps(showWho, { key: `${kind}-${index}`, load: groupWho(kind === 'artists' ? 'artist' : 'album', entry.id, range) })
      : null;
  return (
    <Dialog className="stat-page" label={title} onClose={onClose} focusSelf>
      <header className="stat-page-head">
        <button className="icon-btn" onClick={onClose} aria-label="Zurück">
          <Icon name="back" size={24} />
        </button>
        <h1>{title}</h1>
        <span />
      </header>
      {group && users?.length > 0 && (
        <ul className="stat-friends">
          {users.map((user) => (
            <li key={user.id}>
              {mine.some((friend) => friend.id === user.id) ? (
                <button onClick={() => go(() => showProfile(user.id))} aria-label={`Profil von ${user.name}`}>
                  <Face person={user} className={user.now?.playing ? 'stat-avatar big live' : 'stat-avatar big'} />
                  <strong>{user.name}</strong>
                </button>
              ) : (
                <>
                  <Face person={user} className={user.now?.playing ? 'stat-avatar big live' : 'stat-avatar big'} />
                  <strong>{user.me ? 'Du' : user.name}</strong>
                </>
              )}
              <small>{user.now?.item?.name || (user.me ? 'Aktivität' : '–')}</small>
            </li>
          ))}
        </ul>
      )}
      <p className="stat-page-range">{rangeLine(range, data?.since)}</p>
      <h2 className="stat-page-lead">
        {group ? (
          kind === 'tracks' && count > 0 ? (
            <>
              Ihr habt {period} <em>{number.format(count)} Titel</em> gehört.
            </>
          ) : (
            <>
              Eure <em>Top-{noun}</em> {period}.
            </>
          )
        ) : exact ? (
          <>
            Du hast {period} <em>{number.format(count)} {noun}</em> gehört.
          </>
        ) : (
          <>
            Deine <em>Top-{noun}</em> {period}.
          </>
        )}
      </h2>
      <hr />
      <ol className="stat-rank">
        {rows.map((raw, i) => {
          const entry = withImage(raw);
          const was = previous.size ? previous.get(keyOf(entry)) : undefined;
          const move = was === undefined ? null : was > i ? 'up' : was < i ? 'down' : null;
          let picture;
          let action;
          if (group && kind === 'tracks') {
            picture = <Cover id={entry.hasImage ? entry.albumId : null} size={240} />;
            action = () => (entry.albumId ? open({ type: 'album', id: entry.albumId }) : onSearch(entry.name));
          } else if (kind === 'artists') {
            picture = entry.id ? <Cover id={entry.hasImage ? entry.id : null} size={240} className="round" /> : <Art src={entry.image} round />;
            action = () => (entry.id ? open({ type: 'artist', id: entry.id, name: entry.name }) : onSearch(entry.name));
          } else if (kind === 'albums') {
            picture = entry.id ? <Cover id={entry.hasImage ? entry.id : null} size={240} /> : <Art src={entry.image} />;
            action = () => (entry.id ? open({ type: 'album', id: entry.id }) : open({ type: 'wanted', id: `album:${entry.artist}|${entry.name}`, name: entry.name, artist: entry.artist, album: entry.name }));
          } else {
            picture = entry.item?.AlbumId ? <Cover id={entry.item.AlbumPrimaryImageTag ? entry.item.AlbumId : null} size={240} /> : <Art src={entry.image} />;
            // Nicht in der Bibliothek: das Album dazu zeigen, dort lässt es sich anfragen
            action = () => (entry.item?.AlbumId ? open({ type: 'album', id: entry.item.AlbumId }) : open({ type: 'wanted', id: `track:${entry.artist}|${entry.name}`, name: entry.name, artist: entry.artist, title: entry.name }));
          }
          return (
            <li key={`${entry.id || ''}-${entry.artist || ''}-${entry.name}`}>
              <button onClick={() => go(action)} title={group ? undefined : sources(entry)}>
                <span className="stat-rank-no">
                  {move === 'up' && <i className="up" aria-label="gestiegen" />}
                  {i + 1}
                  {move === 'down' && <i className="down" aria-label="gefallen" />}
                </span>
                <span className={kind === 'artists' ? 'stat-rank-pic round' : 'stat-rank-pic'}>{picture}</span>
                <span className="stat-rank-text">
                  <strong>{entry.name}</strong>
                  {kind !== 'artists' && entry.artist && <small>{entry.artist}</small>}
                  <span>
                    <span className={whoOf(entry, i) ? 'stat-who' : undefined} {...(whoOf(entry, i) || {})}>
                      <Plays n={entry.plays} />
                    </span>
                  </span>
                  {kind === 'artists' && !group && <span>{keep(span(timeOf(entry, data)))}</span>}
                </span>
                {group && <Listeners people={entry.listeners || []} who={whoOf(entry, i)} />}
              </button>
            </li>
          );
        })}
      </ol>
      {!rows.length && <p className="widget-note">In diesem Zeitraum gibt es dazu noch nichts.</p>}
      {whoBox}
    </Dialog>
  );
}
