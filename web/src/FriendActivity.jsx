import { Eq } from './Eq.jsx';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { orderActivity } from './activityOrder.js';
import { api, jf } from './api.js';
import { Cover } from './Cover.jsx';
import { ago } from './format.js';
import { LiveFace } from './friendParts.jsx';
import { tap } from './haptics.js';
import { Icon } from './icons.jsx';
import Menu from './Menu.jsx';
import { MyAvatar } from './MyAvatar.jsx';
import { toTrack, usePlayerActions, usePlayerValue } from './player.jsx';
import { Switch } from './settings/parts.jsx';
import { Avatar } from './ShareSheet.jsx';
import { chatNoticeSeen, loadMe, refreshLists, saveMe, sendText, showChat, showProfile, socialErrorText, useFriends, useMyProfile, useSocialAvailable } from './social.js';
import { useTint } from './tint.js';
import { notice } from './toast.js';
import { TrackMenuItems } from './TrackMenu.jsx';
import './friend-activity.css';

// Was die Freunde hören, wie bei Spotify: eine Reihe mit Profilbild, kleinem Cover daran und dem Titel darunter (Seitenmenü
// am Handy, Startseite überall). Ein Tipp öffnet das Blatt zum Titel: abspielen, einreihen, reagieren, antworten.
// Vorn steht man selbst; dort lässt sich die eigene Höraktivität zeigen oder verbergen (showNow im Profil).
// Die Daten kommen aus dem Vergleich (/music/friends): alle Konten des Servers, die ihre Hördaten teilen. Reagieren und
// schreiben geht nur mit bestätigten Freunden.

// ── Stand, von allen Stellen geteilt: So steht die Reihe beim Öffnen des Menüs sofort da ──
const EVERY = 30000;
let state = { users: [], loaded: false };
let loadedAt = 0;
const listeners = new Set();
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
// Mehrere Stellen fragen zugleich (Chat und Liste nebeneinander): Was gerade erst kam, wird nicht noch einmal geholt
const loadStale = () => Date.now() - loadedAt > 5000 && load();
async function load() {
  loadedAt = Date.now();
  try {
    const { users = [] } = await api('/music/friends?range=30');
    state = { users, loaded: true };
    listeners.forEach((fn) => fn());
  } catch {
    // Ohne Vergleichsdienst oder Netz bleibt der letzte Stand
  }
}

// { me, others }: das eigene Konto und alle anderen, bei denen etwas läuft oder lief. root: solange diese Stelle zu sehen
// ist, wird alle halbe Minute neu geholt, dazu sofort, wenn das Fenster nach vorn kommt und wenn die Stelle wieder ins
// Bild kommt. Ohne das Letzte blieb nach einem Abstecher auf andere Seiten der Stand vom Start der App stehen: Die
// Startseite zeigte beim eigenen Konto den beim Start wiederhergestellten Titel als „Pausiert“, obwohl längst ein
// anderer lief (Maxim 6.12., Street Lights statt War Hero).
function useUsers(root) {
  const { users } = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    const again = () => !document.hidden && root.current?.offsetParent && loadStale();
    loadStale();
    const timer = setInterval(again, EVERY);
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadStale();
    });
    if (root.current) seen.observe(root.current);
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      clearInterval(timer);
      seen.disconnect();
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [root]);
  return users;
}
function useActivity(root) {
  const users = useUsers(root);
  return { me: users.find((user) => user.me) || null, others: orderActivity(users.filter((user) => !user.me && user.now)) };
}
// Kennung → was dieses Konto hört oder zuletzt hörte, für Freundesliste und Chat (nur wer es zeigt, steht darin)
export function useFriendsNow(root) {
  const users = useUsers(root);
  return useMemo(() => new Map(users.filter((user) => !user.me && user.now).map((user) => [user.id, user.now])), [users]);
}

export const isLive = (now) => Boolean(now?.playing && !now.paused);
const coverOf = (item) => (item.hasImage ? item.albumId : null);
const when = (now) => (now.playing ? (now.paused ? 'Pausiert' : 'Hört gerade') : ago(Date.now() - now.secondsAgo * 1000));
// Kurz, weil der Platz unter dem Bild knapp ist: „vor 3 Std.“
const shortAgo = (seconds) => {
  if (seconds < 3600) return `vor ${Math.max(1, Math.round(seconds / 60))} Min.`;
  if (seconds < 86400) return `vor ${Math.round(seconds / 3600)} Std.`;
  const days = Math.round(seconds / 86400);
  return days === 1 ? 'vor 1 Tag' : `vor ${days} Tagen`;
};

export const Bars = ({ still = false }) => (
  <Eq className="act-eq" still={still} />
);

