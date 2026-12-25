import { useEffect, useRef, useState } from 'react';
import { Cover } from '../Cover.jsx';
import { Bars, FriendActivity, isLive, useFriendsNow } from '../FriendActivity.jsx';
import { Icon } from '../icons.jsx';
import { useNarrow } from '../narrow.js';
import { MyAvatar } from '../MyAvatar.jsx';
import { Avatar } from '../ShareSheet.jsx';
import { acceptRequest, clearSearch, declineRequest, loadMe, removeFriend, searchUsers, sendRequest, socialErrorText, takeOwnProfile, takeWantedChat, takeWantedProfile, unblockUser, useFriends, useMyProfile, useSocialAvailable, useThreads, useUnread, useUserSearch, watchLists } from '../social.js';
import { byLastMessage, clock, previewOf } from '../threadText.js';
import { useTint } from '../tint.js';
import { notice } from '../toast.js';
import { PlaylistSheet } from './music/PlaylistDialogs.jsx';
import { Backdrop } from './stats/Backdrop.jsx';
import Chat from './Chat.jsx';
import Profile from './Profile.jsx';
import Dialog from '../Dialog.jsx';

// Der Bereich „Freunde“. Breit: links Freunde, Anfragen und Suche, rechts der Chat; ein Profil füllt wie bei Spotify
// die ganze Seite (Maxim 8.12.), der Pfeil oben links führt zurück. Schmal (Handy, Tablet im
// Hochformat): nur die Liste, Chat und Profil liegen als eigene Ebene darüber (natives <dialog>: Esc und die
// Zurück-Taste von Android schließen zuerst die oberste Ebene).

