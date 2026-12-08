import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import { ago, count } from '../format.js';
import Waiting from '../Waiting.jsx';

const minutes = (seconds) => `${count(Math.round(seconds / 60))}\u00a0Min.`;
import { Avatar } from '../ShareSheet.jsx';
import { showProfile, useFriends } from '../social.js';


// Der Name eines Freundes als Tipp-Ziel für sein Profil; Konten, die keine Freunde sind, haben kein Profil zum Öffnen
function Who({ user, known, className }) {
  if (!known.has(user.id)) return user.name;
  return (
    <button className={className} onClick={() => showProfile(user.id)} aria-label={`Profil von ${user.name}`}>
      {user.name}
    </button>
  );
}

// Was bei den anderen gerade läuft oder zuletzt lief, wie die Freundesaktivität bei Spotify: Profilbild,
// Name, Titel und Künstler, rechts wann und das Cover. Bild und Name öffnen das Profil, der Rest das Album.
function Listening({ users, open }) {
  const { friends } = useFriends();
  const known = new Set(friends.map((friend) => friend.id));
  return (
    <ul className="friend-feed">
      {users.map((user) => {
        const album = () => user.now.item.albumId && open({ type: 'album', id: user.now.item.albumId });
        const live = user.now.playing && !user.now.paused;
        const face = <Avatar id={user.id} name={user.name} />;
        return (
          <li key={user.id}>
            {known.has(user.id) ? (
              <button className="feed-face" onClick={() => showProfile(user.id)} aria-label={`Profil von ${user.name}`}>
                {face}
              </button>
            ) : (
              <span className="feed-face">{face}</span>
            )}
            <button className="feed-body" onClick={album} title="Album öffnen">
              <span className="feed-text">
                <strong>{user.name}</strong>
                <small>
                  {user.now.item.name} · {user.now.item.artist}
                </small>
              </span>
              <small className={live ? 'feed-when live' : 'feed-when'}>{user.now.playing ? (user.now.paused ? 'pausiert' : 'hört gerade') : ago(Date.now() - user.now.secondsAgo * 1000)}</small>
              <Cover id={user.now.item.hasImage ? user.now.item.albumId : null} size={96} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// Alle Konten dieses Jellyfin-Servers nebeneinander: was gerade läuft, wer am meisten hört und wie ähnlich
// der Geschmack ist. Was läuft, wird alle halbe Minute neu geholt, solange die Ansicht zu sehen ist.
// lead=false: Die gemeinsame Statistik steht schon darüber (Stats.jsx GroupStats), Platz und eigene Zahlen fallen weg
export default function Friends({ range, period, open, lead = true }) {
  const [state, setState] = useState({ data: null, error: null });
  const [busy, setBusy] = useState(false);
  // Erneut versuchen nach einem Fehler oder langer Wartezeit
  const [attempt, setAttempt] = useState(0);
  const root = useRef(null);
  const { friends: mine } = useFriends();
  const known = new Set(mine.map((friend) => friend.id));

  useEffect(() => {
    let alive = true;
    const load = () =>
      api(`/music/friends?range=${range}`)
        .then((data) => alive && setState({ data, error: null }))
        .catch((err) => alive && setState((old) => ({ data: old.data, error: err.message })));
    setState({ data: null, error: null });
    load();
    const timer = setInterval(() => !document.hidden && root.current?.offsetParent && load(), 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [range, attempt]);

  const { data, error } = state;
  const setSharing = async (share) => {
    setBusy(true);
    try {
      const { sharing } = await api('/music/friends/sharing', { method: 'PUT', body: { share } });
      setState((old) => ({ data: old.data && { ...old.data, sharing }, error: null }));
    } catch (err) {
      setState((old) => ({ ...old, error: err.message }));
    }
    setBusy(false);
  };

  const users = data?.users || [];
  const me = users.find((user) => user.me);
  const others = users.filter((user) => !user.me);
  const place = users.indexOf(me) + 1;
  const listening = others.filter((user) => user.now);

  return (
    <div ref={root}>
      {/* Mit Daten steht ein Fehler (z. B. beim Umschalten des Teilens) einfach darüber; ohne Daten mit „Erneut versuchen“ */}
      {data && error && <p className="widget-note failure" role="alert">{error}</p>}
      {!data && <Waiting error={error} retry={() => setAttempt((n) => n + 1)}>Vergleich wird berechnet …</Waiting>}
      {data && others.length === 0 && <p className="widget-note">Auf diesem Server hat bisher nur dein Konto Musik gehört. Sobald Freunde mit ihrem eigenen Konto hören, erscheinen sie hier.</p>}
      {data && others.length > 0 && (
        <>
          {lead && (
            <>
          <p className="stat-lead">
            <em>Platz {place}</em> von {users.length} {period}.
          </p>
          <p className="stat-sub">
            {/* Geschützte Leerzeichen: Am Handy bricht die Zeile nur an den Punkten, nicht in „34 | verschiedene Titel“ */}
            Du: {minutes(me.seconds)}{'\u00a0'}Musik{'\u00a0'}· {count(me.plays)}{'\u00a0'}Wiedergaben{'\u00a0'}· {count(me.tracks)}{'\u00a0'}verschiedene{'\u00a0'}Titel
          </p>
            </>
          )}

          {listening.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Gerade bei deinen Freunden</h2>
              </header>
              <Listening users={listening} open={open} />
            </section>
          )}

          <section className="stat-block">
            <header>
              <h2 className="section-title">Rangliste</h2>
            </header>
            <ol className="rank">
              {users.map((user, i) => (
                <li key={user.id} className={`rank-row${user.me ? ' me' : ''}`}>
                  <span className="mono rank-no">{i + 1}</span>
                  {known.has(user.id) ? (
                    <button className="rank-pic" onClick={() => showProfile(user.id)} aria-label={`Profil von ${user.name}`} title={`Profil von ${user.name}`}>
                      <Avatar id={user.id} name={user.name} />
                    </button>
                  ) : (
                    <Avatar id={user.id} name={user.name} />
                  )}
                  <span className="rank-name">
                    <strong>{user.me ? 'Du' : <Who user={user} known={known} className="rank-who" />}</strong>
                  </span>
                  <span className="rank-value">
                    {minutes(user.seconds)}
                    <small>
                      {count(user.plays)} Wiedergaben · {count(user.tracks)} Titel
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="stat-block">
            <header>
              <h2 className="section-title">Gemeinsamer Geschmack</h2>
            </header>
            <div className="tastes">
              {[...others].sort((a, b) => (b.match ?? -1) - (a.match ?? -1)).map((user) => (
                <article key={user.id} className="taste">
                  <header className="taste-head">
                    {known.has(user.id) ? (
                      <button onClick={() => showProfile(user.id)} aria-label={`Profil von ${user.name}`}>
                        <Avatar id={user.id} name={user.name} />
                      </button>
                    ) : (
                      <Avatar id={user.id} name={user.name} />
                    )}
                    <span>
                      <strong>Du und {user.name}</strong>
                      <small>{user.match === null ? 'Noch zu wenig Gehörtes für einen Vergleich' : `${user.match} % gleicher Geschmack`}</small>
                    </span>
                  </header>
                  {user.match !== null && user.shared.artists.length === 0 && <p className="dim">Bisher kein Künstler, den ihr beide hört.</p>}
                  {user.shared.artists.length > 0 && (
                    <div className="chips">
                      {user.shared.artists.map((artist) => (
                        <button key={artist.id} onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })} title={`du ${artist.mine} · ${user.name} ${artist.theirs} Wiedergaben`}>
                          {artist.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {user.shared.tracks.length > 0 && (
                    <ol className="plain-tracks with-art">
                      {user.shared.tracks.map((track) => (
                        <li key={track.id}>
                          <button onClick={() => track.albumId && open({ type: 'album', id: track.albumId })} title="Album öffnen">
                            <Cover id={track.hasImage ? track.albumId : null} size={96} />
                            <span className="track-title">
                              <strong>{track.name}</strong>
                              <small>{track.artist}</small>
                            </span>
                            <span className="dim">
                              du {track.mine} · {user.name} {track.theirs}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                  {user.topArtists.length > 0 && (
                    <p className="dim taste-top">
                      {user.name} hört am meisten {user.topArtists.slice(0, 3).map((artist) => artist.name).join(', ')}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        </>
      )}

      {data && (
        <footer className="stats-sources">
          {data.sharing === null ? (
            <p>Diesen Vergleich siehst gerade nur du: Jellyfin gibt Hördaten nur an Admin-Konten heraus. Damit ihn auch deine Freunde sehen, muss auf dem Server der Vergleichsdienst von MX Audio laufen.</p>
          ) : data.sharing ? (
            <p>
              Die anderen Konten dieses Servers sehen deine Hördaten ebenso.{' '}
              <button className="link" disabled={busy} onClick={() => setSharing(false)}>
                Nicht mehr teilen
              </button>
            </p>
          ) : (
            <p>
              Du teilst deine Hördaten nicht; die anderen sehen dich nicht.{' '}
              <button className="link" disabled={busy} onClick={() => setSharing(true)}>
                Wieder teilen
              </button>
            </p>
          )}
        </footer>
      )}
    </div>
  );
}
