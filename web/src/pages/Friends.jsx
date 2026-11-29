import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import { ago, count, span } from '../format.js';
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

// Was bei den anderen gerade läuft oder zuletzt lief
function Listening({ users, open }) {
  const { friends } = useFriends();
  const known = new Set(friends.map((friend) => friend.id));
  return (
    <div className="listening">
      {users.map((user) => {
        const album = () => user.now.item.albumId && open({ type: 'album', id: user.now.item.albumId });
        return (
          <div key={user.id} className="listening-tile">
            <button onClick={album} title="Album öffnen" aria-label={`Album zu ${user.now.item.name} öffnen`}>
              <Cover id={user.now.item.hasImage ? user.now.item.albumId : null} size={160} />
            </button>
            <span className="track-title">
              <small className={user.now.playing && !user.now.paused ? 'live' : ''}>
                <Who user={user} known={known} className="link" /> · {user.now.playing ? (user.now.paused ? 'pausiert' : 'hört gerade') : ago(Date.now() - user.now.secondsAgo * 1000)}
              </small>
              <button onClick={album} title="Album öffnen">
                <strong>{user.now.item.name}</strong>
                <small>{user.now.item.artist}</small>
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// Dieselbe Zeile auf „Entdecken“: erscheint nur, wenn bei jemand anderem etwas läuft oder lief
export function NowListening({ open }) {
  const [users, setUsers] = useState([]);
  const root = useRef(null);
  // „Entdecken“ bleibt verdeckt stehen und die App oft stundenlang offen: deshalb wie im Vergleich unten alle
  // halbe Minute neu holen, solange die Zeile zu sehen ist, und gleich, wenn das Fenster nach vorn kommt
  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/music/friends?range=30')
        .then((data) => alive && setUsers((data.users || []).filter((user) => !user.me && user.now)))
        .catch(() => {});
    const again = () => !document.hidden && root.current?.offsetParent && load();
    load();
    const timer = setInterval(again, 30000);
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);
  // Die leere Marke zeigt, ob die Stelle gerade sichtbar ist. Sie steht neben dem Inhalt statt um ihn herum,
  // sonst wäre die Überschrift erstes Kind und verlöre ihren Abstand nach oben.
  return (
    <>
      <div ref={root} />
      {users.length > 0 && (
        <>
          <h2 className="section-title">Bei den anderen läuft</h2>
          <Listening users={users} open={open} />
        </>
      )}
    </>
  );
}

// Alle Konten dieses Jellyfin-Servers nebeneinander: was gerade läuft, wer am meisten hört und wie ähnlich
// der Geschmack ist. Was läuft, wird alle halbe Minute neu geholt, solange die Ansicht zu sehen ist.
export default function Friends({ range, period, open }) {
  const [state, setState] = useState({ data: null, error: null });
  const [busy, setBusy] = useState(false);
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
  }, [range]);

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
  const max = Math.max(1, ...users.map((user) => user.seconds));
  const listening = others.filter((user) => user.now);

  return (
    <div ref={root}>
      {error && <p className="widget-note">{error}</p>}
      {!data && !error && <p className="widget-note">Vergleich wird berechnet …</p>}
      {data && others.length === 0 && <p className="widget-note">Auf diesem Server hat bisher nur dein Konto Musik gehört. Sobald Freunde mit ihrem eigenen Konto hören, erscheinen sie hier.</p>}
      {data && others.length > 0 && (
        <>
          <p className="stat-lead">
            <em>Platz {place}</em> von {users.length} {period}.
          </p>
          <p className="stat-sub">
            Du: {span(me.seconds)} Musik · {count(me.plays)} Wiedergaben · {count(me.tracks)} verschiedene Titel
          </p>

          {listening.length > 0 && (
            <section className="stat-block">
              <header>
                <h2 className="section-title">Bei deinen Freunden</h2>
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
                    <strong>
                      <Who user={user} known={known} className="link" />
                      {user.me && <span className="dim"> · du</span>}
                    </strong>
                    <span className="rank-bar">
                      <i style={{ transform: `scaleX(${user.seconds / max})` }} />
                    </span>
                  </span>
                  <span className="rank-value">
                    {span(user.seconds)}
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
              {others.map((user) => (
                <article key={user.id} className="taste">
                  <p className="taste-score">
                    {user.match === null ? '–' : `${user.match} %`}
                    <small>du und {user.name}</small>
                  </p>
                  <div className="taste-body">
                    {user.match === null && <p className="dim">Noch zu wenig Gehörtes für einen Vergleich.</p>}
                    {user.match !== null && user.shared.artists.length === 0 && <p className="dim">Bisher kein Künstler, den ihr beide hört.</p>}
                    {user.shared.artists.length > 0 && (
                      <>
                        <h3>Hört ihr beide</h3>
                        <div className="chips">
                          {user.shared.artists.map((artist) => (
                            <button key={artist.id} onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })} title={`du ${artist.mine}× · ${user.name} ${artist.theirs}×`}>
                              {artist.name}
                            </button>
                          ))}
                        </div>
                      </>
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
                                du {track.mine}× · {user.name} {track.theirs}×
                              </span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                    {user.topArtists.length > 0 && (
                      <p className="dim">
                        {user.name} hört am meisten: {user.topArtists.slice(0, 3).map((artist) => artist.name).join(', ')}
                      </p>
                    )}
                  </div>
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
