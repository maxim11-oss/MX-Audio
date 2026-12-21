import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import { ago, playsText, span } from '../format.js';
import Friends from './Friends.jsx';
import Art from '../Art.jsx';
import { LastfmConnect, useLastfm } from './Lastfm.jsx';
import { MyAvatar } from '../MyAvatar.jsx';
import Menu from '../Menu.jsx';
import { Icon } from '../icons.jsx';
import { Switch } from '../settings/parts.jsx';
import { showProfile, useFriends, watchLists } from '../social.js';
import { useTint } from '../tint.js';
import Waiting from '../Waiting.jsx';
import StatStory from '../StatStory.jsx';
import '../stats-recap.css';
import '../stats-clean.css';
import '../stats-spotify.css';
import '../stats-plus.css';
import { loadStats } from './stats/retry.js';
import { mergeVersions } from '../sameSong.js';
import { songWho, useWho, whoProps } from './music/PlaysWho.jsx';
import { RANGES, number, useLastfmChoice, ROW, SHORT, minutesOf, dayLabel, lastUserName } from './stats/common.js';
import { TimeChart, Heatmap } from './stats/Charts.jsx';
import { useLibraryImages } from './stats/useLibraryImages.js';
import { Face, MyWho } from './stats/People.jsx';
import { StatPage } from './stats/StatPage.jsx';
import { StatSheet } from './stats/StatSheet.jsx';
import { combine, splitGroups, listenSeconds, timeOf, sources, heroImage } from './stats/statsMath.js';
import { RecapEntry } from './stats/Recap.jsx';
import { afterStats, markStatsSettled, rememberedStats, rememberStats } from './stats/remembered.js';
import { firstScreenDone, firstScreenWhenCoversSettled } from '../startGate.js';
import { GroupStats } from './stats/GroupStats.jsx';
import { Backdrop } from './stats/Backdrop.jsx';
import { Bones, WaitHead } from './stats/Bones.jsx';
import { Plays } from './stats/Plays.jsx';
import { EASE, MS } from '../motion.js';
import { fold } from './stats/coverKey.js';

// Erst nach einem Moment wahr: Kommen die neuen Zahlen schnell, ändert sich bis dahin nichts am Bild
function useLate(on, ms = 250) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setTimeout(() => setLate(true), ms);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [on, ms]);
  return on && late;
}

// Steht über den alten Zahlen, solange der gewählte Zeitraum noch rechnet; nach langem Warten mit „Erneut versuchen“
function LateNote({ range, periodOf, retry }) {
  return (
    <div className="sx-late">
      <Waiting retry={retry}>Musik {range === 'all' ? 'insgesamt' : periodOf(range)} wird berechnet …</Waiting>
    </div>
  );
}