// Was bei einem Freund gerade läuft, in seiner Zeile und im Kopf des Chats
export const NowLine = ({ now }) => (
  <small key={now.item.id} className="soc-live">
    <Bars />
    <span>
      {now.item.name} · {now.item.artist}
    </span>
  </small>
);

// Eine Person in der Reihe: Bild, daran das Cover, Name, darunter was läuft oder zuletzt lief
// Wechselt der Titel, gleiten Cover und Text neu herein (key)
function Person({ face, name, now, text, when: since, live, ring, label, onClick }) {
  return (
    <button className={['act-person', ring && 'ring', live && 'live'].filter(Boolean).join(' ')} onClick={onClick} aria-label={label} title={label}>
      <span className="act-face">
        {face}
        {now && <Cover key={now.item.id} id={coverOf(now.item)} size={120} className="act-cover" />}
      </span>
      <strong>{name}</strong>
      <small key={text} className="act-what">
        <span>{text}</span>
      </small>
      {since && (
        <small className={live ? 'act-when live' : 'act-when'}>
          {live && <Bars />}
          <span>{since}</span>
        </small>
      )}
    </button>
  );
}

// Als Cover (Seite „Freunde“): was läuft, groß, darunter wer es hört. Der Knopf auf dem Cover spielt den Titel gleich ab
function Tile({ entry, onClick }) {
  const { item } = entry.now;
  const live = isLive(entry.now);
  const player = usePlayerActions();
  const play = () => {
    tap();
    jf(`Items/${item.id}`)
      .then((data) => player.playTracks([toTrack(data)], 0, { shuffle: false, from: { label: 'Von', name: entry.name } }))
      .catch(() => notice('Der Titel lässt sich gerade nicht abspielen.', 3000));
  };
  return (
    <div className="act-tile">
      <button className="act-tile-open" onClick={onClick} aria-label={`${entry.name}: ${item.name} von ${item.artist}, ${when(entry.now)}`}>
        <Cover key={item.id} id={coverOf(item)} size={360} />
        <span className="act-tile-foot">
          <LiveFace id={entry.id} name={entry.name} live={live} />
          <span className="act-tile-text">
            <strong>{item.name}</strong>
            <small className={live ? 'live' : undefined}>
              {live && <Bars />}
              <span>{live ? entry.name : `${entry.name}, ${entry.now.playing ? 'pausiert' : shortAgo(entry.now.secondsAgo)}`}</span>
            </small>
          </span>
        </span>
      </button>
      <button className="play-btn act-tile-play" onClick={play} aria-label={`${item.name} abspielen`}>
        <Icon name="play" size={20} />
      </button>
    </div>
  );
}

// Als Zeile (Spalte neben der Statistik am PC): Profilbild mit Ring und Cover, Name, Titel, Künstler oder seit wann
function Line({ entry, onClick }) {
  const { item } = entry.now;
  const live = isLive(entry.now);
  return (
    <button className="act-line" onClick={onClick} title={`${entry.name}: ${item.name}`} aria-label={`${entry.name}: ${item.name} von ${item.artist}, ${when(entry.now)}`}>
      <LiveFace id={entry.id} name={entry.name} live={live} item={item} />
      <span className="act-tile-text">
        <strong>{entry.name}</strong>
        <span>{item.name}</span>
        <small className={live ? 'live' : undefined}>
          {live && <Bars />}
          <span>{live ? item.artist : entry.now.playing ? 'Pausiert' : shortAgo(entry.now.secondsAgo)}</span>
        </small>
      </span>
    </button>
  );
}

