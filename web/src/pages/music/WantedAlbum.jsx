// Gewünschtes, noch fehlendes Album
import { useState } from 'react';
import { api, jf } from '../../api.js';
import { clock } from '../../format.js';
import { Icon } from '../../icons.jsx';
import { Cover } from '../../Cover.jsx';
import { useLoad } from './loading.jsx';
import { Status } from './shared.jsx';

// Ein Album, das nicht in der Bibliothek liegt (aus der Statistik, wenn nur Last.fm einen Titel kennt): Cover,
// Jahr und Titelliste aus dem Katalog von Apple Music (requests.js /lookup), darunter „Bei Lidarr anfragen“.
// Liegt das Album doch schon da, führt ein Knopf hin.
export function WantedAlbum({ artist, title, album, open }) {
  const { data, error } = useLoad(() => api(`/requests/lookup?${new URLSearchParams({ artist: artist || '', title: title || '', album: album || '' })}`), [artist, title, album]);
  const name = data?.album || album;
  const owned = useLoad(
    () => (name ? jf('Items', { searchTerm: name, includeItemTypes: 'MusicAlbum', recursive: true, limit: 5 }) : Promise.resolve({ Items: [] })),
    [name]
  );
  const mine = owned.data?.Items.find((item) => item.Name.toLowerCase() === String(name).toLowerCase());
  const [asked, setAsked] = useState(null); // null | 'busy' | { ok, text }
  const ask = async () => {
    setAsked('busy');
    try {
      const answer = await api('/requests/track', { method: 'POST', body: { artist: data?.artist || artist, title: title || '', album: name || '' } });
      setAsked(
        answer.ok
          ? { ok: true, text: `„${answer.album}“ ist bei Lidarr angefragt. Es kommt in die Bibliothek, sobald Lidarr eine Quelle findet.` }
          : { ok: false, text: `${answer.reason || 'Lidarr kennt das Album nicht'}.` }
      );
    } catch (err) {
      setAsked({ ok: false, text: err.status === 409 ? 'Lidarr ist nicht eingerichtet.' : err.message });
    }
  };
  if (!data) return <Status error={error} />;
  if (!data.found) {
    return (
      <header className="detail plain">
        <div>
          <h1>{title || album}</h1>
          <p className="detail-meta">{artist}</p>
          <p className="widget-note">Zu diesem Titel ließ sich kein Album finden. Unter „Anfragen“ kannst du selbst bei Lidarr suchen.</p>
        </div>
      </header>
    );
  }
  const isHit = (track) => Boolean(title) && track.name.toLowerCase().startsWith(String(title).toLowerCase());
  const minutes = Math.round(data.tracks.reduce((sum, t) => sum + t.ms, 0) / 60000);
  return (
    <>
      <header className="detail album-head wanted-head">
        {data.cover ? <img className="cover" src={data.cover} alt="" /> : <Cover id={null} size={360} />}
        <div>
          <h1 className={data.album.length > 34 ? 'long' : undefined}>{data.album}</h1>
          <p className="album-by">
            von <em>{data.artist}</em>
          </p>
          <p className="album-facts mono">{['Album', data.year, `${data.tracks.length} Titel`, `${minutes} Min.`].filter(Boolean).join(' · ')}</p>
          <p className="detail-source">Nicht in deiner Bibliothek</p>
          <div className="actions">
            {mine ? (
              <button className="primary" onClick={() => open({ type: 'album', id: mine.Id })}>
                <Icon name="album" size={16} /> <span className="btn-text">In deiner Bibliothek</span>
              </button>
            ) : (
              <button className="primary wanted-ask" onClick={ask} disabled={asked === 'busy' || asked?.ok}>
                <Icon name="rdt" size={16} /> <span className="btn-text">{asked === 'busy' ? 'Frage an …' : asked?.ok ? 'Angefragt' : 'Bei Lidarr anfragen'}</span>
              </button>
            )}
          </div>
          {asked && asked !== 'busy' && (
            <p className={asked.ok ? 'dim' : 'error'} role="status">
              {asked.text}
            </p>
          )}
        </div>
      </header>
      <ol className={data.tracks.some(isHit) ? 'tracks wanted-tracks has-hit' : 'tracks wanted-tracks'}>
        {data.tracks.map((track) => (
          <li key={`${track.disc}-${track.no}`} className={isHit(track) ? 'on' : undefined}>
            <div className="track">
              <span className="track-no mono">{track.no}</span>
              <span className="track-title">
                <strong>{track.name}</strong>
              </span>
              <span className="mono dim">{clock(track.ms / 1000)}</span>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