// Eine Statistik aus zwei Quellen: Jellyfin weiß, wann und wie lange über diesen Server gehört wurde,
// Last.fm kennt zusätzlich alles, was anderswo lief.
export default function Stats({ open, TrackList, onSearch, active, shown }) {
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
  const [sheet, setSheet] = useState(null); // 'minutes' | 'tracks' | 'artists' | 'albums'
  // Für „Top-Songs mit Freunden“: alle Konten auf dem Server im selben Zeitraum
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
      .then((data) => alive && setComparisons((old) => ({ ...old, [range]: { data, error: null } })))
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
  const periodOf = (id) => ({ 7: 'diese Woche', 14: 'letzte und diese Woche', 60: 'in den letzten 60 Tagen', 30: 'in den letzten 30 Tagen', month: 'diesen Monat', year: 'dieses Jahr', 90: 'in den letzten 90 Tagen', 365: 'im letzten Jahr', all: data?.since ? `seit ${dayLabel(data.since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'insgesamt' })[id];
  const period = periodOf(view);

  const artists = useMemo(() => combine(splitGroups((data?.topArtists || []).map((a) => ({ ...a }))), splitGroups((fm?.artists || []).map((a) => ({ name: a.name, plays: a.plays }))), (a) => fold(a.name)).slice(0, 10), [data, fm]);
  // Einzelkünstler aus Sammeleinträgen und reine Last.fm-Einträge bekommen ihr Bild aus der Bibliothek
  const artistPic = useLibraryImages('artists', artists);
  // Hörzeit samt Last.fm (geschätzt, siehe listenSeconds)
  const listened = data ? (fm ? listenSeconds(data.seconds, data.plays, fm.plays) : { seconds: data.seconds, estimated: 0 }) : null;
  const albums = useMemo(
    () => combine((data?.topAlbums || []).map((a) => ({ ...a })), (fm?.albums || []).map((a) => ({ name: a.name, artist: a.artist, plays: a.plays, image: a.image })), (a) => `${fold(a.name)}|${fold(a.artist)}`).slice(0, 12),
    [data, fm]
  );
  // Titel: was auf dem Server liegt, bleibt abspielbar; nur bei Last.fm Gezähltes steht darunter
  const tracks = useMemo(() => {
    // Single und Album zählen als ein Song (sameSong.js), wie Herz und Wiedergaben-Spalte
    const server = mergeVersions(data?.topTracks || [], (t) => t.item).map((t) => ({ name: t.item.Name, artist: t.item.Artists?.[0] || t.item.AlbumArtist || '', plays: t.plays, item: t.item }));
    // Last.fm kennt oft nur einen der Künstler („Kalman Chodakiewitz“ statt „Petite Meller, Kalman …“):
    // gleicher Titel und der Künstler steckt im Eintrag vom Server, dann ist es derselbe
    const lastfm = (fm?.tracks || []).map((t) => {
      const same = server.find((s) => fold(s.name) === fold(t.name) && fold(s.item.Artists?.join(' ') || s.artist).includes(fold(t.artist)));
      return { name: t.name, artist: same ? same.artist : t.artist, plays: t.plays };
    });
    // Last.fm führt denselben Titel manchmal unter zwei Künstlern (je nachdem, wer gescrobbelt hat): bei längeren
    // Titeln zählt gleicher Name als derselbe Titel, die Wiedergaben werden zusammengezählt
    const merged = [];
    for (const entry of combine(server, lastfm, (t) => `${fold(t.name)}|${fold(t.artist)}`)) {
      const twin = !entry.item && fold(entry.name).length >= 8 && merged.find((m) => !m.item && fold(m.name) === fold(entry.name));
      if (twin) {
        twin.plays += entry.plays;
        twin.lastfm += entry.lastfm;
        if (!twin.artist.includes(entry.artist)) twin.artist = `${twin.artist}, ${entry.artist}`;
      } else merged.push({ ...entry });
    }
    return merged.sort((a, b) => b.plays - a.plays).slice(0, 12);
  }, [data, fm]);
  const playable = tracks.filter((t) => t.item);
  const elsewhere = tracks.filter((t) => !t.item);
  const plays = useMemo(() => Object.fromEntries(playable.map((t) => [t.item.Id, t.plays])), [playable]);
  // Auf der Seite selbst nur die ersten Einträge, die ganze Liste steht hinter „Alle anzeigen“
  const shownPlayable = playable.slice(0, SHORT.tracks);
  const shownElsewhere = elsewhere.slice(0, Math.max(0, SHORT.tracks - shownPlayable.length));

  const { friends: myFriends } = useFriends();
  useEffect(() => watchLists(), []);
  const [whoBox, showWho] = useWho();
  const [leaving, setLeaving] = useState(false);
  const disconnect = async () => {
    setLeaving(false);
    await api('/lastfm/disconnect', { method: 'POST' });
    reloadLastfm();
  };

  const hasData = Boolean(data && (data.plays > 0 || fm?.artists.length > 0));
  const [savedName] = useState(lastUserName);
  const myName = friends?.users?.find((u) => u.me)?.name || savedName;
  // Der Kopf färbt sich wie das Spotify-Profil: Verlauf aus der Farbe eines Covers dieses Zeitraums
  // Bei „Freunde“ färbt das gemeinsame Top-Album den Kopf
  const groupAlbum = friends?.group?.albums?.find((a) => a.hasImage) || null;
  const groupReady = who === 'friends' && friends?.users?.length > 1 && friends.group?.top?.length > 0;
  const tintFrom = who === 'me' ? (hasData ? heroImage({ albums, tracks, artist: artists[0] ? artistPic(artists[0]) : null }) : null) : groupAlbum?.id || null;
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

  return (
    <div className={`stats${tinted ? ' sx-tinted' : ''}`} style={tint ? { '--sx-tint': tint } : undefined}>
      <Backdrop color={tinted ? tint || (tintFrom ? null : 'var(--tint-none)') : null} />
      {/* Ruhiger Kopf (Maxims Wunsch „cleaner“, Vorschlag GPT Sol, 21.12.2026): links „Ich“ und „Freunde“ als Text-Reiter mit
          grüner Linie, rechts der Zeitraum als Menü („Jahr ⌄“). Last.fm steht als Schalter unter den Zahlen. Vorher
          sieben Chips in zwei Reihen. */}
      <div className="stats-head">
        <div className="stat-tabs" role="group" aria-label="Statistik von">
          <button aria-pressed={who === 'me'} onClick={() => setWho('me')}>
            Ich
          </button>
          <button aria-pressed={who === 'friends'} onClick={() => setWho('friends')}>
            Freunde
          </button>
        </div>
        <Menu
          label="Zeitraum"
          className="stat-range"
          face={
            <>
              <span>{RANGES.find(([id]) => id === range)?.[1]}</span>
              <Icon name="chevron-down" size={14} />
            </>
          }
        >
          {RANGES.map(([id, label]) => (
            <button key={id} role="menuitem" className="view-choice" aria-current={range === id ? 'true' : undefined} onClick={() => setRange(id)}>
              {label}
              {range === id && <Icon name="check" size={16} />}
            </button>
          ))}
        </Menu>
      </div>

      <div ref={body} className={`sx-body${(who === 'me' ? late : friendsLate) ? ' late' : ''}`} aria-busy={(who === 'me' ? view : friendsView) !== range}>
      {who === 'friends' && friendsLate && <LateNote range={range} periodOf={periodOf} retry={() => setAttempt((n) => n + 1)} />}
      {/* Freunde: oben wie „Ich“, nur für alle zusammen; darunter, was gerade läuft, die Rangliste und der Geschmack */}
      {groupReady && <GroupStats answer={friends} range={friendsView} period={periodOf(friendsView)} open={open} onSearch={onSearch} TrackList={TrackList} />}
      {who === 'friends' && <Friends key={friendsView} period={periodOf(friendsView)} open={open} lead={!groupReady} data={friends}
        error={comparison?.error || null}
        retry={() => { setComparisons((old) => ({ ...old, [range]: undefined })); setAttempt((n) => n + 1); }}
        onSharing={(sharing) => setComparisons((old) => old[friendsView]?.data ? { ...old, [friendsView]: { ...old[friendsView], data: { ...old[friendsView].data, sharing } } } : old)} />}
      {who === 'friends' && !friends && !comparison?.error && <Bones />}
      <div hidden={who !== 'me'}>
      {/* Immer eine Antwort: Meldung mit „Erneut versuchen“ bei Fehler, bei langer Wartezeit ein Hinweis */}
      {!data && <WaitHead name={myName} error={error} retry={() => { setState((old) => ({ ...old, error: null })); setFresh((n) => n + 1); }}>Statistik wird berechnet …</WaitHead>}
      {data && data.plays === 0 && !fm?.artists.length && <WaitHead name={myName} note="In diesem Zeitraum wurde keine gehörte Musik aufgezeichnet." />}
      {late && !hasData && data && <LateNote range={range} periodOf={periodOf} retry={() => setFresh((n) => n + 1)} />}
      {/* Kopf wie das Spotify-Profil: Profilbild, darüber was es ist, die Zahl groß, darunter die Fakten */}
      {hasData && (
        <header className="sx-hero">
          <MyAvatar name={myName} className="sx-face" />
          <div className="stat-lead">
            {late ? <LateNote range={range} periodOf={periodOf} retry={() => setFresh((n) => n + 1)} /> : <small>Musik {period}</small>}
            <strong style={{ '--sx-chars': minutesOf(listened.seconds).length }}>
              {minutesOf(listened.seconds)} <span>Minuten</span>
            </strong>
          </div>
          <p className="stat-sub">
            {myName && <b>{myName}</b>}
            <span>{playsText(Math.max(data.plays, fm?.plays || 0))}</span>
            <span>{number.format(Math.max(data.tracks, fm?.totals?.tracks || 0))} Titel</span>
            <button className="link" onClick={() => setSheet('minutes')}>
              Wochen vergleichen
            </button>
          </p>
        </header>
      )}
      {/* Last.fm mitzählen: nur bei verbundenem Konto, als Zeile mit Schalter (vorher Chip im Kopf) */}
      {lastfmStatus?.connected && (
        <label className="stat-fm-row">
          <span>Last.fm mitzählen</span>
          <Switch checked={withLastfm} onChange={setWithLastfm} label="Last.fm mitzählen" />
        </label>
      )}
      {/* Ein Rückblick je Zeitraum, dieselben Jahreszahlen wie im Kopf. Das Jahr erst mit den Zahlen des Jahres: Beim
          Wechsel stand einen Moment noch die Woche da, der Knopf erschien und verschwand gleich wieder (samt einem
          gerade geöffneten Rückblick) */}
      <div className="sx-recaps">
        {hasData && view === 'year' && data?.range === 'year' && <RecapEntry data={data} fm={fm} />}
        {/* Die letzte Woche bleibt erreichbar, auch wenn die neue noch leer ist. */}
        {view === '7' && <StatStory kind="week" data={String(data?.range) === '7' ? data : null} />}
        {hasData && view === 'month' && data?.range === 'month' && <StatStory kind="month" data={data} />}
      </div>
      {!data && !error && <Bones />}
      {hasData && (
        <>
          {/* Die Meldungen von server/lastfm.js nennen Last.fm meist schon selbst */}
          {scrobbles?.error && <p className="widget-note">{/^Last\.fm\b/.test(scrobbles.error) ? scrobbles.error : `Last.fm: ${scrobbles.error}`}</p>}

          {/* Kacheln wie Spotifys Streamingstatistik: Minuten, Top-Künstler, Top-Song, Top-Album. Antippen zeigt
              die Top 5, bei den Minuten den Vergleich mit den Wochen davor */}
          {sheet === 'minutes' && <StatSheet kind={sheet} lastfm={useFm} onClose={() => setSheet(null)} />}
          {sheet && sheet !== 'minutes' && (
            <StatPage
              kind={sheet}
              range={view}
              period={period}
              data={data}
              fm={fm}
              artists={artists}
              tracks={tracks}
              albums={albums}
              lastfm={useFm}
              open={open}
              onSearch={onSearch}
              onClose={() => setSheet(null)}
            />
          )}
          <div className="stat-tiles">
            {tracks[0] && (
              <button className="stat-tile" onClick={() => setSheet('tracks')}>
                <small>Top-Titel</small>
                <strong title={tracks[0].name}>{tracks[0].name}</strong>
                <Cover id={tracks[0].item?.AlbumPrimaryImageTag ? tracks[0].item.AlbumId : null} size={360} />
                <span>
                  {tracks[0].artist}
                  <br />
                  {tracks[0].item?.Id ? (
                    <span className="stat-who" {...whoProps(showWho, { key: 'tile-track', load: songWho(tracks[0].item.Id) })}>
                      <Plays n={tracks[0].plays} />
                    </span>
                  ) : (
                    <Plays n={tracks[0].plays} />
                  )}
                </span>
              </button>
            )}
            {artists[0] && (
              <button className="stat-tile" onClick={() => setSheet('artists')}>
                <small>Top-Künstler</small>
                <strong title={artists[0].name}>{artists[0].name}</strong>
                <Cover id={artistPic(artists[0]).hasImage ? artistPic(artists[0]).id : null} size={360} className="round" />
                <span>
                  <MyWho show={showWho} id={artistPic(artists[0]).id} kind="artist" range={view} spot="tile-artist">
                    <Plays n={artists[0].plays} />
                  </MyWho>
                </span>
              </button>
            )}
            {albums[0] && (
              <button className="stat-tile" onClick={() => setSheet('albums')}>
                <small>Top-Album</small>
                <strong title={albums[0].name}>{albums[0].name}</strong>
                {albums[0].id ? <Cover id={albums[0].hasImage ? albums[0].id : null} size={360} /> : <Art src={albums[0].image} />}
                <span>
                  {albums[0].artist}
                  <br />
                  <MyWho show={showWho} id={albums[0].id} kind="album" range={view} spot="tile-album">
                    <Plays n={albums[0].plays} />
                  </MyWho>
                </span>
              </button>
            )}
          </div>

          {/* Wie das Spotify-Profil: erst Künstler als Reihe runder Bilder, dann Songs, dann Alben; die
              Diagramme kommen danach */}
          {artists.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Top-Künstler</h2>
                {artists.length > SHORT.artists && (
                  <button className="ghost" onClick={() => setSheet('artists')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              <div className="grid stat-albums stat-artists">
                {artists.slice(0, ROW).map(artistPic).map((artist) => (
                  <button key={artist.id || artist.name} className="card" onClick={() => (artist.id ? open({ type: 'artist', id: artist.id, name: artist.name }) : onSearch(artist.name))} title={`${sources(artist)} · ${span(timeOf(artist, data))}`}>
                    {artist.id ? <Cover id={artist.hasImage ? artist.id : null} size={360} className="round" /> : <Art src={artist.image} round />}
                    <strong>{artist.name}</strong>
                    <small>
                      <MyWho show={showWho} id={artist.id} kind="artist" range={view} spot={`artist-${artist.id || artist.name}`}>
                        <Plays n={artist.plays} />
                      </MyWho>
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {tracks.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Top-Titel</h2>
                {tracks.length > SHORT.tracks && (
                  <button className="ghost" onClick={() => setSheet('tracks')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              {shownPlayable.length > 0 && <TrackList items={shownPlayable.map((t) => t.item)} showAlbum showPlays plays={plays} />}
              {shownElsewhere.length > 0 && (
                <ol className="plain-tracks">
                  {shownElsewhere.map((track) => (
                    <li key={`${track.artist}-${track.name}`}>
                      <button onClick={() => onSearch(track.name)} title="Bei Last.fm gezählt. In der Bibliothek suchen">
                        <span className="mono rank-no" />
                        <span className="track-title">
                          <strong>{track.name}</strong>
                          <small>{track.artist}</small>
                        </span>
                        <span className="dim stat-plays"><Plays n={track.plays} /></span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          {albums.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Top-Alben</h2>
                {albums.length > SHORT.albums && (
                  <button className="ghost" onClick={() => setSheet('albums')}>
                    Alle anzeigen
                  </button>
                )}
              </header>
              <div className="grid stat-albums">
                {albums.slice(0, ROW).map((album) => (
                  <button key={album.id || `${album.artist}-${album.name}`} className="card" onClick={() => (album.id ? open({ type: 'album', id: album.id }) : onSearch(album.name))} title={sources(album)}>
                    {album.id ? <Cover id={album.hasImage ? album.id : null} size={360} /> : <Art src={album.image} />}
                    <strong>{album.name}</strong>
                    <small>{album.artist}</small>
                    <small>
                      <MyWho show={showWho} id={album.id} kind="album" range={view} spot={`album-${album.id || album.name}`}>
                        <Plays n={album.plays} />
                      </MyWho>
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Wie viele Minuten die Freunde gehört haben, als Reihe runder Profilbilder. Zählt nur, was über
              diesen Server lief (auch bei dir), damit der Vergleich fair bleibt */}
          {friendsView === view && friends?.users?.length > 1 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Minuten mit Freunden</h2>
                <button className="ghost" onClick={() => setWho('friends')}>
                  Alle anzeigen
                </button>
              </header>
              <div className="grid stat-albums stat-people">
                {friends.users.map((user) => {
                  const known = user.me || myFriends.some((friend) => friend.id === user.id);
                  return (
                    <button key={user.id} className={user.me ? 'card me' : 'card'} disabled={!known} onClick={() => (user.me ? setSheet('minutes') : showProfile(user.id))} aria-label={`${user.me ? 'Du' : user.name}: ${minutesOf(user.seconds)} Minuten`}>
                      <Face person={user} className={user.now?.playing && !user.now?.paused ? 'stat-avatar live' : 'stat-avatar'} />
                      <strong>{user.me ? 'Du' : user.name}</strong>
                      <small>{minutesOf(user.seconds)} Min.</small>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {whoBox}
          {data.plays > 0 && <TimeChart key={view} stats={data} />}
          {data.plays > 0 && <Heatmap stats={data} />}

          {fm?.recent.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Zuletzt gehört</h2>
              </header>
              <ol className="plain-tracks with-art">
                {fm.recent.slice(0, SHORT.recent).map((track, i) => (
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
  );
}
