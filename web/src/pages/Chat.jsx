import { fromPlaylist } from '../playsFrom.js';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { useNarrow } from '../narrow.js';
import { loadPlaylist } from '../offline.js';
import { PlaylistArt } from '../playlistArt.jsx';
import { toTrack, usePlayerActions } from '../player.jsx';
import { Avatar, ItemPicker, shareErrorText } from '../ShareSheet.jsx';
import { chatNoticeSeen, createShare, loadMe, loadOlder, loadWrapped, markChatNoticeSeen, openChat, refreshLists, revokeShare, sendPlaylist, sendReaction, sendText, sendTrack, socialErrorText, useChat, useMyProfile, useShares, useUnread } from '../social.js';
import { notice } from '../toast.js';

// Der Chat mit einem Freund. Text steht nur als React-Text (white-space: pre-wrap in social.css), nie als HTML und
// ohne automatische Links. Songs und Playlists erscheinen als kleine Karten mit Abspielen.

// Entwürfe bleiben je Freund stehen, solange die App läuft
const drafts = new Map();

// Reaktionen wie bei Spotify Messages: sechs Zeichen, eins je Person und Nachricht (social/chat.js REACTIONS)
export const REACTIONS = ['❤️', '🔥', '😂', '😮', '😢', '👍'];
// Reaktionen kommen als eigene Einträge im Verlauf; hier werden sie auf ihr Ziel gelegt. Je Person zählt die letzte,
// ein leeres Zeichen nimmt sie zurück. Ergebnis: Ziel-Nummer → [{ from, emoji }]
export function reactionsOf(messages) {
  const byTarget = new Map();
  for (const m of messages) {
    if (m.type !== 'reaction') continue;
    const people = byTarget.get(m.target) || new Map();
    if (m.emoji) people.set(m.from, m.emoji);
    else people.delete(m.from);
    byTarget.set(m.target, people);
  }
  const out = new Map();
  for (const [target, people] of byTarget) if (people.size) out.set(target, [...people].map(([from, emoji]) => ({ from, emoji })));
  return out;
}