const portraitTouch = () => document.documentElement.classList.contains('touch') && window.matchMedia('(min-width: 761px) and (orientation: portrait)').matches;
function useSingle() {
  const narrow = useNarrow();
  const [portrait, setPortrait] = useState(portraitTouch);
  useEffect(() => {
    const list = window.matchMedia('(orientation: portrait)');
    const update = () => setPortrait(portraitTouch());
    list.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      list.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return narrow || portrait;
}

// Breit bleibt die Auswahl stehen, wenn man den Bereich kurz verlässt
let kept = [];

export default function Social({ open }) {
  const single = useSingle();
  const { friends, loaded } = useFriends();
  const me = useMyProfile();
  const [stack, setStack] = useState(() => (portraitTouch() || window.matchMedia('(max-width: 760px)').matches ? [] : kept));

  useEffect(() => watchLists(), []);
  useEffect(() => {
    if (!me.loaded) loadMe().catch(() => {});
  }, [me.loaded]);
  useEffect(() => {
    if (!single) kept = stack;
  }, [stack, single]);
  // Wer nicht mehr Freund ist (entfernt, blockiert), verschwindet aus der Auswahl
  const myId = me.profile?.id;
  useEffect(() => {
    if (!loaded || !me.loaded) return;
    setStack((now) => {
      const next = now.filter((view) => view.id === myId || friends.some((friend) => friend.id === view.id));
      return next.length === now.length ? now : next;
    });
  }, [loaded, me.loaded, friends, myId]);
  // „Profil“ im Kontomenü: sofort, wenn der Wunsch schon vorliegt, sonst sobald er kommt
  useEffect(() => {
    if (!myId) return undefined;
    const show = () => takeOwnProfile() && setStack([{ type: 'profile', id: myId }]);
    show();
    window.addEventListener('app:own-profile', show);
    return () => window.removeEventListener('app:own-profile', show);
  }, [myId]);

  // Das Profil oder der Chat eines Freundes von einer anderen Seite (Vergleich, Aktivität): wie beim eigenen, nur mit seiner Kennung
  useEffect(() => {
    const show = () => {
      const id = takeWantedProfile();
      const chat = takeWantedChat();
      if (id) setStack([{ type: 'profile', id }]);
      else if (chat) setStack([{ type: 'chat', id: chat }]);
    };
    show();
    window.addEventListener('app:friend-profile', show);
    return () => window.removeEventListener('app:friend-profile', show);
  }, []);

  const nameOf = (id) => (id === myId ? me.profile?.name : friends.find((friend) => friend.id === id)?.name) || 'Freund';
  const push = (view) => setStack((now) => [...now, view]);
  const pop = () => setStack((now) => now.slice(0, -1));
  const clear = () => setStack([]);
  const select = (view) => setStack([view]);
  const message = (id) =>
    setStack((now) => {
      const under = now.at(-2);
      if (under?.type === 'chat' && under.id === id) return now.slice(0, -1);
      return single ? [...now, { type: 'chat', id }] : [{ type: 'chat', id }];
    });

  const render = (view, inSheet, index, back) =>
    view.type === 'chat' ? (
      <Chat key={view.id} friendId={view.id} name={nameOf(view.id)} single={inSheet} onBack={back || clear} onProfile={(id) => push({ type: 'profile', id })} open={open} />
    ) : (
      <Profile key={view.id} id={view.id} single={inSheet} full={!inSheet} onBack={back || (index > 0 ? pop : clear)} onMessage={message} onGone={clear} open={open} />
    );

  const top = stack.at(-1);
  const full = !single && top?.type === 'profile';
  return (
    <div className={single ? 'soc single' : full ? 'soc full' : 'soc'}>
      {!full && <FriendList open={open} single={single} selected={!single ? top : null} onChat={(id) => select({ type: 'chat', id })} onProfile={(id) => select({ type: 'profile', id })} onOwn={() => myId && select({ type: 'profile', id: myId })} own={me.profile?.name} ownOpen={Boolean(myId) && !single && top?.type === 'profile' && top.id === myId} />}
      {!single && (
        <div className="soc-detail">
          {top ? (
            render(top, false, stack.length - 1)
          ) : (
            <div className="soc-empty">
              <Icon name="friends" size={32} />
              {friends.length > 0 && <h2>Wähle einen Chat</h2>}
              <p>{friends.length ? 'Links stehen deine Freunde. Wähle jemanden aus, um zu schreiben.' : 'Hier stehen deine Chats, sobald du Freunde hast.'}</p>
            </div>
          )}
        </div>
      )}
      {single &&
        stack.map((view, index) => (
          <Sheet key={`${view.type}-${view.id}-${index}`} label={view.type === 'chat' ? `Chat mit ${nameOf(view.id)}` : `Profil von ${nameOf(view.id)}`} onClose={pop}>
            {(dismiss) => render(view, true, index, () => dismiss())}
          </Sheet>
        ))}
    </div>
  );
}

// Eine Ebene über der Liste. Die Höhe folgt dem sichtbaren Bereich, damit das Eingabefeld über der Tastatur bleibt.
function Sheet({ label, onClose, children }) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const root = document.documentElement.style;
    const fit = () => {
      root.setProperty('--soc-h', `${viewport.height}px`);
      root.setProperty('--soc-top', `${viewport.offsetTop}px`);
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
      root.removeProperty('--soc-h');
      root.removeProperty('--soc-top');
    };
  }, []);
  return <Dialog className="soc-sheet" label={label} onClose={onClose} exit="down">{children}</Dialog>;
}

// Was in der Zeile eines Freundes unter der letzten Nachricht steht, solange bei ihm Musik läuft
function NowLine({ now }) {
  return (
    <small key={now.item.id} className="soc-live">
      <Bars />
      <span>
        {now.item.name} · {now.item.artist}
      </span>
    </small>
  );
}

