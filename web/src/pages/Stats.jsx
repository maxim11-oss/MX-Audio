import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { ago, playsText } from '../format.js';
import Friends from './Friends.jsx';
import Art from '../Art.jsx';
import { LastfmConnect, useLastfm } from './Lastfm.jsx';
import { Switch } from '../settings/parts.jsx';
import { watchLists } from '../social.js';
import { useTint } from '../tint.js';
import StatStory from '../StatStory.jsx';
import '../stats-recap.css';
import '../stats-clean.css';
import '../stats-spotify.css';
import '../stats-plus.css';
import '../stats-tops.css';
import { loadStats } from './stats/retry.js';
import { number, periodText, RECENT, useLastfmChoice } from './stats/common.js';
import { TimeChart, Heatmap } from './stats/Charts.jsx';
import { useLibraryImages } from './stats/useLibraryImages.js';
import { StatSheet } from './stats/StatSheet.jsx';
import { listenSeconds, heroImage } from './stats/statsMath.js';
import { RecapEntry } from './stats/Recap.jsx';
import { afterStats, markStatsSettled, rememberedStats, rememberFriends, rememberStats } from './stats/remembered.js';
import { firstScreenDone, firstScreenWhenCoversSettled } from '../startGate.js';
import { GroupStats } from './stats/GroupStats.jsx';
import { Backdrop } from './stats/Backdrop.jsx';
import { Bones, WaitHead } from './stats/Bones.jsx';
import { Hero } from './stats/Hero.jsx';
import { LateNote, useLate } from './stats/Late.jsx';
import { StatsHead } from './stats/StatsHead.jsx';
import { FriendsAside, useFolded, useRoomBeside } from './stats/FriendsAside.jsx';
import { myTops } from './stats/tops.js';
import { Tops } from './stats/Tops.jsx';
import { EASE, MS } from '../motion.js';

const WHO = [
  ['me', 'Ich'],
  ['friends', 'Freunde'],
];