const time = (at) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
// Nachrichten derselben Person innerhalb von fünf Minuten bilden eine Gruppe mit einem Zeitstempel am Ende
const GROUP_MS = 5 * 60 * 1000;
const sameGroup = (a, b) => Boolean(a && b) && a.from === b.from && b.at - a.at < GROUP_MS && new Date(a.at).toDateString() === new Date(b.at).toDateString();
function dayLabel(at) {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Heute';
  if (date.toDateString() === yesterday.toDateString()) return 'Gestern';
  return date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

export default function Chat({ friendId, name, single, onBack, onProfile, open }) {
  const me = useMyProfile();
  const [meFailed, setMeFailed] = useState(false);
  useEffect(() => {
    if (!me.loaded) loadMe().catch(() => setMeFailed(true));
  }, [me.loaded]);
  const account = me.profile?.id || (meFailed ? 'unbekannt' : null);
  const [confirmed, setConfirmed] = useState(false);
  const acknowledged = confirmed || (account !== null && chatNoticeSeen(account));

  if (account === null) return <Frame name={name} friendId={friendId} single={single} onBack={onBack} onProfile={onProfile}><p className="widget-note soc-pad" role="status">Chat wird geladen …</p></Frame>;
  if (!acknowledged) {
    return (
      <Frame name={name} friendId={friendId} single={single} onBack={onBack} onProfile={onProfile}>
        <div className="chat-notice soc-pad">
          <h3>Bevor ihr schreibt</h3>
          <p>Nachrichten liegen unverschlüsselt auf dem Server. Wer den Server verwaltet, kann sie technisch lesen. Schreib hier nichts, was niemand außer deinem Freund sehen soll.</p>
          <button
            className="primary"
            onClick={() => {
              markChatNoticeSeen(account);
              setConfirmed(true);
            }}
          >
            Verstanden
          </button>
        </div>
      </Frame>
    );
  }
  return <Thread key={friendId} friendId={friendId} name={name} single={single} onBack={onBack} onProfile={onProfile} open={open} />;
}

function Frame({ name, friendId, single, onBack, onProfile, children }) {
  return (
    <section className="chat" aria-label={`Chat mit ${name}`}>
      <header className="chat-head">
        {single && (
          <button className="icon-btn" onClick={onBack} aria-label="Zurück" title="Zurück">
            <Icon name="back" size={22} />
          </button>
        )}
        <button className="chat-who" onClick={() => onProfile(friendId)} title={`Profil von ${name}`}>
          <Avatar id={friendId} name={name} />
          <span className="chat-who-text">
            <strong>{name}</strong>
            <small>Profil ansehen</small>
          </span>
        </button>
      </header>
      {children}
    </section>
  );
}

// Gleiche leere Liste in jedem Zeichnen, damit die Memos darunter stabil bleiben
const NONE = [];

function Thread({ friendId, name, single, onBack, onProfile, open }) {
  const chat = useChat(friendId);
  const unread = useUnread();
  const shares = useShares();
  const player = usePlayerActions();
  const phoneLike = useNarrow() || document.documentElement.classList.contains('touch');
  const all = chat?.messages ?? NONE;
  // Angezeigt werden nur echte Nachrichten, Reaktionen hängen an ihnen
  const messages = useMemo(() => all.filter((m) => m.type !== 'reaction'), [all]);
  const reactions = useMemo(() => reactionsOf(all), [all]);
  const [picking, setPicking] = useState(null); // Nummer der Nachricht, deren Reaktionsleiste offen ist
  const react = async (target, emoji) => {
    setPicking(null);
    const mine = reactions.get(target)?.find((r) => r.from !== friendId)?.emoji || '';
    try {
      await sendReaction(friendId, target, mine === emoji ? '' : emoji);
    } catch (err) {
      fail(err);
      notice(err?.status === 400 ? 'Reaktionen gehen erst, wenn der Dienst am Server aktualisiert ist.' : socialErrorText(err));
    }
  };
  // Wie viele neue Nachrichten beim Öffnen auf dich warteten: Davor steht die Markierung „Ungelesen“
  const unreadNow = unread.byFriend[friendId] || 0;
  const [fresh, setFresh] = useState(null);
  useEffect(() => {
    setFresh((old) => (old === null ? unreadNow : old));
    return openChat(friendId);
    // Der Wert beim Öffnen zählt, spätere Änderungen nicht
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friendId]);
  const [divider, setDivider] = useState(undefined);
  useEffect(() => {
    if (divider !== undefined || fresh === null || !messages.length || chat?.loading) return;
    const incoming = messages.filter((m) => m.from === friendId);
    setDivider(fresh > 0 && incoming.length ? incoming[Math.max(0, incoming.length - fresh)].id : null);
  }, [divider, fresh, messages, chat?.loading, friendId]);

  // Scrollen: unten bleiben, solange man unten ist; ältere Nachrichten oben einfügen, ohne dass die Ansicht springt
  const log = useRef(null);
  const stick = useRef(true);
  const anchor = useRef(null);
  const firstId = useRef(null);
  const lastId = useRef(null);
  const shownDivider = useRef(undefined);
  useLayoutEffect(() => {
    const element = log.current;
    if (!element) return;
    const first = messages[0]?.id ?? null;
    const last = messages.at(-1)?.id ?? null;
    if (anchor.current && first !== firstId.current) {
      element.scrollTop = element.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
    } else if (stick.current && (last !== lastId.current || firstId.current === null || divider !== shownDivider.current)) {
      // Auch die Markierung „Ungelesen“ kommt erst nach dem ersten Zeichnen dazu und schiebt die Liste
      element.scrollTop = element.scrollHeight;
    }
    firstId.current = first;
    lastId.current = last;
    shownDivider.current = divider;
  });
  const older = useCallback(async () => {
    const element = log.current;
    if (!element || chat?.loadingOlder || chat?.hasMore === false) return;
    anchor.current = { height: element.scrollHeight, top: element.scrollTop };
    try {
      await loadOlder(friendId);
    } catch (err) {
      anchor.current = null;
      notice(socialErrorText(err));
    }
  }, [chat?.loadingOlder, chat?.hasMore, friendId]);
  const onScroll = (e) => {
    const element = e.currentTarget;
    stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    if (element.scrollTop < 60 && chat?.hasMore) older();
  };

  // Senden
  const [draft, setDraft] = useState(() => drafts.get(friendId) || '');
  const field = useRef(null);
  useEffect(() => {
    drafts.set(friendId, draft);
  }, [friendId, draft]);
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }, [draft]);
  useEffect(() => {
    if (!phoneLike) field.current?.focus({ preventScroll: true });
  }, [friendId, phoneLike]);
  const [limitUntil, setLimitUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (limitUntil <= Date.now()) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [limitUntil]);
  const wait = Math.max(0, Math.ceil((limitUntil - now) / 1000));
  const [attaching, setAttaching] = useState(false);

  const fail = (err) => {
    if (err?.status === 429) {
      setLimitUntil(Date.now() + (err.retryAfter || 30) * 1000);
      setNow(Date.now());
    }
  };
  const send = async () => {
    const text = draft.trim();
    if (!text || chat?.sending || wait > 0 || chat?.gone) return;
    stick.current = true;
    try {
      await sendText(friendId, text);
      setDraft('');
    } catch (err) {
      fail(err);
    }
  };

  const gone = chat?.gone;
  const limited = wait > 0;
  const loadFailed = chat?.error && !messages.length && !chat?.loading;
  let day = null;
  return (
    <Frame name={name} friendId={friendId} single={single} onBack={onBack} onProfile={onProfile}>
      <div className="chat-log" ref={log} onScroll={onScroll} role="log" aria-label="Nachrichten" aria-live="polite">
        {chat?.hasMore && (
          <button className="ghost chat-older" onClick={older} disabled={chat.loadingOlder}>
            {chat.loadingOlder ? 'Ältere Nachrichten werden geladen …' : 'Ältere Nachrichten laden'}
          </button>
        )}
        {chat?.loading && !messages.length && <p className="widget-note chat-state" role="status">Nachrichten werden geladen …</p>}
        {loadFailed && (
          <p className="error soc-error chat-state" role="alert">
            {chat.error} Es wird automatisch erneut versucht.
          </p>
        )}
        {!chat?.loading && !loadFailed && !gone && chat && !messages.length && (
          <div className="chat-first">
            <Avatar id={friendId} name={name} />
            <strong>{name}</strong>
            <p>Noch keine Nachrichten. Schreib die erste oder schick einen Titel.</p>
          </div>
        )}
        {messages.map((m, index) => {
          const label = dayLabel(m.at);
          const heading = label !== day;
          day = label;
          const after = messages[index + 1];
          const opens = heading || divider === m.id || !sameGroup(messages[index - 1], m);
          const closes = !sameGroup(m, after) || divider === after?.id;
          return (
            <div key={m.id} className="chat-row">
              {heading && <p className="chat-day">{label}</p>}
              {divider === m.id && <p className="chat-unread">Ungelesen</p>}
              <Message
                m={m}
                opens={opens}
                closes={closes}
                mine={m.from !== friendId}
                friendId={friendId}
                name={name}
                player={player}
                shares={shares}
                open={open}
                reacts={reactions.get(m.id)}
                picking={picking === m.id}
                onPick={(on) => setPicking(on ? m.id : null)}
                onReact={(emoji) => react(m.id, emoji)}
              />
            </div>
          );
        })}
      </div>
      {gone ? (
        <div className="chat-gone soc-pad">
          <p>Diesen Chat gibt es nicht mehr. Ihr seid nicht mehr befreundet.</p>
          <button className="secondary" onClick={onBack}>
            Zur Liste
          </button>
        </div>
      ) : (
        <form
          className="chat-compose"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {chat?.error && messages.length > 0 && !limited && (
            <p className="error soc-error chat-problem" role="alert">
              {chat.error}
            </p>
          )}
          {limited && (
            <p className="chat-problem chat-limit" role="status">
              Du schreibst zu schnell. In {wait} s geht es weiter.
            </p>
          )}
          <div className="chat-compose-row">
            <button type="button" className="icon-btn" onClick={() => setAttaching(true)} aria-label="Titel oder Playlist anhängen" title="Titel oder Playlist anhängen" disabled={limited}>
              <Icon name="plus" size={22} />
            </button>
            <textarea
              ref={field}
              rows={1}
              value={draft}
              maxLength={1000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !phoneLike && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Nachricht schreiben"
              aria-label={`Nachricht an ${name}`}
            />
            <button type="submit" className="icon-btn chat-send" disabled={!draft.trim() || chat?.sending || limited} aria-label="Senden" title="Senden">
              <Icon name="send" size={22} />
            </button>
          </div>
          {draft.length >= 900 && <small className="mono dim chat-count">{draft.length} / 1000</small>}
        </form>
      )}
      {attaching && <Attach friendId={friendId} name={name} onClose={() => setAttaching(false)} onFail={fail} stick={stick} />}
    </Frame>
  );
}

