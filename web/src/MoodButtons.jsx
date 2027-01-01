// Lernen, Autofahrt, Party: ein Tipp startet eine passende Reihe aus der Bibliothek (Auswahl: moods.js)
import { useEffect, useState } from 'react';
import { jf } from './api.js';
import { dayKey } from './format.js';
import { enoughForMood, MOOD_LIMIT, MOODS, moodGenres, moodQueue } from './moods.js';
import { toTrack, usePlayerActions } from './player.jsx';
import { store, stored } from './player/storage.js';
import { afterFirstScreenIn } from './startGate.js';
import { gentle, tasteTracks } from './taste.js';
import './mood-buttons.css';

// { day, ids: { lernen: [Genre-Kennungen], … } }: nur Stimmungen, für die es genug gibt. Die Knöpfe stehen damit beim nächsten
// Start sofort da; geprüft wird einmal am Tag, nach dem ersten Bildschirm.
const KEY = 'musikapp.moods';
const AUDIO = { includeItemTypes: 'Audio', recursive: true, fields: 'Genres', enableTotalRecordCount: false };
const kept = () => {
  const value = stored(KEY, null);
  return value?.ids && typeof value.ids === 'object' ? value : { day: '', ids: {} };
};

async function findMoods(alive) {
  const genres = (await jf('MusicGenres', { enableImages: false, enableUserData: false, enableTotalRecordCount: false })).Items;
  const ids = {};
  for (const mood of MOODS) {
    if (!alive()) return null;
    const found = moodGenres(mood, genres);
    if (!found.length) continue;
    const { Items } = await jf('Items', { ...AUDIO, genreIds: found.join(','), sortBy: 'Random', limit: 200, enableImages: false, enableUserData: false });
    if (enoughForMood(mood, Items)) ids[mood.id] = found;
  }
  return ids;
}

export function MoodButtons() {
  const player = usePlayerActions();
  const [ids, setIds] = useState(() => kept().ids);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    if (kept().day === dayKey()) return undefined;
    let alive = true;
    // Nach den Mixen (Home.jsx): Die Prüfung ist nicht eilig. Ohne Antwort bleibt der gemerkte Stand.
    const cancel = afterFirstScreenIn(1500, () => {
      findMoods(() => alive)
        .then((found) => {
          if (!alive || !found) return;
          store(KEY, { day: dayKey(), ids: found });
          setIds(found);
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
      cancel();
    };
  }, []);

  const play = async (mood) => {
    setBusy(mood.id);
    setProblem(null);
    try {
      const query = { ...AUDIO, genreIds: ids[mood.id].join(',') };
      const [any, known] = await Promise.all([
        jf('Items', { ...query, sortBy: 'Random', limit: 200 }),
        // Bekanntes dazu, damit es nicht nur Zufall ist; fehlt die Antwort, reicht der Rest
        jf('Items', { ...query, filters: 'IsPlayed', sortBy: 'Random', limit: 80 }).catch(() => ({ Items: [] })),
      ]);
      const list = gentle(moodQueue(mood, [...any.Items, ...known.Items], { tracks: tasteTracks(), limit: MOOD_LIMIT + 20 }), { enough: MOOD_LIMIT }).slice(0, MOOD_LIMIT);
      if (!list.length) throw new Error('Dazu ist gerade nichts zu finden.');
      player.playTracks(list.map(toTrack), 0, { shuffle: false, from: { label: 'Stimmung', name: mood.name } });
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(null);
    }
  };

  const shown = MOODS.filter((mood) => ids[mood.id]?.length);
  if (!shown.length) return null;
  return (
    <>
      <div className="chips mood-buttons" role="group" aria-label="Musik nach Stimmung">
        {shown.map((mood) => (
          <button key={mood.id} onClick={() => play(mood)} disabled={Boolean(busy)} aria-busy={busy === mood.id}>
            {mood.name}
          </button>
        ))}
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}