// look: 'row' Profilbilder mit einem selbst vorn (Startseite, Seitenmenü), 'covers' große Cover, 'list' Zeilen; die beiden
// letzten nur mit den Freunden. Frame: Rahmen des Blatts (PlaylistSheet in Music.jsx: am Handy von unten, sonst ein Dialog).
// title: Überschrift darüber (Startseite). leave(action): was beim Wegnavigieren vorher geschlossen werden muss (Seitenmenü)
export function FriendActivity({ Frame, open, title, look = 'row', leave = (action) => action() }) {
  const root = useRef(null);
  const { me, others } = useActivity(root);
  const available = useSocialAvailable();
  const { profile, loaded } = useMyProfile();
  const [picked, setPicked] = useState(null); // Kennung oder 'me'
  // Freundesliste und eigenes Profil erst, wenn ein Blatt aufgeht: Die Reihe selbst steht auf der Startseite und soll
  // den Dienst nicht bei jedem Start viermal fragen. Ob man selbst sichtbar ist, sagt schon der Vergleich (ohne now).
  const friendsLoaded = useFriends().loaded;
  const wanted = Boolean(picked) && available === true;
  useEffect(() => {
    if (wanted && !friendsLoaded) refreshLists();
  }, [wanted, friendsLoaded]);
  useEffect(() => {
    if (wanted && !loaded) loadMe().catch(() => {});
  }, [wanted, loaded]);
  const own = look === 'row' && available === true && Boolean(me);
  const playingHere = usePlayerValue((p) => Boolean(p.playing));
  const visible = profile ? profile.showNow : Boolean(me && 'now' in me);
  const user = picked && picked !== 'me' ? others.find((entry) => entry.id === picked) : null;
  const go = (action) => {
    setPicked(null);
    leave(action);
  };
  const pick = (id) => {
    tap();
    setPicked(id);
    load();
  };
  const shown = own || others.length > 0;
  const Item = look === 'covers' ? Tile : Line;
  return (
    <>
      {/* Die Marke zeigt, ob die Stelle zu sehen ist; sie steht neben dem Inhalt, sonst verlöre die Überschrift ihren Abstand */}
      <div ref={root} className="act-mark" />
      {shown && others.length > 0 && title && <h2 className="section-title">{title}</h2>}
      {look !== 'row' && others.length > 0 && (
        <section className={look === 'covers' ? 'act-tiles' : 'act-lines'} aria-label="Was deine Freunde hören">
          {others.map((entry) => (
            <Item key={entry.id} entry={entry} onClick={() => pick(entry.id)} />
          ))}
        </section>
      )}
      {look === 'row' && shown && (others.length > 0 || !title) && (
        <section className="act-row" aria-label="Was deine Freunde hören">
          {own && (
            <Person
              face={<MyAvatar name={me.name} />}
              name="Du"
              now={visible ? me.now : null}
              text={visible ? 'Sichtbar' : 'Versteckt'}
              ring={visible}
              // Grüner Ring wie bei den Freunden, sobald man selbst hört (Maxim 18.12.); der eigene Player weiß das
              // sofort, der Dienst erst mit dem nächsten Abgleich
              live={visible && (playingHere || isLive(me.now))}
              label={`Deine Höraktivität: ${visible ? 'ein' : 'aus'}`}
              onClick={() => pick('me')}
            />
          )}
          {others.map((entry) => (
            <Person
              key={entry.id}
              face={<Avatar id={entry.id} name={entry.name} />}
              name={entry.name}
              now={entry.now}
              live={isLive(entry.now)}
              text={entry.now.item.name}
              when={isLive(entry.now) ? 'Jetzt' : entry.now.playing ? 'Pausiert' : shortAgo(entry.now.secondsAgo)}
              label={`${entry.name}: ${entry.now.item.name} von ${entry.now.item.artist}, ${when(entry.now)}`}
              onClick={() => pick(entry.id)}
            />
          ))}
        </section>
      )}
      {/* Das Blatt hängt am body: Im Seitenmenü läge sein dialog sonst im dialog des Menüs und scrollte mit ihm */}
      {picked === 'me' && own && createPortal(
        <Frame label="Höraktivität" onClose={() => setPicked(null)}>
          {() => <OwnActivity me={me} visible={visible} ready={Boolean(profile)} />}
        </Frame>,
        document.body
      )}
      {user && createPortal(
        <Frame label={`Was ${user.name} hört`} onClose={() => setPicked(null)}>
          {() => <TheirActivity user={user} open={open} go={go} />}
        </Frame>,
        document.body
      )}
    </>
  );
}

// ── Die eigene Höraktivität ──
function OwnActivity({ me, visible, ready }) {
  const [busy, setBusy] = useState(false);
  const change = async (showNow) => {
    tap();
    setBusy(true);
    try {
      await saveMe({ showNow });
      load();
    } catch (err) {
      notice(socialErrorText(err), 3000);
    }
    setBusy(false);
  };
  return (
    <div className="act-sheet">
      <h2>Höraktivität</h2>
      {me?.now && (
        <div className="act-last">
          <Cover id={coverOf(me.now.item)} size={120} />
          <span>
            <strong>{me.now.item.name}</strong>
            <small>{[me.now.item.artist, when(me.now)].filter(Boolean).join(' · ')}</small>
          </span>
        </div>
      )}
      <label className="act-switch">
        <span>
          <strong>Höraktivität zeigen</strong>
          <small>Alle Konten auf diesem Server sehen, was du gerade spielst oder zuletzt gespielt hast.</small>
        </span>
        <Switch checked={visible} onChange={(on) => ready && !busy && change(on)} label="Höraktivität zeigen" />
      </label>
    </div>
  );
}

// ── Die Aktivität eines anderen Kontos ──
const REACTIONS = ['❤️', '👍', '😂', '🔥', '🥺', '👎'];
// Im Chat steht unter der Reaktion oder Antwort, um welchen Titel es geht
const about = (text, item) => `${text}\n♫ ${[item.name, item.artist].filter(Boolean).join(' · ')}`;