function FriendList({ open, single, selected, onChat, onProfile, onOwn, own, ownOpen }) {
  const { friends, incoming, outgoing, blocked, loaded } = useFriends();
  const { threads } = useThreads();
  const unread = useUnread();
  const search = useUserSearch();
  const available = useSocialAvailable();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(null);
  const [showBlocked, setShowBlocked] = useState(false);
  const root = useRef(null);
  const playing = useFriendsNow(root);
  const field = useRef(null);
  useEffect(() => () => clearSearch(), []);

  const run = async (key, call, done) => {
    setBusy(key);
    try {
      await call();
      if (done) notice(done, 2000);
    } catch (err) {
      notice(socialErrorText(err), 3500);
    }
    setBusy(null);
  };

  const ordered = byLastMessage(friends, threads);
  const state = (user) => (friends.some((f) => f.id === user.id) ? 'friends' : outgoing.some((o) => o.id === user.id) ? 'outgoing' : incoming.some((i) => i.id === user.id) ? 'incoming' : blocked.some((b) => b.id === user.id) ? 'blocked' : user.relation || 'none');

  // Die Kontosuche liegt hinter der Lupe; ohne Freunde steht das Feld gleich da
  const [searching, setSearching] = useState(false);
  const searchShown = searching || (loaded && !friends.length);
  const toggleSearch = () => {
    if (searching) {
      setText('');
      clearSearch();
    }
    setSearching(!searching);
  };
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);

  // Am Handy trägt der Kopf die Farbe des Titels, den gerade jemand hört, sonst des zuletzt gehörten
  const heard = [...playing.values()].filter((now) => now.item.hasImage);
  const tintFrom = single ? (heard.find(isLive) || heard[0])?.item.albumId || null : null;
  const measured = useTint(tintFrom);
  const [tint, setTint] = useState(measured);
  if ((measured || !tintFrom) && tint !== measured) setTint(measured);

  return (
    <div className={tint ? 'soc-list sx-tinted' : 'soc-list'} ref={root}>
      {single && <Backdrop color={tint} />}
      <FriendActivity Frame={PlaylistSheet} open={open} title="Was deine Freunde hören" look="covers" />

      <header className="soc-head">
        <h2 className="section-title">Nachrichten</h2>
        <button className="icon-btn" onClick={toggleSearch} aria-expanded={searchShown} aria-label={searching ? 'Suche schließen' : 'Konto suchen'} title={searching ? 'Suche schließen' : 'Konto suchen'}>
          <Icon name={searching ? 'close' : 'search'} size={22} />
        </button>
      </header>

      {searchShown && (
        <label className="search soc-search">
          <Icon name="search" size={18} />
          <input
            ref={field}
            className="bare"
            type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              searchUsers(e.target.value);
            }}
            placeholder="Konto suchen"
            aria-label="Konto suchen"
          />
        </label>
      )}

      {text.trim().length >= 2 && (
        <section className="soc-block" aria-label="Suchergebnisse">
          {search.loading && !search.results.length && <p className="widget-note">Sucht …</p>}
          {search.error && (
            <p className="error soc-error" role="alert">
              {search.error}
            </p>
          )}
          {!search.loading && !search.error && !search.results.length && <p className="widget-note">Kein Konto mit „{text.trim()}“.</p>}
          <ul>
            {search.results.map((user) => {
              const relation = state(user);
              return (
                <li key={user.id} className="soc-row">
                  <Avatar id={user.id} name={user.name} />
                  <span className="soc-who">
                    <strong>{user.name}</strong>
                    {user.displayName && <small>{user.displayName}</small>}
                  </span>
                  {relation === 'none' && (
                    <button className="secondary soc-small" disabled={busy === user.id} onClick={() => run(user.id, () => sendRequest(user.id), `Anfrage an ${user.name} geschickt`)}>
                      Anfragen
                    </button>
                  )}
                  {relation === 'outgoing' && <span className="dim soc-state">Angefragt</span>}
                  {relation === 'incoming' && (
                    <button className="primary soc-small" disabled={busy === user.id} onClick={() => run(user.id, () => acceptRequest(user.id), `${user.name} ist jetzt dein Freund`)}>
                      Annehmen
                    </button>
                  )}
                  {relation === 'friends' && (
                    <button className="ghost soc-small" onClick={() => onChat(user.id)}>
                      Schreiben
                    </button>
                  )}
                  {relation === 'blocked' && <span className="dim soc-state">Blockiert</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(incoming.length > 0 || outgoing.length > 0) && (
        <section className="soc-block" aria-label="Anfragen">
          <h3>Anfragen</h3>
          <ul>
            {incoming.map((user) => (
              <li key={user.id} className="soc-row">
                <Avatar id={user.id} name={user.name} />
                <span className="soc-who">
                  <strong>{user.name}</strong>
                  <small>möchte dein Freund sein</small>
                </span>
                <span className="soc-actions">
                  <button className="primary soc-small" disabled={busy === user.id} onClick={() => run(user.id, () => acceptRequest(user.id), `${user.name} ist jetzt dein Freund`)}>
                    Annehmen
                  </button>
                  <button className="ghost soc-small" disabled={busy === user.id} onClick={() => run(user.id, () => declineRequest(user.id))}>
                    Ablehnen
                  </button>
                </span>
              </li>
            ))}
            {outgoing.map((user) => (
              <li key={user.id} className="soc-row">
                <Avatar id={user.id} name={user.name} />
                <span className="soc-who">
                  <strong>{user.name}</strong>
                  <small>wartet auf Antwort</small>
                </span>
                <button className="ghost soc-small" disabled={busy === user.id} onClick={() => run(user.id, () => removeFriend(user.id), 'Anfrage zurückgezogen')}>
                  Zurückziehen
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="soc-block" aria-label="Freunde">
        {!loaded && available === false && (
          <p className="error soc-error" role="alert">
            Freunde sind gerade nicht erreichbar. Die App versucht es von selbst wieder.
          </p>
        )}
        {!loaded && available !== false && (
          <div className="soc-skeleton" role="status" aria-label="Freunde werden geladen">
            <span />
            <span />
            <span />
          </div>
        )}
        {loaded && !friends.length && (
          <div className="soc-empty soc-start">
            <Icon name="friends" size={32} />
            <h2>Noch niemand hier</h2>
            <p>Mit Freunden siehst du, was sie gerade hören, schickst Titel hin und her und teilst Playlists.</p>
            <button className="primary" onClick={() => (searching ? field.current?.focus() : setSearching(true))}>
              Freund suchen
            </button>
          </div>
        )}
        <ul>
          {ordered.map(({ friend, thread }) => {
            const count = unread.byFriend[friend.id] || 0;
            const now = playing.get(friend.id);
            const live = isLive(now);
            return (
              <li key={friend.id} className="soc-friend-item">
                <button className={count > 0 ? 'soc-friend unread' : 'soc-friend'} onClick={() => onChat(friend.id)} aria-current={selected?.id === friend.id ? 'true' : undefined}>
                  <span className={live ? 'soc-face live' : 'soc-face'}>
                    <Avatar id={friend.id} name={friend.name} />
                    {live && <Cover key={now.item.id} id={now.item.hasImage ? now.item.albumId : null} size={96} className="soc-face-cover" />}
                  </span>
                  <span className="soc-who">
                    <strong>{friend.name}</strong>
                    {live && <NowLine now={now} />}
                    <small className={thread ? undefined : 'dim'}>{previewOf(thread)}</small>
                  </span>
                  <span className="soc-meta">
                    {thread && <time className="dim">{clock(thread.last.at)}</time>}
                    {count > 0 && (
                      <b className="soc-count" aria-label={`${count} ungelesen`}>
                        {count > 99 ? '99+' : count}
                      </b>
                    )}
                  </span>
                </button>
                {/* Liegt über dem Bild der Zeile: ein Tipp aufs Bild öffnet das Profil, der Rest der Zeile den Chat */}
                <button className="soc-friend-pic" onClick={() => onProfile(friend.id)} aria-label={`Profil von ${friend.name}`} title={`Profil von ${friend.name}`} />
              </li>
            );
          })}
        </ul>
      </section>

      <button className="soc-me" onClick={onOwn} aria-current={ownOpen ? 'true' : undefined}>
        <MyAvatar name={own || '?'} />
        <span className="soc-who">
          <strong>{own || 'Dein Profil'}</strong>
          <small>Dein Profil</small>
        </span>
        <Icon name="edit" size={16} />
      </button>

      {blocked.length > 0 && (
        <section className="soc-block" aria-label="Blockiert">
          <button className="ghost soc-blocked-toggle" onClick={() => setShowBlocked((now) => !now)} aria-expanded={showBlocked}>
            Blockiert ({blocked.length})
          </button>
          {showBlocked && (
            <ul>
              {blocked.map((user) => (
                <li key={user.id} className="soc-row">
                  <Avatar id={user.id} name={user.name} />
                  <span className="soc-who">
                    <strong>{user.name}</strong>
                  </span>
                  <button className="secondary soc-small" disabled={busy === user.id} onClick={() => run(user.id, () => unblockUser(user.id), `${user.name} ist nicht mehr blockiert`)}>
                    Aufheben
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
