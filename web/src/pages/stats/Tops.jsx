import { useMemo } from 'react';
import { useWho } from '../music/PlaysWho.jsx';
import { KINDS, keyOf, TOP_TITLES } from './tops.js';
import { TopRow } from './TopRow.jsx';
import { useLibraryImages } from './useLibraryImages.js';
import { itemOf, useItems, useTopActions } from './useTops.js';

// Am Handy zeigt die wischbare Reihe zehn Künstler und Alben, breit stehen je fünf Plätze untereinander (stats-tops.css)
const SHOWN = { tracks: 5, artists: 10, albums: 10 };

// Top-Titel, Top-Künstler und Top-Alben: am Handy untereinander, breit als drei Spalten. few: am Handy nur drei Titel
export function Tops({ lists, who, range, open, meId, few }) {
  const shown = useMemo(() => Object.fromEntries(KINDS.map(([kind]) => [kind, lists[kind].slice(0, SHOWN[kind])])), [lists]);
  const group = who === 'friends';
  // Die Listen der Freunde kommen vollständig aus der Bibliothek, da gibt es nichts nachzuschlagen
  const none = group ? 'none' : null;
  const images = {
    tracks: useLibraryImages(none || 'tracks', shown.tracks),
    artists: useLibraryImages(none || 'artists', shown.artists),
    albums: useLibraryImages(none || 'albums', shown.albums),
  };
  const { items } = useItems(shown.tracks);
  const { now, pick } = useTopActions({ tracks: shown.tracks, items, open, name: group ? 'Eure Top-Titel' : 'Top-Titel' });
  const [whoBox, showWho] = useWho();
  return (
    <div className="tops-box">
      <div className={few ? 'tops few' : 'tops'}>
        {KINDS.filter(([kind]) => shown[kind].length > 0).map(([kind]) => (
          <section key={kind} className={`top-block of-${kind}`}>
            <header>
              <h2 className="section-title">{TOP_TITLES[kind]}</h2>
              {lists[kind].length > (few && kind === 'tracks' ? 3 : 5) && (
                <button className="ghost" onClick={() => open({ type: 'stats-top', id: who, who, kind, range })} aria-label={`Alle ${TOP_TITLES[kind]} anzeigen`}>
                  Alle<span className="top-more"> anzeigen</span>
                </button>
              )}
            </header>
            <ol className="top-list">
              {shown[kind].map((raw) => [raw, images[kind](raw)]).map(([raw, entry], i) => (
                <TopRow key={keyOf(raw)} kind={kind} entry={entry} place={i + 1} size={360} item={kind === 'tracks' ? itemOf(items, entry) : null} now={now} onPick={pick(kind, entry)} showWho={showWho} range={range} group={group} meId={meId} />
              ))}
            </ol>
          </section>
        ))}
      </div>
      {whoBox}
    </div>
  );
}
