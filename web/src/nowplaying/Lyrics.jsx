import { memo, useMemo, useRef, useState } from 'react';
import { pauseDot, plainLines, timedLines } from '../lyricsFlow.js';
import { useActiveLine, useLyricsData } from '../lyricsData.js';
import { usePlayerActions, usePlayerValue, useProgress } from '../player.jsx';
import { Upcoming } from './Upcoming.jsx';
import { useLyricsFollow } from './useLyricsFollow.js';

// Drei Punkte, die sich über das Zwischenspiel füllen: Man sieht, wann der Gesang wieder einsetzt. Nur die laufende
// Pause liest die Stelle im Titel mit.
function Dots({ line }) {
  const { position } = useProgress();
  return [0, 1, 2].map((n) => <i key={n} style={{ opacity: 0.3 + 0.7 * pauseDot(line, position, n) }} />);
}

// Eine Zeile des Songtexts: gemerkt, damit beim Weiterrücken nur die Zeilen neu entstehen, deren Stufe sich ändert,
// statt alle vier Mal pro Sekunde. tone: now (läuft), next (kommt gleich), far (später), past (vorbei)
const LyricLine = memo(function LyricLine({ line, i, tone, jump }) {
  const now = tone === 'now';
  return (
    <button
      type="button"
      className={['ly-line', line.pause && 'ly-pause', line.gap && 'ly-gap', line.long && 'ly-long'].filter(Boolean).join(' ')}
      data-tone={tone}
      aria-current={now ? 'true' : undefined}
      aria-label={line.pause ? 'Zwischenspiel' : undefined}
      onClick={() => jump.current(i)}
    >
      {!line.pause ? line.text : now ? <Dots line={line} /> : [0, 1, 2].map((n) => <i key={n} />)}
    </button>
  );
});

function TimedLyrics({ state, track, anchor }) {
  const { seek } = usePlayerActions();
  const playing = usePlayerValue((p) => p.playing);
  const boxRef = useRef(null);
  const shown = useMemo(() => ({ synced: true, lines: timedLines(state.lines, track.durationMs / 1000) }), [state, track.durationMs]);
  const active = useActiveLine(shown);
  const resume = useLyricsFollow(boxRef, { active, anchor, playing, ready: true });
  const jump = useRef(null);
  jump.current = (i) => {
    resume(i);
    seek(shown.lines[i].at);
  };
  return (
    <div ref={boxRef} className="np-lyrics timed" tabIndex={0} role="group" aria-label="Songtext">
      {shown.lines.map((line, i) => (
        <LyricLine key={i} line={line} i={i} tone={i === active ? 'now' : i < active ? 'past' : i === active + 1 ? 'next' : 'far'} jump={jump} />
      ))}
    </div>
  );
}

function PlainLyrics({ lines }) {
  return (
    <div className="np-lyrics plain" tabIndex={0} role="group" aria-label="Songtext">
      <small className="ly-note">Dieser Songtext hat keine Zeiten und läuft nicht mit.</small>
      {lines.map((line, i) => (
        <div key={i} className={line.gap ? 'ly-text ly-gap' : 'ly-text'}>
          {line.text}
        </div>
      ))}
    </div>
  );
}

// Kein Songtext oder keine Verbindung: steht dort, wo sonst die Zeilen stehen, auf derselben Kante
function NoLyrics({ failed, retry }) {
  return (
    <div className="ly-none">
      <strong>{failed ? 'Songtext nicht geladen' : 'Kein Songtext für diesen Titel'}</strong>
      <small>{failed ? 'Der Server hat nicht geantwortet.' : 'Weder Jellyfin noch LrcLib haben einen.'}</small>
      <button type="button" className="link" onClick={retry}>
        {failed ? 'Noch einmal laden' : 'Erneut suchen'}
      </button>
    </div>
  );
}

// Songtext, der mit der Musik mitläuft. Ein Klick auf eine Zeile springt dorthin.
// fill: Der Songtext hat eine große Fläche für sich (PC und Tablet im großen Player). Gibt es keinen, steht dort
// statt einer leeren Seite ein Hinweis mit der Warteschlange darunter.
// anchor: wie weit unten im Feld die laufende Zeile steht (Anteil der Höhe)
export function Lyrics({ track, fill = false, go, anchor = 0.4 }) {
  const hasNext = usePlayerValue((p) => p.index + 1 < p.queue.length);
  // Erneut suchen: fragt an der Ablage des Servers vorbei noch einmal bei Jellyfin und LrcLib nach
  const [attempt, setAttempt] = useState(0);
  const state = useLyricsData(track, attempt);
  const plain = useMemo(() => plainLines(state.lines), [state]);

  if (state.status === 'loading') {
    return (
      <div className="ly-wait" role="status" aria-label="Songtext wird geladen">
        <div className="skeleton">
          {[72, 58, 84, 46, 66].map((width) => (
            <b key={width} style={{ width: `${width}%` }} />
          ))}
        </div>
      </div>
    );
  }
  if (!plain.length) {
    const none = <NoLyrics failed={state.failed} retry={() => setAttempt((n) => n + 1)} />;
    if (!fill) return none;
    return (
      <div className="np-nolyrics">
        {none}
        {hasNext && <Upcoming go={go} now={false} />}
      </div>
    );
  }
  return state.synced ? <TimedLyrics state={state} track={track} anchor={anchor} /> : <PlainLyrics lines={plain} />;
}
