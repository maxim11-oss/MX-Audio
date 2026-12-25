import { useMemo, useRef } from 'react';
import { Cover } from '../../Cover.jsx';
import { playsText } from '../../format.js';
import { Avatar } from '../../ShareSheet.jsx';
import { showProfile, useFriends } from '../../social.js';
import { Hero } from './Hero.jsx';
import { minutesOf } from './common.js';
import { useGlide } from './moves.js';
import { namesLine } from './statsMath.js';
import { groupTops } from './tops.js';
import { Tops } from './Tops.jsx';

const hears = (user) => Boolean(user.now?.playing && !user.now.paused);

// Wer am meisten gehört hat: Platz, Profilbild (grüner Ring und kleines Cover, solange Musik läuft), Minuten. Ein Tipp
// öffnet das Profil; Konten, die keine Freunde sind, haben keins zum Öffnen.
export function Ranking({ users }) {
  const { friends } = useFriends();
  const list = useRef(null);
  useGlide(list, users.map((user) => user.id).join());
  return (
    <ol className="sx-ranking" ref={list} aria-label="Rangliste">
      {users.map((user, i) => {
        const name = user.me ? 'Du' : user.name;
        const live = hears(user);
        return (
          <li key={user.id} data-key={user.id}>
            <button className="top-hit" disabled={!friends.some((friend) => friend.id === user.id)} onClick={() => showProfile(user.id)}>
              <span className="top-no">{i + 1}</span>
              <span className={live ? 'soc-face live' : 'soc-face'}>
                <Avatar id={user.id} name={user.name} />
                {user.now && <Cover key={user.now.item.id} id={user.now.item.hasImage ? user.now.item.albumId : null} size={96} className="soc-face-cover" />}
              </span>
              <span className="top-text">
                <strong>{name}</strong>
                <small>{user.topArtists[0]?.name ? `Am meisten ${user.topArtists[0].name}` : playsText(user.plays)}</small>
              </span>
              <span className="top-amount">
                {minutesOf(user.seconds)}
                <span className="sr-only"> Minuten</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// Statistik „Freunde“: alle Konten zusammen, aufgebaut wie „Ich“, dazwischen die Rangliste
export function GroupStats({ answer, range, open }) {
  const lists = useMemo(() => groupTops(answer), [answer]);
  const users = answer.users;
  return (
    <>
      <Hero seconds={lists.seconds}>{namesLine(users)} zusammen</Hero>
      <Ranking users={users} />
      <Tops lists={lists} who="friends" range={range} open={open} meId={users.find((user) => user.me)?.id} few />
    </>
  );
}