// Eine Statistik aus zwei Quellen: Jellyfin weiß, wann und wie lange über diesen Server gehört wurde,
// Last.fm kennt zusätzlich alles, was anderswo lief.
export default function Stats({ open, onSearch, active, shown }) {
  const [range, setRange] = useState('7');
  // Neu laden, sobald die Seite wieder zu sehen ist (zurück vom Album, aus einem anderen Bereich, App wieder im
  // Vordergrund): Sie bleibt im Hintergrund geladen und zeigte sonst bis zum Neustart den Stand vom ersten Öffnen.
  // Dabei bleibt der alte Stand stehen, bis der neue da ist (kein Aufblitzen der Platzhalter).
  const [fresh, setFresh] = useState(0);
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current) setFresh((n) => n + 1);
    wasShown.current = shown;
  }, [shown]);
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && wasShown.current && setFresh((n) => n + 1);
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  // Hat die Statistik schon einen gemerkten Stand (localStorage), steht ihr erster Bildschirm sofort: Er gilt als fertig,
  // sobald die sichtbaren Cover da sind. Sonst meldet ihn die erste Antwort (unten).
  useEffect(() => (shown && rememberedStats('7') ? firstScreenWhenCoversSettled(200) : undefined), []); // eslint-disable-line react-hooks/exhaustive-deps
  const lastRange = useRef(range);
  // Die Seite bleibt im Hintergrund geladen: Bei jedem Öffnen beginnt sie wieder mit der Woche (Maxims Wunsch).
  // Zurück von einem Album aus der Statistik zählt nicht als Öffnen, der gewählte Zeitraum bleibt dann.
  useEffect(() => {
    if (active) setRange('7');
  }, [active]);
  const [who, setWho] = useState('me');
  const [state, setState] = useState(() => ({ range: '7', data: rememberedStats('7'), error: null }));
  // Der Zeitraum, dessen Zahlen gerade dastehen. Nach einer Wahl im Menü bleibt der alte stehen, bis die neuen da sind:
  // Die Seite springt nicht und wird nie leer. Alles, was Zahlen zeigt, rechnet mit view statt mit range.
  const view = state.range;
  const late = useLate(view !== range);
  const { status: lastfmStatus, reload: reloadLastfm } = useLastfm();
  const [withLastfm, setWithLastfm] = useLastfmChoice();
  // Last.fm zählt nur mit, wenn es verbunden ist und der Schalter im Kopf an ist
  const useFm = Boolean(lastfmStatus?.connected) && withLastfm;
  // Antworten von Last.fm je Konto und Zeitraum: Beim Wechsel steht nie die Zahl des einen neben der des anderen
  const [scrobblesBy, setScrobblesBy] = useState({});
  const fmUser = lastfmStatus?.username;
  const scrobbles = scrobblesBy[`${fmUser}|${view}`] || null;
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    let alive = true;
    // Neuer Zeitraum: gemerkter Stand sofort, sonst bleibt der bisherige stehen, bis die Antwort da ist. Nur aufgefrischt:
    // alter Stand bleibt, ein Fehler verdrängt ihn nicht
    const refresh = lastRange.current === range;
    lastRange.current = range;
    if (!refresh) {
      const kept = rememberedStats(range);
      setState((old) => (kept || !old.data ? { range, data: kept, error: null } : old));
    }
    loadStats(() => api(`/music/stats?range=${range}`), () => alive)
      .then((data) => {
        rememberStats(range, data);
        if (alive) setState({ range, data, error: null });
      })
      .catch((err) => alive && setState((old) => (old.data && old.range === range ? old : { range, data: null, error: err.message })))
      .finally(() => {
        // Startet die App in der Statistik, ist das ihr erster Bildschirm (startGate.js)
        markStatsSettled();
        firstScreenDone();
      });
    return () => {
      alive = false;
    };
  }, [range, fresh]);

  useEffect(() => {
    if (!useFm) return undefined;
    const key = `${fmUser}|${range}`;
    let alive = true;
    api(`/lastfm/overview?days=${range}`)
      .then((data) => alive && setScrobblesBy((old) => ({ ...old, [key]: data })))
      .catch((err) => alive && setScrobblesBy((old) => (old[key] && !old[key].error ? old : { ...old, [key]: { error: err.message } })));
    return () => {
      alive = false;
    };
  }, [range, useFm, fmUser, fresh]);

  const { data, error } = state;
  const fm = useFm && scrobbles && !scrobbles.error ? scrobbles : null;
  const [weeks, setWeeks] = useState(false); // Fenster „Wochen vergleichen“
  // Für den Reiter „Freunde“: alle Konten auf dem Server im selben Zeitraum
  const viewingFriends = useRef(false);
  useEffect(() => { viewingFriends.current = who === 'friends'; }, [who]);
  // Vergleich je Zeitraum; friendsView: der, der gerade dasteht (wie view oben)
  const [comparisons, setComparisons] = useState({});
  const [friendsView, setFriendsView] = useState(range);
  const [attempt, setAttempt] = useState(0);
  const comparison = comparisons[friendsView];
  const friends = comparison?.data || null;
  const friendsLate = useLate(friendsView !== range);
  if (friendsView !== range && (comparisons[range] || !friends)) setFriendsView(range);
  useEffect(() => {
    let alive = true;
    const load = () => loadStats(() => api(`/music/friends?range=${range}`), () => alive)
      .then((data) => {
        rememberFriends(range, data);
        if (alive) setComparisons((old) => ({ ...old, [range]: { data, error: null } }));
      })
      .catch((err) => alive && setComparisons((old) => ({ ...old, [range]: { data: old[range]?.data || null, error: err.message } })));
    afterStats(200).then(() => alive && load());
    const timer = setInterval(() => {
      if (wasShown.current && !document.hidden && viewingFriends.current) load();
    }, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [range, fresh, attempt]);
  const periodOf = (id) => periodText(id, data?.since);

  const lists = useMemo(() => myTops(data, fm), [data, fm]);
  // Einzelkünstler aus Sammeleinträgen und reine Last.fm-Einträge bekommen ihr Bild aus der Bibliothek
  const first = useMemo(() => lists.artists.slice(0, 1), [lists]);
  const artistPic = useLibraryImages('artists', first);
  // Hörzeit samt Last.fm (geschätzt, siehe listenSeconds)
  const listened = data ? (fm ? listenSeconds(data.seconds, data.plays, fm.plays) : { seconds: data.seconds, estimated: 0 }) : null;

  useEffect(() => watchLists(), []);
  const [leaving, setLeaving] = useState(false);
  const disconnect = async () => {
    setLeaving(false);
    await api('/lastfm/disconnect', { method: 'POST' });
    reloadLastfm();
  };

  const hasData = Boolean(data && (data.plays > 0 || fm?.artists.length > 0));
  // Der Kopf trägt die Farbe eines Covers: bei „Ich“ vom Top-Titel, bei „Freunde“ von dem, was bei einem Freund gerade
  // läuft, sonst vom gemeinsamen Top-Titel
  const groupReady = who === 'friends' && friends?.users?.length > 1 && friends.group?.top?.length > 0;
  const live = friends?.users?.find((u) => !u.me && u.now?.playing && !u.now.paused && u.now.item.hasImage)?.now.item;
  const together = live || friends?.group?.top?.find((t) => t.hasImage);
  const tintFrom = who === 'me' ? (hasData ? heroImage({ ...lists, artist: first[0] ? artistPic(first[0]) : null }) : null) : together?.albumId || null;
  const measured = useTint(tintFrom);
  // Bis die Farbe des neuen Covers gemessen ist, bleibt die alte stehen (sonst blitzte der Kopf kurz schwarz auf)
  const [tint, setTint] = useState(measured);
  if ((measured || !tintFrom) && tint !== measured) setTint(measured);
  const tinted = (who === 'me' && hasData) || groupReady;

  // Neue Zahlen und der Wechsel Ich/Freunde kommen weich herein
  const body = useRef(null);
  const shownView = `${who}|${who === 'me' ? view : friendsView}`;
  const lastView = useRef(shownView);
  useLayoutEffect(() => {
    if (lastView.current === shownView) return;
    lastView.current = shownView;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    body.current?.animate({ opacity: [0.35, 1] }, { duration: MS.slow, easing: EASE.out });
  }, [shownView]);

  // Breites Fenster: rechts daneben, was die Freunde hören, und die letzten Nachrichten
  const root = useRef(null);
  const beside = useRoomBeside(root);
  const [folded, toggleFolded] = useFolded();
  const again = () => setFresh((n) => n + 1);

  return (
    <div ref={root} className={`stats${tinted ? ' sx-tinted' : ''}`} style={tint ? { '--sx-tint': tint } : undefined}>
      <Backdrop color={tinted ? tint || (tintFrom ? null : 'var(--tint-none)') : null} />
      <div className={`sx-cols${beside ? ' beside' : ''}${beside && folded ? ' folded' : ''}`}>
      <div className="sx-main">
      <StatsHead label="Statistik von" tabs={WHO} tab={who} onTab={setWho} range={range} onRange={setRange} />

      <div ref={body} className={`sx-body${(who === 'me' ? late : friendsLate) ? ' late' : ''}`} aria-busy={(who === 'me' ? view : friendsView) !== range}>
      {who === 'friends' && friendsLate && <LateNote period={periodOf(range)} retry={() => setAttempt((n) => n + 1)} />}
      {/* Freunde: oben alle zusammen und die Rangliste, dann ihre Titel, Künstler und Alben, darunter der Geschmack */}
      {groupReady && <GroupStats answer={friends} range={friendsView} open={open} />}
      {who === 'friends' && <Friends key={friendsView} period={periodOf(friendsView)} open={open} lead={!groupReady} data={friends}
        error={comparison?.error || null}
        retry={() => { setComparisons((old) => ({ ...old, [range]: undefined })); setAttempt((n) => n + 1); }}
        onSharing={(sharing) => setComparisons((old) => old[friendsView]?.data ? { ...old, [friendsView]: { ...old[friendsView], data: { ...old[friendsView].data, sharing } } } : old)} />}
      {who === 'friends' && !friends && !comparison?.error && <Bones />}
      <div hidden={who !== 'me'}>
      {/* Immer eine Antwort: Meldung mit „Erneut versuchen“ bei Fehler, bei langer Wartezeit ein Hinweis */}
      {!data && <WaitHead error={error} retry={() => { setState((old) => ({ ...old, error: null })); again(); }}>Statistik wird berechnet …</WaitHead>}
      {data && data.plays === 0 && !fm?.artists.length && <WaitHead note="In diesem Zeitraum wurde keine gehörte Musik aufgezeichnet." />}
      {late && !hasData && data && <LateNote period={periodOf(range)} retry={again} />}
      {!data && !error && <Bones />}
      {hasData && (
        <>
          {/* Vorn steht nur, was Maxim sehen will: Minuten, Top-Titel, Top-Künstler, Top-Alben (25.12.) */}
          <Hero seconds={listened.seconds}>
            {late ? (
              <LateNote period={periodOf(range)} retry={again} />
            ) : (
              <>
                {playsText(Math.max(data.plays, fm?.plays || 0))} · {number.format(Math.max(data.tracks, fm?.totals?.tracks || 0))} Titel
              </>
            )}
          </Hero>
          {/* Die Meldungen von server/lastfm.js nennen Last.fm meist schon selbst */}
          {scrobbles?.error && <p className="widget-note">{/^Last\.fm\b/.test(scrobbles.error) ? scrobbles.error : `Last.fm: ${scrobbles.error}`}</p>}
          <Tops lists={lists} who="me" range={view} open={open} />
        </>
      )}
      {/* Ein Rückblick je Zeitraum, dieselben Jahreszahlen wie im Kopf. Jahr und Monat erst mit ihren eigenen Zahlen. Rechnet
          der neue Zeitraum noch, ist der alte Knopf gesperrt: Beim Wechsel verschwände er samt gerade geöffnetem Rückblick */}
      <div className="sx-recaps" inert={view !== range}>
        {hasData && view === 'year' && data.range === 'year' && <RecapEntry data={data} fm={fm} />}
        {/* Die letzte Woche bleibt erreichbar, auch wenn die neue noch leer ist. */}
        {view === '7' && <StatStory kind="week" data={String(data?.range) === '7' ? data : null} />}
        {hasData && view === 'month' && data.range === 'month' && <StatStory kind="month" data={data} />}
      </div>
      {hasData && (
        <button className="sx-weeks" onClick={() => setWeeks(true)}>
          Wochen vergleichen
        </button>
      )}
      {/* Last.fm mitzählen: nur bei verbundenem Konto, als Zeile mit Schalter */}
      {lastfmStatus?.connected && (
        <label className="stat-fm-row">
          <span>Last.fm mitzählen</span>
          <Switch checked={withLastfm} onChange={setWithLastfm} label="Last.fm mitzählen" />
        </label>
      )}
      {weeks && <StatSheet kind="minutes" lastfm={useFm} onClose={() => setWeeks(false)} />}
      {hasData && (
        <>
          {data.plays > 0 && <TimeChart key={view} stats={data} />}
          {data.plays > 0 && <Heatmap stats={data} />}

          {fm?.recent.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Zuletzt gehört</h2>
              </header>
              <ol className="plain-tracks with-art">
                {fm.recent.slice(0, RECENT).map((track, i) => (
                  <li key={`${track.at}-${track.name}-${i}`}>
                    <button onClick={() => onSearch(track.name)} title="In der Bibliothek suchen">
                      <Art src={track.image} />
                      <span className="track-title">
                        <strong>{track.name}</strong>
                        <small>{[track.artist, track.album].filter(Boolean).join(' · ')}</small>
                      </span>
                      <span className="dim">{track.now ? 'läuft gerade' : track.at ? ago(track.at) : ''}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      {lastfmStatus && !lastfmStatus.hidden && (
        <footer className="stats-sources">
          {lastfmStatus.connected ? (
            <p>
              {withLastfm && scrobbles?.error
                ? `Quelle: gerade nur dieser Server (Jellyfin). Last.fm als ${lastfmStatus.username} ist verbunden, liefert aber nichts (Meldung oben).`
                : withLastfm
                ? `Quellen: dieser Server (Jellyfin) und Last.fm als ${lastfmStatus.username}${fm ? ` (${number.format(fm.scrobbles)} Scrobbles insgesamt)` : ''}. Je Eintrag gilt die höhere der beiden Zahlen. Hörzeit und Diagramme kennen nur diesen Server.`
                : `Quelle: nur dieser Server (Jellyfin). Last.fm als ${lastfmStatus.username} ist verbunden, zählt aber gerade nicht mit.`}{' '}
              {leaving ? (
                <span className="set-confirm">
                  <button className="secondary danger" onClick={disconnect}>
                    Wirklich trennen
                  </button>
                  <button className="ghost" onClick={() => setLeaving(false)}>
                    Abbrechen
                  </button>
                </span>
              ) : (
                <button className="link" onClick={() => setLeaving(true)}>
                  Last.fm trennen
                </button>
              )}
            </p>
          ) : connecting ? (
            <LastfmConnect status={lastfmStatus} onConnected={reloadLastfm} purpose="Last.fm kennt auch, was du unterwegs und über andere Apps hörst." />
          ) : (
            <p>
              Quelle: dieser Server (Jellyfin).{' '}
              <button className="link" onClick={() => setConnecting(true)}>
                Last.fm dazunehmen
              </button>
            </p>
          )}
        </footer>
      )}
      </div>
      </div>
      </div>
      {beside && <FriendsAside open={open} folded={folded} onFold={toggleFolded} />}
      </div>
    </div>
  );
}