function Message({ m, opens, closes, mine, friendId, name, player, shares, open, reacts, picking, onPick, onReact }) {
  const card = m.wrapped || m.type !== 'text';
  const line = ['msg-line', mine && 'mine', opens && 'opens', closes && 'closes', reacts && 'reacted'].filter(Boolean).join(' ');
  // Langes Drücken (Finger) oder Rechtsklick öffnet die Leiste, Doppeltipp setzt gleich ein Herz wie bei Spotify
  const hold = useRef(null);
  const press = {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return;
      clearTimeout(hold.current);
      hold.current = setTimeout(() => onPick(true), 450);
    },
    onPointerUp: () => clearTimeout(hold.current),
    onPointerMove: () => clearTimeout(hold.current),
    onPointerCancel: () => clearTimeout(hold.current),
    onContextMenu: (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      onPick(true);
    },
    onDoubleClick: (e) => {
      if (e.target.closest('button')) return;
      window.getSelection?.()?.removeAllRanges();
      onReact('❤️');
    },
  };
  const ownEmoji = reacts?.find((r) => r.from !== friendId)?.emoji;
  return (
    <div className={line}>
      {picking && <ReactionBar current={ownEmoji} onReact={onReact} onClose={() => onPick(false)} mine={mine} />}
      <div className={['msg', mine && 'mine', card && 'card'].filter(Boolean).join(' ')} title={closes ? undefined : time(m.at)} {...press}>
        {m.wrapped && <WrappedMessage key={friendId + ':' + m.id} friendId={friendId} id={m.id} owner={mine ? null : name} />}
        {m.type === 'text' && (!m.wrapped || m.text !== 'MX Audio · Rückblick') && <p className="msg-text">{m.text}</p>}
        {m.type === 'track' && <TrackCard m={m} name={name} player={player} />}
        {m.type === 'playlist' && <PlaylistCard m={m} mine={mine} friendId={friendId} name={name} player={player} shares={shares} open={open} />}
      </div>
      {reacts && (
        <button className="msg-reacts" onClick={() => onPick(true)} aria-label={`Reaktionen: ${reacts.map((r) => `${r.from === friendId ? name : 'du'} ${r.emoji}`).join(', ')}`}>
          {[...new Set(reacts.map((r) => r.emoji))].join('')}
          {reacts.length > 1 && <span>{reacts.length}</span>}
        </button>
      )}
      {/* Innerhalb einer Gruppe nur für Screenreader; sichtbar steht die Zeit am Ende der Gruppe */}
      <time className={closes ? 'msg-time' : 'msg-time soc-sr'} dateTime={new Date(m.at).toISOString()}>
        {time(m.at)}
      </time>
    </div>
  );
}

