import { useEffect, useMemo, useState } from 'react';
import { jf } from '../../api.js';
import { Cover } from '../../Cover.jsx';
import { playsText } from '../../format.js';
import { listenersOf, useWho, whoProps } from '../music/PlaysWho.jsx';
import { number, SHORT, minutesOf } from './common.js';
import { Face } from './People.jsx';
import { StatPage } from './StatPage.jsx';
import { groupLists, namesLine } from './statsMath.js';

export function GroupStats({ answer, range, period, open, onSearch, TrackList }) {
  const lists = useMemo(() => groupLists(answer), [answer]);
  const users = answer?.users || [];
  const [sheet, setSheet] = useState(null);
  // Die Top-Songs als echte Titel der Bibliothek, damit die Liste aussieht und spielt wie bei „Ich“
  const ids = lists.tracks.slice(0, SHORT.tracks).map((t) => t.id).join(',');
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!ids) return setItems([]);
    let alive = true;
    jf('Items', { ids })
      .then((data) => {
        if (!alive) return;
        const byId = new Map((data.Items || []).map((item) => [item.Id, item]));
        setItems(ids.split(',').map((id) => byId.get(id)).filter(Boolean));
      })
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [ids]);
  const plays = useMemo(() => Object.fromEntries(lists.tracks.map((t) => [t.id, t.plays])), [lists]);
  const top = { track: lists.tracks[0], artist: lists.artists[0], album: lists.albums[0] };
  // Wer wie viel: jede Zahl in Kacheln und Karten antippbar, mit den Hörern, die der Dienst mitliefert
  const [whoBox, showWho] = useWho();
  const meId = users.find((u) => u.me)?.id;
  const who = (key, entry) => (entry?.listeners?.length ? { className: 'stat-who', ...whoProps(showWho, { key, people: listenersOf(entry.listeners, meId) }) } : {});
  return (
    <>
      <header className="sx-hero sx-group">
        {/* Antippen zeigt, wer wie viele Minuten beigetragen hat (Maxim 8.12.) */}
        <span className="sx-faces stat-who" {...whoProps(showWho, { key: 'faces', align: 'left', unit: { one: 'Minute', many: 'Minuten' }, people: users.map((u) => ({ id: u.id, name: u.name, plays: Math.round(u.seconds / 60), me: u.me })) }, 'Wer wie viele Minuten gehört hat')}>
          {users.slice(0, 4).map((user) => (
            <Face key={user.id} person={user} className="stat-avatar" />
          ))}
        </span>
        <div className="stat-lead">
          <small>Musik {period} zusammen</small>
          <strong>
            {minutesOf(lists.seconds)} <span>Minuten</span>
          </strong>
        </div>
        <p className="stat-sub">
          <b>{namesLine(users)}</b>
          <span>{playsText(lists.plays)}</span>
          {lists.count > 0 && <span>{number.format(lists.count)} Titel</span>}
        </p>
      </header>

      {sheet && <StatPage kind={sheet} range={range} period={period} group={lists} users={users} open={open} onSearch={onSearch} onClose={() => setSheet(null)} />}
      <div className="stat-tiles">
        {top.track && (
          <button className="stat-tile" onClick={() => setSheet('tracks')}>
            <small>Top-Song</small>
            <strong title={top.track.name}>{top.track.name}</strong>
            <Cover id={top.track.hasImage ? top.track.albumId : null} size={360} />
            <span>
              {top.track.artist}
              <br />
              <span {...who('tile-track', top.track)}>{playsText(top.track.plays)}</span>
            </span>
          </button>
        )}
        {top.artist && (
          <button className="stat-tile" onClick={() => setSheet('artists')}>
            <small>Top-Künstler</small>
            <strong title={top.artist.name}>{top.artist.name}</strong>
            <Cover id={top.artist.hasImage ? top.artist.id : null} size={360} className="round" />
            <span>
              <span {...who('tile-artist', top.artist)}>{playsText(top.artist.plays)}</span>
            </span>
          </button>
        )}
        {top.album && (
          <button className="stat-tile" onClick={() => setSheet('albums')}>
            <small>Top-Album</small>
            <strong title={top.album.name}>{top.album.name}</strong>
            <Cover id={top.album.hasImage ? top.album.id : null} size={360} />
            <span>
              {top.album.artist}
              <br />
              <span {...who('tile-album', top.album)}>{playsText(top.album.plays)}</span>
            </span>
          </button>
        )}
      </div>

      {lists.artists.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Top-Künstler</h2>
            {lists.artists.length > SHORT.artists && (
              <button className="ghost" onClick={() => setSheet('artists')}>
                Alle anzeigen
              </button>
            )}
          </header>
          <div className="grid stat-albums stat-artists">
            {lists.artists.slice(0, SHORT.artists).map((artist) => (
              <button key={artist.id} className="card" onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })} title={artist.listeners?.map((l) => `${l.name} ${l.plays}`).join(' · ')}>
                <Cover id={artist.hasImage ? artist.id : null} size={360} className="round" />
                <strong>{artist.name}</strong>
                <small>
                  <span {...who(`artist-${artist.id}`, artist)}>{playsText(artist.plays)}</span>
                </small>
              </button>
            ))}
          </div>
        </section>
      )}

      {items.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Top-Songs</h2>
            {lists.tracks.length > SHORT.tracks && (
              <button className="ghost" onClick={() => setSheet('tracks')}>
                Alle anzeigen
              </button>
            )}
          </header>
          <TrackList items={items} showAlbum showPlays plays={plays} />
        </section>
      )}

      {lists.albums.length > 0 && (
        <section className="stat-block">
          <header>
            <h2 className="section-title">Top-Alben</h2>
            {lists.albums.length > SHORT.albums && (
              <button className="ghost" onClick={() => setSheet('albums')}>
                Alle anzeigen
              </button>
            )}
          </header>
          <div className="grid stat-albums">
            {lists.albums.slice(0, SHORT.albums).map((album) => (
              <button key={album.id} className="card" onClick={() => open({ type: 'album', id: album.id })} title={album.listeners?.map((l) => `${l.name} ${l.plays}`).join(' · ')}>
                <Cover id={album.hasImage ? album.id : null} size={360} />
                <strong>{album.name}</strong>
                <small>
                  {album.artist} · <span {...who(`album-${album.id}`, album)}>{playsText(album.plays)}</span>
                </small>
              </button>
            ))}
          </div>
        </section>
      )}
      {whoBox}
    </>
  );
}
