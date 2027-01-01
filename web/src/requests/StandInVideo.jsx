// Ersatz, solange ein Album fehlt: das Musikvideo von YouTube, gesucht wie im Player (server/videos.js). Es läuft in einem
// eigenen Rahmen und nicht als Titel im Player: So meldet niemand eine Wiedergabe, weder für das Video noch für den Titel, der
// gerade in der Warteschlange steht.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { usePlayerActions, usePlayerValue } from '../player.jsx';
import { frameOrigin } from '../youtube.js';
import { findStandIn } from './standIn.js';
import './requests.css';

export default function StandInVideo({ artist, title, album, onClose }) {
  const [found, setFound] = useState(null); // { song, videos }
  const [at, setAt] = useState(0);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);
  const frame = useRef(null);
  const { toggle } = usePlayerActions();
  const playing = usePlayerValue((p) => p.playing);
  const volume = usePlayerValue((p) => (p.muted ? 0 : p.volume));

  useEffect(() => {
    let alive = true;
    findStandIn(api, { artist, title, album })
      .then((hit) => alive && (hit ? setFound(hit) : setError('Dazu gibt es kein passendes Video.')))
      .catch(() => alive && setError('YouTube antwortet gerade nicht.'));
    return () => {
      alive = false;
    };
  }, [artist, title, album]);

  // Die Musik hält an. Wer sie wieder startet (Medientaste), will das Video nicht mehr
  const quiet = useRef(false);
  const asked = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!playing) quiet.current = true;
    else if (quiet.current) close.current();
    else if (!asked.current) {
      asked.current = true;
      toggle();
    }
  }, [playing, toggle]);

  const video = found?.videos[at] || null;
  const origin = frameOrigin();
  const send = (command) => frame.current?.contentWindow?.postMessage({ mx: 'video', ...command }, origin);
  const start = () => send({ cmd: 'load', videoId: video.id, start: 0, autoplay: true, volume: Number.isFinite(volume) ? volume : 1 });
  useEffect(() => {
    const listen = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== origin || e.data?.mx !== 'video') return;
      const { state, error: refused } = e.data.event || {};
      // Lässt sich dieses Video nicht einbetten, kommt das nächste
      if (refused !== undefined) setAt((n) => n + 1);
      else if (state) setRunning(state === 'playing' || state === 'buffering');
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [origin]);

  const problem = error || (found && !video ? 'YouTube gibt das Video hier nicht frei.' : null);
  return (
    <Dialog className="picker stand-in" label={`Video zu ${found?.song || title || album}`} onClose={onClose} closeOnBackdrop focusSelf>
      <div className="stand-in-frame">
        {video ? (
          <iframe key={video.id} ref={frame} title="Musikvideo" allow="autoplay; encrypted-media; picture-in-picture" src={`${origin}/video.html?${new URLSearchParams({ parent: window.location.origin })}`} onLoad={start} />
        ) : (
          <p className="widget-note" role={problem ? 'alert' : 'status'}>
            {problem || 'Video wird gesucht …'}
          </p>
        )}
      </div>
      <div className="picker-body">
        <div>
          <h2>{found?.song || title || album}</h2>
          <p className="dim">{video ? `Video von YouTube (${video.channel}), bis die Musik da ist. Zählt nicht als Wiedergabe.` : artist}</p>
        </div>
        <div className="stand-in-actions">
          {video && (
            <button className="secondary" onClick={() => send({ cmd: running ? 'pause' : 'play' })}>
              <Icon name={running ? 'pause' : 'play'} size={16} /> {running ? 'Anhalten' : 'Abspielen'}
            </button>
          )}
          <button className="ghost" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </Dialog>
  );
}
