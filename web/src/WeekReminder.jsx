import { lazy, Suspense, useEffect, useState } from 'react';
import { isoWeek, weekSpan } from '../../server/week.js';
import { Icon } from './icons.jsx';
import './week-reminder.css';

const WeeklyStory = lazy(() => import('./StatStory.jsx').then((module) => ({ default: module.StatStoryDialog })));

const KEY = 'musikapp.weekReminder';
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
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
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
