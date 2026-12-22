import { lazy, Suspense, useEffect, useState } from 'react';
import { isoWeek, weekSpan } from '../../server/week.js';
import { Icon } from './icons.jsx';
import { createTakt } from './takt.js';
import './week-reminder.css';

const WeeklyStory = lazy(() => import('./StatStory.jsx').then((module) => ({ default: module.StatStoryDialog })));

const KEY = 'musikapp.weekReminder';
const HOUR = 60 * 60000;
const QUARTER = 15 * 60000;
function dismissed() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function dismiss(key) {
  try {
    localStorage.setItem(KEY, key);
  } catch {
    // ohne Speicher kommt der Hinweis beim nächsten Start wieder, mehr nicht
  }
}

function reminderWeek() {
  const now = new Date();
  // Am Sonntag schon erreichbar. Montag zeigt der Hinweis auf die nun abgeschlossene Woche.
  const previous = now.getDay() === 1;
  if (!previous && (now.getDay() !== 0 || now.getHours() < 18)) return null;
  const { week, year } = isoWeek(weekSpan('7', now, previous).start);
  return { key: `${year}-${week}`, week, previous };
}

export default function WeekReminder() {
  const [hint, setHint] = useState(reminderWeek);
  const [hiddenKey, setHiddenKey] = useState(dismissed);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    const refresh = () => {
      const next = reminderWeek();
      setHint((old) => old?.key === next?.key && old?.previous === next?.previous ? old : next);
    };
    // Der Hinweis wechselt nur zur vollen Stunde (So 18 Uhr, Mo und Di 0 Uhr). Höchstens eine Viertelstunde schlafen: Nach
    // dem Ruhezustand des Rechners geht ein langer Zeitgeber nach. Verborgen ruht er, die Rückkehr prüft ohnehin.
    const takt = createTakt({ nextIn: () => (document.hidden ? null : Math.min(QUARTER, HOUR - (Date.now() % HOUR) + 500)), tick: refresh });
    const onVisibility = () => {
      refresh();
      takt.plan();
    };
    takt.plan();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      takt.stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  const hide = () => {
    dismiss(hint.key);
    setHiddenKey(hint.key);
  };
  return (
    <>
      {hint && hiddenKey !== hint.key && (
        <div className="week-reminder">
          <button className="week-reminder-main" onClick={() => setOpen(hint)} aria-haspopup="dialog">
            <Icon name="stats" size={26} />
            <span>
              <strong>Wochenrückblick</strong>
              <small>Dein Rückblick auf KW {hint.week}</small>
            </span>
          </button>
          <button className="ghost week-reminder-close" onClick={hide} aria-label="Hinweis für diese Woche ausblenden">Später</button>
        </div>
      )}
      {open && (
        <Suspense fallback={null}>
          <WeeklyStory previous={open.previous} onClose={() => setOpen(null)} />
        </Suspense>
      )}
    </>
  );
}