function TheirActivity({ user, open, go }) {
  const { item } = user.now;
  const tint = useTint(coverOf(item));
  const live = isLive(user.now);
  const available = useSocialAvailable();
  const { friends } = useFriends();
  const friend = available === true && friends.some((entry) => entry.id === user.id);
  const player = usePlayerActions();
  const [track, setTrack] = useState(null);
  // Der ganze Titel aus Jellyfin: zum Abspielen und fürs Menü
  useEffect(() => {
    let alive = true;
    setTrack(null);
    jf(`Items/${item.id}`)
      .then((data) => alive && setTrack(toTrack(data)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [item.id]);
  const album = () => item.albumId && go(() => open({ type: 'album', id: item.albumId }));
  return (
    <div className="act-sheet">
      <header className="act-head">
        <Avatar id={user.id} name={user.name} />
        <span>
          <strong>{user.name}</strong>
          {friend ? (
            <button className="act-link" onClick={() => go(() => showProfile(user.id))}>
              Zum Profil
            </button>
          ) : (
            <small>Auf diesem Server</small>
          )}
        </span>
      </header>

      <section className="act-card" style={tint ? { '--card-tint': tint } : undefined} aria-label={`${item.name} von ${item.artist}`}>
        <div className="act-song">
          <button className="act-song-open" onClick={album} disabled={!item.albumId} aria-label={`Album zu ${item.name} öffnen`}>
            <Cover id={coverOf(item)} size={240} />
            <span>
              <small>{when(user.now)}</small>
              <strong key={item.id} className={live ? 'live' : undefined}>
                {user.now.playing && <Bars still={!live} />}
                <span>{item.name}</span>
              </strong>
              <small>{item.artist}</small>
            </span>
          </button>
          {track && (
            <Menu label={`Mehr zu ${item.name}`} head={{ imageId: track.imageId, title: track.name, subtitle: track.artist }}>
              <TrackMenuItems track={track} go={(target) => go(() => open(target))} />
            </Menu>
          )}
        </div>
        <div className="act-actions">
          <button
            className="icon-btn"
            disabled={!track}
            onClick={() => {
              tap();
              player.addToQueue([track]);
              notice('Zur Warteschlange hinzugefügt');
            }}
            aria-label="Zur Warteschlange hinzufügen"
            title="Zur Warteschlange hinzufügen"
          >
            <Icon name="queue" size={24} />
          </button>
          <button
            className="icon-btn"
            disabled={!track}
            onClick={() => {
              tap();
              window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: track.id, name: track.name }] }));
            }}
            aria-label="Zur Playlist hinzufügen"
            title="Zur Playlist hinzufügen"
          >
            <Icon name="plus" size={24} />
          </button>
          <button
            className="play-btn act-play"
            disabled={!track}
            onClick={() => {
              tap();
              player.playTracks([track], 0, { shuffle: false, from: { label: 'Von', name: user.name } });
            }}
            aria-label="Abspielen"
          >
            <Icon name="play" size={22} />
          </button>
        </div>
      </section>

      {friend && <Reply user={user} item={item} go={go} />}
    </div>
  );
}

// Reagieren und antworten: geht als Nachricht in den Chat. Wer den Hinweis zum Chat noch nicht gesehen hat, kommt erst dorthin.
function Reply({ user, item, go }) {
  const { profile } = useMyProfile();
  const allowed = chatNoticeSeen(profile?.id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (message, done) => {
    if (busy) return;
    tap();
    setBusy(true);
    try {
      await sendText(user.id, about(message, item));
      notice(`An ${user.name} gesendet`, 2000);
      done?.();
    } catch (err) {
      notice(socialErrorText(err), 3500);
    }
    setBusy(false);
  };
  const ready = text.trim();
  return (
    <>
      {allowed && (
        <>
          <div className="act-reactions" role="group" aria-label={`Auf ${item.name} reagieren`}>
            {REACTIONS.map((emoji) => (
              <button key={emoji} disabled={busy} onClick={() => send(emoji)} aria-label={`Mit ${emoji} reagieren`}>
                {emoji}
              </button>
            ))}
          </div>
          <form
            className="act-reply"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) send(ready, () => setText(''));
            }}
          >
            <input className="bare" type="text" maxLength={700} value={text} onChange={(e) => setText(e.target.value)} placeholder={`Antwort an ${user.name} …`} aria-label={`Antwort an ${user.name}`} />
            {ready && (
              <button className="icon-btn" disabled={busy} aria-label="Senden">
                <Icon name="send" size={20} />
              </button>
            )}
          </form>
        </>
      )}
      <button className="act-link act-chat" onClick={() => go(() => showChat(user.id))}>
        Zum Chat
      </button>
    </>
  );
}
