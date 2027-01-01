// Anfragen → „Deine Anfragen“: jede mit ihrem Stand, vom Wunsch bis „da“
import { useState } from 'react';
import { api, isNative } from '../api.js';
import Art from '../Art.jsx';
import { Icon } from '../icons.jsx';
import RequestBadge from './RequestBadge.jsx';
import StandInVideo from './StandInVideo.jsx';
import { dropRequest, reloadRequests, useMyRequests } from './mine.js';
import './requests.css';

const FIRST = 12;

export default function MyRequests() {
  const list = useMyRequests(true);
  const [all, setAll] = useState(false);
  const [video, setVideo] = useState(null);
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState(null);
  if (!list.length) return null;

  const act = async (entry, work, what) => {
    setBusy(entry.id);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      setFailure(`„${entry.title}“ ließ sich nicht ${what}: ${err.message}`);
    } finally {
      setBusy(null);
    }
  };
  const again = (entry) => act(entry, () => api('/requests/album', { method: 'POST', body: { id: entry.id } }).then(reloadRequests), 'noch einmal anfragen');
  const drop = (entry) => act(entry, () => dropRequest(entry.id), 'entfernen');

  return (
    <>
      <h2 className="section-title">Deine Anfragen</h2>
      {failure && (
        <p className="error request-failure" role="alert">
          {failure}
        </p>
      )}
      <ul className="request-list my-requests">
        {(all ? list : list.slice(0, FIRST)).map((entry) => (
          <li key={entry.id}>
            <Art src={entry.image} round={entry.kind === 'artist'} />
            <div>
              <strong>{entry.title}</strong>
              <small>{entry.kind === 'artist' ? 'Künstler, alle Alben' : entry.artist}</small>
              {entry.text && <small className={entry.state === 'problem' ? 'error' : undefined}>{entry.text}</small>}
              {entry.state === 'loading' && Number.isFinite(entry.progress) && (
                <span className="download-bar">
                  <i style={{ transform: `scaleX(${entry.progress})` }} />
                </span>
              )}
            </div>
            <span className={entry.state === 'problem' ? 'my-request-actions wide' : 'my-request-actions'}>
              {/* Solange die Musik fehlt: das Video dazu. In der Handy-App gibt es keine Musikvideos */}
              {!isNative && entry.state !== 'here' && entry.kind !== 'artist' && (
                <button className="ghost" onClick={() => setVideo(entry)} aria-label={`Video zu ${entry.title} ansehen`}>
                  <Icon name="video" size={16} /> Video
                </button>
              )}
              {entry.state === 'problem' && entry.kind !== 'artist' ? (
                <button className="secondary" disabled={busy === entry.id} onClick={() => again(entry)}>
                  Erneut anfragen
                </button>
              ) : (
                <RequestBadge entry={entry} />
              )}
              <button className="icon-btn" disabled={busy === entry.id} onClick={() => drop(entry)} aria-label={`${entry.title} aus der Liste nehmen`} title="Aus der Liste nehmen">
                <Icon name="close" size={16} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      {list.length > FIRST && !all && (
        <button className="link" onClick={() => setAll(true)}>
          Alle {list.length} anzeigen
        </button>
      )}
      {video && <StandInVideo artist={video.artist} title={video.track} album={video.title} onClose={() => setVideo(null)} />}
    </>
  );
}
