import { useState } from 'react';
import './week-reminder.css';

// Hinweis auf der Startseite, wenn die Woche fast rum ist: „Deine Woche in Bildern“ führt in die Statistik, wo die Bilder
// fertig gezeichnet warten (StatStory.jsx). Einmal geöffnet oder weggetippt, kommt er erst in der nächsten Woche wieder.

// Kalenderwoche nach ISO 8601 (Donnerstag entscheidet über das Jahr)
export function isoWeek(date) {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  return { week: Math.ceil(((day - yearStart) / 86400000 + 1) / 7), year: day.getUTCFullYear() };
}

// Soll der Hinweis zu dieser Zeit erscheinen? now ist ein Date in Ortszeit. getDay(): 0 = Sonntag … 6 = Samstag
// Sonntag ab 18 Uhr: Die Woche ist fast voll, um Mitternacht beginnt schon die nächste (leere) Woche
export function sleeveDue(now) {
  return now.getDay() === 0 && now.getHours() >= 18;
}

const KEY = 'musikapp.weekReminder';
const weekKey = (now) => {
  const { week, year } = isoWeek(now);
  return `${year}-${week}`;
};
function dismissed(now) {
  try {
    return localStorage.getItem(KEY) === weekKey(now);
  } catch {
    return false;
  }
}
function dismiss(now) {
  try {
    localStorage.setItem(KEY, weekKey(now));
  } catch {
    // ohne Speicher kommt der Hinweis beim nächsten Start wieder, mehr nicht
  }
}

export default function WeekReminder({ onOpen }) {
  const [now] = useState(() => new Date());
  const [gone, setGone] = useState(() => dismissed(now));
  if (gone || !sleeveDue(now)) return null;
  const close = () => {
    dismiss(now);
    setGone(true);
  };
  return (
    <div className="week-reminder">
      <button
        className="week-reminder-main"
        onClick={() => {
          close();
          onOpen();
        }}
      >
        <strong>KW {isoWeek(now).week} ist fast rum</strong>
        <small>Deine Woche in Bildern ansehen und teilen</small>
      </button>
      <button className="ghost week-reminder-close" onClick={close} aria-label="Hinweis für diese Woche ausblenden">
        Später
      </button>
    </div>
  );
}
