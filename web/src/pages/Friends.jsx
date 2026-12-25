import '../side-pages.css';
import { useState } from 'react';
import { api } from '../api.js';
import { Cover } from '../Cover.jsx';
import { count, playsText } from '../format.js';
import Waiting from '../Waiting.jsx';
import { Avatar } from '../ShareSheet.jsx';
import { showProfile, useFriends } from '../social.js';
import { openArtist } from '../ArtistLinks.jsx';
import { tasteOf } from './stats/statsMath.js';
import { Ranking } from './stats/GroupStats.jsx';

const minutes = (seconds) => `${count(Math.round(seconds / 60))}\u00a0Min.`;

// Unter der gemeinsamen Statistik: wie ähnlich der Geschmack ist und ob man die eigenen Hördaten teilt.
// lead: Die gemeinsame Statistik (GroupStats) fehlt, weil es für sie noch zu wenig gibt; dann stehen Platz, eigene Zahlen
// und die Rangliste hier
export default function Friends({ period, open, lead = true, data, error, retry, onSharing }) {
  const [busy, setBusy] = useState(false);
  const [sharingError, setSharingError] = useState(null);
  const { friends: mine } = useFriends();
  const known = new Set(mine.map((friend) => friend.id));

  const setSharing = async (share) => {
    setBusy(true);
    setSharingError(null);
    try {
      const { sharing } = await api('/music/friends/sharing', { method: 'PUT', body: { share } });
      onSharing(sharing);
    } catch (err) {
      setSharingError(err.message);
    }
    setBusy(false);
  };

  const users = data?.users || [];
  const me = users.find((user) => user.me);
  const others = users.filter((user) => !user.me);
  const place = users.indexOf(me) + 1;

  return (
    <div>
      {/* Mit Daten steht ein Fehler (z. B. beim Umschalten des Teilens) einfach darüber; ohne Daten mit „Erneut versuchen“ */}
      {data && (sharingError || error) && <p className="widget-note failure" role="alert">{sharingError || error}</p>}
      {!data && <Waiting error={error} retry={retry}>Vergleich wird berechnet …</Waiting>}
      {data && others.length === 0 && <p className="widget-note">Auf diesem Server hat bisher nur dein Konto Musik gehört. Sobald Freunde mit ihrem eigenen Konto hören, erscheinen sie hier.</p>}
      {data && others.length > 0 && (
        <>
          {lead && (
            <>
          <p className="stat-place">
            <em>Platz {place}</em> von {users.length} {period}.
          </p>
          <p className="stat-sub">
            {/* Geschützte Leerzeichen: Am Handy bricht die Zeile nur an den Punkten, nicht in „34 | verschiedene Titel“ */}
            Du: {minutes(me.seconds)}{'\u00a0'}Musik{'\u00a0'}· {playsText(me.plays)}{'\u00a0'}· {count(me.tracks)}{'\u00a0'}verschiedene{'\u00a0'}Titel
          </p>
              <Ranking users={users} />
            </>
          )}

          <section className="stat-block">
            <header>
              <h2 className="section-title">Gemeinsamer Geschmack</h2>
            </header>
            <div className="tastes">
              {[...others].sort((a, b) => (b.match ?? -1) - (a.match ?? -1)).map((user) => ({ user, taste: tasteOf(user, data) })).map(({ user, taste }) => (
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
                  {user.match !== null && taste.artists.length === 0 && <p className="dim">Bisher kein Künstler, den ihr beide hört.</p>}
                  {taste.artists.length > 0 && (
                    <div className="chips">
                      {taste.artists.map((artist) => (
                        <button key={artist.name} onClick={() => openArtist(artist, open)} title={`Du ${artist.mine}, ${user.name} ${playsText(artist.theirs)}`}>
                          {artist.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {taste.tracks.length > 0 && (
                    <ol className="plain-tracks with-art">
                      {taste.tracks.map((track) => (
                        <li key={track.id}>
                          <button onClick={() => track.albumId && open({ type: 'album', id: track.albumId })} title="Album öffnen">
                            <Cover id={track.hasImage ? track.albumId : null} size={96} />
                            <span className="track-title">
                              <strong>{track.name}</strong>
                              <small>{track.artist}</small>
                            </span>
                            <span className="dim taste-plays">
                              Du {track.mine} · {user.name} {track.theirs}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                  {taste.top.length > 0 && (
                    <p className="dim taste-top">
                      {user.name} hört am meisten {taste.top.join(', ')}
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
