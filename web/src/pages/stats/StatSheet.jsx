import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import Dialog from '../../Dialog.jsx';
import { recordError } from '../../errorLog.js';
import { WEEKDAYS_LONG, number, dayLabel } from './common.js';
import { weeksOf, AVERAGE_TRACK } from './statsMath.js';

// Was beim Antippen der Minuten-Kachel aufgeht: der Vergleich mit den Wochen davor
export function StatSheet({ kind, lastfm, onClose }) {
  const [weeks, setWeeks] = useState(null);
  useEffect(() => {
    if (kind !== 'minutes') return undefined;
    let alive = true;
    Promise.all([api('/music/stats?range=90'), lastfm ? api('/lastfm/weeks?count=8').catch(() => null) : null])
      .then(([data, fm]) => {
        const { weeks: server, previousSoFar } = weeksOf(data.perDay, 8);
        const average = data.plays > 0 ? data.seconds / data.plays : AVERAGE_TRACK;
        // Je Woche wie die Hörzeit oben: Server, dazu was Last.fm mehr gezählt hat
        const minutes = (seconds, plays, fmPlays) => Math.round((seconds + Math.max(0, (fmPlays || 0) - plays) * average) / 60);
        const fmWeeks = new Map((fm?.weeks || []).map((w) => [w.start, w.plays]));
        const list = server.map((w) => ({ start: w.start, minutes: minutes(w.seconds, w.plays, fmWeeks.get(w.start)) }));
        const before = minutes(previousSoFar.seconds, previousSoFar.plays, fm?.previousSoFar);
        // fm: ob Last.fm diesmal wirklich Zahlen geliefert hat (ohne Pro-Konto nicht), nur dann steht es im Text
        alive && setWeeks({ list, before, fm: Boolean(fm?.weeks?.length) });
      })
      .catch((err) => {
        recordError('Statistik: Wochenvergleich', err);
        if (alive) setWeeks({ list: [], before: 0 });
      });
    return () => {
      alive = false;
    };
  }, [kind, lastfm]);
  let title;
  let body;
  if (kind === 'minutes') {
    title = 'Gehörte Minuten';
    if (!weeks) body = <p className="widget-note">Wird berechnet …</p>;
    else if (!weeks.list.length) body = <p className="widget-note">Die Wochen ließen sich gerade nicht laden.</p>;
    else {
      const list = weeks.list;
      const now = list.at(-1);
      // Verglichen mit der Vorwoche bis zum selben Wochentag
      const change = weeks.before ? Math.round(((now.minutes - weeks.before) / weeks.before) * 100) : null;
      const max = Math.max(1, ...list.map((w) => w.minutes));
      body = (
        <>
          <p className="stat-sheet-lead">
            <strong>{number.format(now.minutes)}</strong> Minuten diese Woche
            {change !== null && (
              <span className={change >= 0 ? 'up' : 'down'}>
                {change >= 0 ? '+' : ''}
                {change} % zur Vorwoche bis {WEEKDAYS_LONG[(new Date().getDay() + 6) % 7]}
              </span>
            )}
          </p>
          <ol className="week-bars" aria-label="Minuten je Woche">
            {list.map((week, i) => (
              <li key={week.start} className={i === list.length - 1 ? 'now' : undefined} title={`Woche ab ${dayLabel(week.start, { day: 'numeric', month: 'long' })}: ${number.format(week.minutes)} Min.`}>
                <span className="week-value">{number.format(week.minutes)}</span>
                <i style={{ height: `${Math.max(2, (week.minutes / max) * 100)}%` }} />
                <small>{i === list.length - 1 ? 'Diese' : dayLabel(week.start, { day: 'numeric', month: 'numeric' })}</small>
              </li>
            ))}
          </ol>
          <p className="dim stat-sheet-note">
            {weeks.fm ? 'Server und Last.fm, Montag bis Sonntag. Was nur Last.fm kennt, mit durchschnittlicher Titellänge gerechnet.' : 'Was über deinen Server lief, Montag bis Sonntag.'}
          </p>
        </>
      );
    }
  }
  return (
    <Dialog className="picker stat-sheet" label={title} onClose={onClose} closeOnBackdrop focusSelf>
      <div className="picker-body">
        <h2>{title}</h2>
        {body}
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}