// Die sechs Reaktionen über der Nachricht; die eigene ist markiert, erneutes Antippen nimmt sie zurück
function ReactionBar({ current, onReact, onClose, mine }) {
  const bar = useRef(null);
  useEffect(() => {
    bar.current?.querySelector('button')?.focus({ preventScroll: true });
    const away = (e) => !bar.current?.contains(e.target) && onClose();
    const key = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);
  return (
    <div className={mine ? 'msg-react-bar mine' : 'msg-react-bar'} role="group" aria-label="Reagieren" ref={bar}>
      {REACTIONS.map((emoji) => (
        <button key={emoji} aria-pressed={current === emoji} onClick={() => onReact(emoji)} aria-label={`Mit ${emoji} reagieren`}>
          {emoji}
        </button>
      ))}
    </div>
  );
}

// Spielt einen Titel aus einer Karte oder einer Liste im Profil. Erst wird er in der eigenen Bibliothek nachgeschlagen,
// sonst spielt, was die Karte selbst mitbringt.
export async function playTrackById(player, trackId, info, from) {
  let track = null;
  try {
    const item = (await jf('Items', { ids: trackId })).Items?.[0];
    if (item) track = toTrack(item);
  } catch {
    // Dann spielt, was die Karte selbst mitbringt
  }
  const t = info || {};
  const cover = t.albumId && t.hasImage !== false ? t.albumId : null;
  track ||= { id: trackId, name: t.name || 'Titel', artist: t.artist || '', mainArtist: t.artist || '', album: '', albumId: t.albumId || null, artistId: null, imageId: cover, durationMs: 0, favorite: false, hasLyrics: false, gainDb: null };
  player.playTracks([track], 0, { from });
}

// Geteilte Songs und Playlists als große Karte wie bei Spotify: Cover oben, darunter Titel, Künstler und Abspielen
function TrackCard({ m, name, player }) {
  const title = m.track?.name || 'Titel';
  return (
    <div className="chat-card">
      <Cover id={m.track?.albumId || null} size={360} />
      <div className="chat-card-foot">
        <span className="chat-card-text">
          <strong>{title}</strong>
          <small>{['Titel', m.track?.artist].filter(Boolean).join(' · ')}</small>
        </span>
        <button className="icon-btn chat-play" onClick={() => playTrackById(player, m.trackId, m.track, { label: 'Aus dem Chat', name })} aria-label={`${title} abspielen`} title="Abspielen">
          <Icon name="play" size={18} />
        </button>
      </div>
    </div>
  );
}

function PlaylistCard({ m, mine, name, player, shares, open }) {
  const playlist = m.playlist || {};
  const known = [...shares.outgoing, ...shares.incoming].find((share) => share.id === m.shareId);
  // Eine zurückgezogene Freigabe zeigt der Dienst beim nächsten Laden, die Listen (alle 30 s) schon früher
  // Ist die Freigabe in den Listen noch nicht bekannt (eben erst geteilt), werden sie einmal aufgefrischt, bevor die Karte als beendet gilt
  const [checked, setChecked] = useState(false);
  const missing = playlist.active && shares.loaded && !known;
  useEffect(() => {
    if (missing && !checked) refreshLists().finally(() => setChecked(true));
  }, [missing, checked]);
  const active = Boolean(playlist.active) && !(shares.loaded && ((missing && checked) || known?.revokePending));
  const [busy, setBusy] = useState(false);
  if (!active) {
    return (
      <div className="chat-card off">
        <div className="chat-card-foot">
          <span className="chat-card-text">
            <strong>{playlist.name || 'Playlist'}</strong>
            <small>Playlist · nicht mehr geteilt</small>
          </span>
        </div>
      </div>
    );
  }
  const play = async () => {
    setBusy(true);
    try {
      const tracks = (await loadPlaylist(playlist.id)).Items.filter((item) => item.Type === 'Audio').map(toTrack);
      if (!tracks.length) notice('Die Playlist ist leer.');
      else player.playTracks(tracks, 0, { from: fromPlaylist(playlist.id, playlist.name) });
    } catch {
      notice('Die Playlist lässt sich nicht öffnen. Vielleicht wird sie nicht mehr geteilt.');
    }
    setBusy(false);
  };
  const stop = async () => {
    setBusy(true);
    try {
      await revokeShare(m.shareId);
      notice(`„${playlist.name}“ wird nicht mehr mit ${name} geteilt`, 2200);
    } catch (err) {
      notice(socialErrorText(err));
    }
    setBusy(false);
  };
  return (
    <>
      <div className="chat-card">
        <PlaylistArt id={playlist.id} imageId={null} size={360} />
        <div className="chat-card-foot">
          <span className="chat-card-text">
            <strong>{playlist.name}</strong>
            <small>Playlist · live geteilt</small>
          </span>
          <button className="icon-btn chat-play" onClick={play} disabled={busy} aria-label={`${playlist.name} abspielen`} title="Abspielen">
            <Icon name="play" size={18} />
          </button>
        </div>
      </div>
      <div className="chat-card-actions">
        <button className="ghost" onClick={() => open({ type: 'playlist', id: playlist.id, name: playlist.name })}>
          Öffnen
        </button>
        {mine && (
          <button className="ghost" onClick={stop} disabled={busy}>
            Freigabe beenden
          </button>
        )}
      </div>
    </>
  );
}

// Song oder Playlist aus der eigenen Bibliothek anhängen
function Attach({ friendId, name, onClose, onFail, stick }) {
  const [kind, setKind] = useState('track');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const pick = async (item) => {
    setBusy(true);
    setError(null);
    stick.current = true;
    try {
      if (kind === 'track') await sendTrack(friendId, item.Id);
      else {
        const share = await createShare(item.Id, friendId);
        if (!share?.id) throw new Error('keine Freigabe');
        await sendPlaylist(friendId, share.id);
      }
      onClose();
    } catch (err) {
      onFail(err);
      setError(shareErrorText(err, { type: kind }, { name }));
      setBusy(false);
    }
  };
  return (
    <Dialog className="picker soc-attach" label="Anhängen" onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <h2>An {name} anhängen</h2>
        <div className="tabs" role="group" aria-label="Was anhängen">
          <button aria-pressed={kind === 'track'} onClick={() => setKind('track')}>
            Titel
          </button>
          <button aria-pressed={kind === 'playlist'} onClick={() => setKind('playlist')}>
            Playlist
          </button>
        </div>
        {kind === 'playlist' && <p className="soc-note">Die Playlist wird live geteilt: {name} sieht Änderungen und kann sie abspielen, aber nicht ändern. Du kannst die Freigabe jederzeit beenden.</p>}
        {error && (
          <p className="error soc-error" role="alert">
            {error}
          </p>
        )}
        <ItemPicker key={kind} kind={kind} onPick={pick} disabled={busy} />
        <button className="ghost" onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </Dialog>
  );
}

// Der ganze Jahresrückblick eines Freundes (Recap.jsx), erst beim Öffnen geladen
const SharedRecap = lazy(() => import('./stats/Recap.jsx'));

// Karte aus einem Rückblick. Kam der ganze Rückblick mit (recap), spielt ein Tipp ihn mit allen Animationen ab, sonst
// zeigt er die Karte groß. owner: Name des Freundes (null bei eigenen Nachrichten).
function WrappedMessage({ friendId, id, owner }) {
  const ref = useRef(null);
  const [src, setSrc] = useState(null);
  const [recap, setRecap] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      loadWrapped(friendId, id).then(({ image, recap: whole }) => {
        if (!active) return;
        setSrc(`data:image/jpeg;base64,${image}`);
        if (whole && typeof whole === 'object') setRecap(whole);
      }).catch(() => { if (active) setSrc(false); });
    }, { rootMargin: '320px' });
    observer.observe(ref.current);
    return () => { active = false; observer.disconnect(); };
  }, [friendId, id]);
  return (
    <>
      <button ref={ref} className="msg-wrapped" disabled={!src} onClick={() => setOpen(true)} aria-label={recap ? 'Rückblick ansehen' : undefined}>
        {src ? <img src={src} alt={recap ? '' : 'Rückblick vergrößern'} /> : src === false ? 'Karte nicht verfügbar' : 'Rückblick …'}
        {recap && (
          <span className="msg-wrapped-play">
            <Icon name="play" size={18} />
            Rückblick ansehen
          </span>
        )}
      </button>
      {open && recap && (
        <Suspense fallback={null}>
          <SharedRecap recap={recap} owner={owner} onClose={() => setOpen(false)} />
        </Suspense>
      )}
      {open && !recap && <Dialog className="wrapped-zoom" label="Rückblick" onClose={() => setOpen(false)} closeOnBackdrop>
        <button onClick={() => setOpen(false)} aria-label="Schließen"><img src={src} alt="Rückblick" /></button>
      </Dialog>}
    </>
  );
}
