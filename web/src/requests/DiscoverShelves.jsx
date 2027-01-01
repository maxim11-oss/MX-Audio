// Startseite: „Neu erschienen, noch nicht da“ und „Ähnliche Künstler, noch nicht da“ (server/discover.js). Die Regale kommen
// nach dem ersten Bildschirm dazu und stehen unten: Nichts wartet auf sie und nichts rutscht.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Art from '../Art.jsx';
import { Shelf } from '../HomeShelf.jsx';
import { useNarrow } from '../narrow.js';
import { stored } from '../player/storage.js';
import { useTablet } from '../tablet.js';
import { RequestButton } from '../pages/Requests.jsx';
import { reloadRequests, useMyRequests } from './mine.js';
import { requestFor } from './states.js';
import './requests.css';

const AGAIN_MS = 8000;
const TRIES = 20;
const day = (date) => new Date(date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });

function useDiscover() {
  const [data, setData] = useState({ releases: [], artists: [] });
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = async (left) => {
      try {
        const answer = await api('/discover');
        if (!alive) return;
        setData(answer);
        if (answer.pending && left > 0) timer = setTimeout(load, AGAIN_MS, left - 1);
      } catch {
        // Ohne Antwort bleibt das Regal weg
      }
    };
    // Ohne eingerichtetes Lidarr gibt es nichts anzufragen
    api('/requests/status').then((lidarr) => alive && lidarr.ready && load(TRIES)).catch(() => {});
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  return data;
}

function Card({ image, round, title, lines, wish, requests, open }) {
  const [state, setState] = useState(null); // 'busy' | 'done'
  const [error, setError] = useState(null);
  const entry = requestFor(requests, wish);
  const ask = async () => {
    setState('busy');
    setError(null);
    try {
      await api('/requests/wish', { method: 'POST', body: wish });
      setState('done');
      reloadRequests();
    } catch (err) {
      setState(null);
      setError(err.message);
    }
  };
  return (
    <div className="card suggestion discover-card">
      <button className="discover-open" onClick={() => open({ type: 'wanted', id: `album:${wish.artist}|${wish.title}`, name: wish.title, artist: wish.artist, album: wish.title })}>
        <Art src={image} round={round} />
        <strong>{title}</strong>
        {lines.map((line) => (
          <small key={line}>{line}</small>
        ))}
      </button>
      <RequestButton entry={entry} state={state} label="Anfragen" onClick={ask} />
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

function Shelves({ open }) {
  const { releases, artists } = useDiscover();
  const requests = useMyRequests();
  return (
    <>
      {releases.length > 0 && (
        <Shelf title="Neu erschienen, noch nicht da" size="medium">
          <div className="grid swipe">
            {releases.map((one) => (
              <Card key={`${one.artist}|${one.title}`} image={one.image} title={one.title} lines={[one.artist, `${one.type}, ${day(one.date)}`]} wish={{ artist: one.artist, title: one.title, image: one.image }} requests={requests} open={open} />
            ))}
          </div>
        </Shelf>
      )}
      {artists.length > 0 && (
        <Shelf title="Ähnliche Künstler, noch nicht da" size="medium">
          <div className="grid swipe">
            {artists.map((one) => (
              <Card key={one.name} round image={one.image} title={one.name} lines={[`${one.album.type} ${one.album.title}`, `wie ${one.because.join(' und ')}`]} wish={{ artist: one.name, title: one.album.title, image: one.album.image }} requests={requests} open={open} />
            ))}
          </div>
        </Shelf>
      )}
    </>
  );
}

// Handy und Tablet zeigen auf der Startseite nur eigene Musik, keine Vorschläge zum Anfragen (Maxims Wahl vom Oktober 2026,
// siehe Home.jsx). Der Schalter im Speicher ist für Probe und Bildschirmfotos da.
export default function DiscoverShelves({ open }) {
  const small = [useNarrow(), useTablet()].some(Boolean);
  return small && !stored('musikapp.discoverTouch', false) ? null : <Shelves open={open} />;
}
