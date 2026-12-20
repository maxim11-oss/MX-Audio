import { memo, useLayoutEffect, useRef, useState } from 'react';
import { calm } from '../util.js';
import { Icon } from '../icons.jsx';
import { useActiveLine, useLyricsData } from '../lyricsData.js';
import { usePlayer } from '../player.jsx';
import { Upcoming } from './Upcoming.jsx';

// Eine Zeile des Songtexts: gemerkt, damit beim Weiterrücken nur die beiden Zeilen neu entstehen, die sich ändern,
// statt alle vier Mal pro Sekunde
const LyricLine = memo(function LyricLine({ line, past, current, seek }) {
  return (
    <button className={past ? 'past' : ''} aria-current={current ? 'true' : undefined} onClick={() => seek(line.at)}>
      {line.text || <Icon name="musik" size={22} />}
    </button>
  );
});

// Songtext, der mit der Musik mitläuft. Ein Klick auf eine Zeile springt dorthin.
// fill: Der Songtext hat eine große Fläche für sich (PC und Tablet im großen Player). Gibt es keinen, steht dort
// statt einer leeren Seite ein Hinweis mit der Warteschlange darunter.
// anchor: wie weit unten im Feld die laufende Zeile steht (Anteil der Höhe)
export function Lyrics({ track, fill = false, go, anchor = 0.4 }) {
  const { seek, queue, index } = usePlayer();
  // Erneut suchen: fragt an der Ablage des Servers vorbei noch einmal bei Jellyfin und LrcLib nach
  const [attempt, setAttempt] = useState(0);
  const boxRef = useRef(null);
  const state = useLyricsData(track, attempt);
  const active = useActiveLine(state);

  const last = useRef(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const line = box?.querySelector('[aria-current="true"]');
    const previous = last.current;
    last.current = line ? active : null;
    if (!line) {
      if (box && active === -1) box.scrollTop = 0;
      return;
    }
    // Am Handy beim Öffnen und bei weiten Sprüngen direkt aufsetzen. Nur beim Mitlesen gleiten.
    const phone = window.matchMedia('(max-width: 760px)').matches;
    const jump = phone && (previous === null || Math.abs(active - previous) > 1 || calm());
    box.scrollTo({ top: line.offsetTop - box.clientHeight * anchor + line.clientHeight / 2, behavior: jump ? 'instant' : 'smooth' });
  }, [active, state.status, anchor]);

  if (state.status === 'loading') return <p className="np-empty">Songtext wird geladen …</p>;
  if (state.status === 'none' && fill) {
    const hasNext = index + 1 < queue.length;
    return (
      <div className="np-nolyrics">
        <div className="np-nolyrics-card">
          <span className="np-nolyrics-icon" aria-hidden="true">
            <Icon name="musik" size={30} />
          </span>
          <strong>Kein Songtext für diesen Titel</strong>
          <small>Weder Jellyfin noch LrcLib haben einen.</small>
          <button className="link" onClick={() => setAttempt((n) => n + 1)}>
            Erneut suchen
          </button>
        </div>
        {hasNext && (
          <>
            <h3 className="np-nolyrics-title">Als Nächstes</h3>
            <Upcoming go={go} />
          </>
        )}
      </div>
    );
  }
  if (state.status === 'none') {
    return (
      <p className="np-empty">
        Zu diesem Titel gibt es keinen Songtext, weder in Jellyfin noch bei LrcLib.{' '}
        <button className="link" onClick={() => setAttempt((n) => n + 1)}>
          Erneut suchen
        </button>
      </p>
    );
  }

  return (
    <div ref={boxRef} className={state.synced ? 'np-lyrics synced' : 'np-lyrics'} tabIndex={0} aria-label="Songtext">
      {state.lines.map((line, i) =>
        state.synced ? (
          <LyricLine key={i} line={line} past={i < active} current={i === active} seek={seek} />
        ) : (
          <p key={i}>{line.text || ' '}</p>
        )
      )}
    </div>
  );
}
