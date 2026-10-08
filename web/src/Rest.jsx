import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { Cover } from './Cover.jsx';
import { usePlayer, useProgress } from './player.jsx';

// Die Zeile des Songtexts, die gerade gesungen wird
function LyricLine({ track }) {
  const { position } = useProgress();
  const [lines, setLines] = useState([]);

  useEffect(() => {
    let alive = true;
    setLines([]);
    api(`/music/lyrics/${track.id}`)
      .then((data) => {
        const all = (data.Lyrics || []).filter((l) => l.Start != null).map((l) => ({ at: l.Start / 1e7, text: l.Text }));
        if (alive && all.length === (data.Lyrics || []).length) setLines(all);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [track.id]);

  const line = useMemo(() => {
    let current = '';
    for (const l of lines) {
      if (l.at > position + 0.25) break;
      current = l.text;
    }
    return current;
  }, [lines, position]);

  return <p className="rest-lyric" key={line}>{line || '\u00a0'}</p>;
}

// Ruhemodus: große Uhr und die laufende Musik. Jede Eingabe beendet ihn.
export default function Rest({ onWake }) {
  const { track, playing } = usePlayer();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const started = Date.now();
    let origin = null;
    // Der Klick, der den Ruhemodus startet, und ein Zittern der Maus sollen ihn nicht gleich wieder beenden
    const wake = (e) => {
      if (Date.now() - started < 800) return;
      if (e.type === 'pointermove') {
        origin ??= [e.clientX, e.clientY];
        if (Math.hypot(e.clientX - origin[0], e.clientY - origin[1]) < 12) return;
      }
      onWake();
    };
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, wake));
  }, [onWake]);

  const [hours, minutes] = now.toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }).split(':');

  return (
    <div className="rest" role="dialog" aria-label="Ruhemodus. Eine Taste oder Mausbewegung beendet ihn.">
      <div className="aurora" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="rest-body">
        <time className="rest-clock" dateTime={now.toISOString()}>
          {hours}
          <b>:</b>
          {minutes}
        </time>
        <p className="rest-date">{now.toLocaleDateString('de', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        {track && (
          <div className="rest-music">
            <Cover id={track.imageId} size={240} />
            <div>
              <strong>{track.name}</strong>
              <span>{track.artist}</span>
            </div>
          </div>
        )}
        {track && playing && <LyricLine track={track} />}
      </div>
    </div>
  );
}
