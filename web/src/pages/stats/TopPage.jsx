import '../../stats-clean.css';
import '../../stats-spotify.css';
import '../../stats-plus.css';
import '../../stats-tops.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api.js';
import { Icon } from '../../icons.jsx';
import { useNarrow } from '../../narrow.js';
import { useTint } from '../../tint.js';
import Waiting from '../../Waiting.jsx';
import { useLastfm } from '../Lastfm.jsx';
import { usePlayToggle } from '../music/PlayButtons.jsx';
import { useWho } from '../music/PlaysWho.jsx';
import { TrackList } from '../music/TrackList.jsx';
import { Backdrop } from './Backdrop.jsx';
import { periodText, useLastfmChoice } from './common.js';
import { FriendsAside, useRoomBeside } from './FriendsAside.jsx';
import { LateNote, useLate } from './Late.jsx';
import { rememberedFriends, rememberedStats, rememberFriends, rememberStats } from './remembered.js';
import { loadStats } from './retry.js';
import { StatsHead } from './StatsHead.jsx';
import { groupTops, keyOf, KINDS, myTops, pictureOf, TOP_TITLES } from './tops.js';
import { TopRow } from './TopRow.jsx';
import { useLibraryImages } from './useLibraryImages.js';
import { itemOf, useItems, useTopActions } from './useTops.js';

// „Alle anzeigen“ aus der Statistik: eine ganze Rangliste als eigene Seite im Zurück-Stapel (Maxim 25.12.). Am Handy
// Zeilen mit großem ersten Platz, am PC die Titel als Tabelle. Reiter und Zeitraum lassen sich hier umstellen.

// Reiter und Zeitraum je geöffneter Seite: Wer von hier ein Album öffnet und zurückkommt, steht wieder an derselben Stelle
const chosen = new WeakMap();

// Zahlen eines Zeitraums, der gemerkte Stand sofort. Bis der neue da ist, bleibt der alte stehen.
function useAnswer(group, range) {
  const kept = group ? rememberedFriends : rememberedStats;
  const [state, setState] = useState(() => ({ range, data: kept(range), error: null }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    const known = kept(range);
    setState((old) => (known || !old.data ? { range, data: known, error: null } : { ...old, error: null }));
    loadStats(() => api(`/music/${group ? 'friends' : 'stats'}?range=${range}`), () => alive)
      .then((data) => {
        (group ? rememberFriends : rememberStats)(range, data);
        if (alive) setState({ range, data, error: null });
      })
      .catch((err) => alive && setState((old) => (old.data && old.range === range ? old : { range, data: null, error: err.message })));
    return () => {
      alive = false;
    };
  }, [group, range, kept, attempt]);
  return [state, () => setAttempt((n) => n + 1)];
}

// Was Last.fm im selben Zeitraum gezählt hat, wie auf der Statistikseite (nur verbunden und eingeschaltet)
function useScrobbles(on, range) {
  const { status } = useLastfm();
  const [wanted] = useLastfmChoice();
  const active = on && wanted && Boolean(status?.connected);
  const [found, setFound] = useState({ range: null, data: null });
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    api(`/lastfm/overview?days=${range}`)
      .then((data) => alive && setFound({ range, data }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active, range]);
  return active && found.range === range ? found.data : null;
}

function PlayAll({ from, start }) {
  const [on, press] = usePlayToggle(from, start);
  return (
    <button className="play-btn top-play" onClick={press} aria-label={on ? 'Pause' : 'Alle abspielen'}>
      <Icon name={on ? 'pause' : 'play'} size={22} />
    </button>
  );
}

export default function TopPage({ view, open }) {
  const group = view.who === 'friends';
  const [choice, setChoice] = useState(() => chosen.get(view) || { kind: view.kind, range: view.range });
  const choose = (patch) =>
    setChoice((old) => {
      const next = { ...old, ...patch };
      chosen.set(view, next);
      return next;
    });
  const { kind, range } = choice;
  const [{ range: shownRange, data, error }, retry] = useAnswer(group, range);
  const fm = useScrobbles(!group, shownRange);
  const late = useLate(shownRange !== range);
  const lists = useMemo(() => (group ? groupTops(data) : myTops(data, fm)), [group, data, fm]);
  const { items, ready } = useItems(lists.tracks);
  const title = (group ? 'Eure ' : '') + TOP_TITLES[kind];
  const { now, from, playFrom, pick } = useTopActions({ tracks: lists.tracks, items, open, name: group ? 'Eure Top-Titel' : 'Top-Titel' });
  const image = useLibraryImages(group ? 'none' : kind, lists[kind]);
  const [whoBox, showWho] = useWho();
  const rows = lists[kind];

  // Titel am PC als Tabelle mit Album und Dauer. Nur bei Last.fm Gezähltes hat beides nicht und steht darunter als Zeile
  const narrow = useNarrow();
  const table = kind === 'tracks' && !narrow;
  const songs = useMemo(() => lists.tracks.map((t) => itemOf(items, t)).filter(Boolean), [lists, items]);
  const plays = useMemo(() => Object.fromEntries(lists.tracks.map((t) => [t.item?.Id || t.id, t.plays])), [lists]);
  const rest = table ? rows.filter((t) => ready && !itemOf(items, t)) : rows;

  const lead = rows[0] ? pictureOf(kind, image(rows[0])) : null;
  const tintFrom = lead?.id || lead?.src || null;
  const measured = useTint(tintFrom);
  // Bis die Farbe des neuen Bildes gemessen ist, bleibt die alte stehen
  const [tint, setTint] = useState(measured);
  if ((measured || !tintFrom) && tint !== measured) setTint(measured);

  const root = useRef(null);
  const beside = useRoomBeside(root);
  return (
    <div ref={root} className="stats top-page sx-tinted">
      <Backdrop color={tint || (tintFrom ? null : 'var(--tint-none)')} />
      <div className={beside ? 'sx-cols beside' : 'sx-cols'}>
        <div className="sx-main">
          <header className="top-title">
            <h1>{title}</h1>
            {kind === 'tracks' && songs.length > 0 && <PlayAll from={from} start={() => playFrom(null)} />}
          </header>
          <StatsHead label="Rangliste" tabs={KINDS} tab={kind} onTab={(id) => choose({ kind: id })} range={range} onRange={(id) => choose({ range: id })} />
          {late && data && <LateNote period={periodText(range, group ? null : data.since)} retry={retry} />}
          {!data && <Waiting error={error} retry={retry}>Rangliste wird berechnet …</Waiting>}
          {data && !rows.length && <p className="widget-note">In diesem Zeitraum gibt es dazu noch nichts.</p>}
          <div key={`${kind}-${shownRange}`} className={late ? 'top-all late' : 'top-all'} aria-busy={shownRange !== range}>
            {table && songs.length > 0 && <TrackList items={songs} showAlbum showPlays plays={plays} table from={from} />}
            {rest.length > 0 && (
              <ol className={table ? 'top-list rest' : 'top-list'}>
                {rest.map((raw) => {
                  const entry = image(raw);
                  return <TopRow key={keyOf(raw)} kind={kind} entry={entry} place={rows.indexOf(raw) + 1} item={kind === 'tracks' ? itemOf(items, entry) : null} now={now} onPick={pick(kind, entry)} showWho={showWho} range={shownRange} group={group} meId={group ? data?.users?.find((u) => u.me)?.id : null} />;
                })}
              </ol>
            )}
          </div>
        </div>
        {beside && <FriendsAside open={open} />}
      </div>
      {whoBox}
    </div>
  );
}
