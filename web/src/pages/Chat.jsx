import { fromPlaylist } from '../playsFrom.js';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { jf } from '../api.js';
import { arrivals, createOutbox } from '../chatOutbox.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { isLive, NowLine, useFriendsNow } from '../FriendActivity.jsx';
import { timeOfDay } from '../format.js';
import { LiveFace } from '../friendParts.jsx';
import { Icon } from '../icons.jsx';
import { useNarrow } from '../narrow.js';
import { loadPlaylist } from '../offline.js';
import { PlaylistArt } from '../playlistArt.jsx';
import { toTrack, usePlayerActions, usePlayerValue } from '../player.jsx';
import { Avatar, ItemPicker, shareErrorText } from '../ShareSheet.jsx';
import { chatNoticeSeen, createShare, loadMe, loadOlder, loadWrapped, markChatNoticeSeen, openChat, refreshLists, revokeShare, sendPlaylist, sendReaction, sendText, sendTrack, socialErrorText, useChat, useMyProfile, useShares, useUnread } from '../social.js';
import { useTint } from '../tint.js';
import { notice } from '../toast.js';
import { PlaylistSheet } from './music/PlaylistDialogs.jsx';
import { dayLabel, sameGroup } from './chatTime.js';

// Der Chat mit einem Freund. Text steht nur als React-Text (white-space: pre-wrap in social.css), nie als HTML und
// ohne automatische Links. Songs und Playlists erscheinen als kleine Karten mit Abspielen.

// Entwürfe bleiben je Freund stehen, solange die App läuft
const drafts = new Map();
const outbox = createOutbox(sendText);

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

export default function Chat({ friendId, name, single, onBack, onProfile, open }) {
  const me = useMyProfile();
  const [meFailed, setMeFailed] = useState(false);
  useEffect(() => {
    if (!me.loaded) loadMe().catch(() => setMeFailed(true));
  }, [me.loaded]);
  const account = me.profile?.id || (meFailed ? 'unbekannt' : null);
  const [confirmed, setConfirmed] = useState(false);
  const acknowledged = confirmed || (account !== null && chatNoticeSeen(account));

  if (account === null) return <Frame name={name} friendId={friendId} single={single} onBack={onBack} onProfile={onProfile}><ChatSkeleton /></Frame>;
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
  return <Thread key={friendId} account={account} friendId={friendId} name={name} single={single} onBack={onBack} onProfile={onProfile} open={open} />;
}

// Der Kopf sagt, was der Freund gerade hört; sonst führt er wie gehabt zum Profil
function Frame({ name, friendId, single, onBack, onProfile, children }) {
  const root = useRef(null);
  const now = useFriendsNow(root).get(friendId);
  const live = isLive(now);
  return (
    <section className="chat" aria-label={`Chat mit ${name}`} ref={root}>
      <header className="chat-head">
        {single && (
          <button className="icon-btn" onClick={onBack} aria-label="Zurück" title="Zurück">
            <Icon name="back" size={22} />
          </button>
        )}
        <button className="chat-who" onClick={() => onProfile(friendId)} title={`Profil von ${name}`}>
          <LiveFace id={friendId} name={name} live={live} />
          <span className="chat-who-text">
            <strong>{name}</strong>
            {live ? <NowLine now={now} /> : <small>Profil ansehen</small>}
          </span>
        </button>
      </header>
      {children}
    </section>
  );
}

// Gleiche leere Liste in jedem Zeichnen, damit die Memos darunter stabil bleiben
const NONE = [];

// Platzhalter in der Form eines Gesprächs, solange der Verlauf lädt
function ChatSkeleton() {
  return (
    <div className="chat-skeleton" role="status" aria-label="Nachrichten werden geladen">
      {[46, 62, 38, 54, 30].map((width, i) => (
        <span key={i} className={i === 2 || i === 4 ? 'mine' : undefined} style={{ width: `${width}%` }} />
      ))}
    </div>
  );
}

function Thread({ account, friendId, name, single, onBack, onProfile, open }) {
  const chat = useChat(friendId);
  const unread = useUnread();
  const shares = useShares();
  const player = usePlayerActions();
  const all = chat?.messages ?? NONE;
  // Angezeigt werden nur echte Nachrichten, Reaktionen hängen an ihnen
  const stored = useMemo(() => all.filter((m) => m.type !== 'reaction'), [all]);
  // Dazu, was noch unterwegs ist: Es steht sofort da und behält seinen Platz, wenn der Dienst es bestätigt
  const box = `${account}:${friendId}`;
  const waiting = useSyncExternalStore(outbox.subscribe, () => outbox.get(box));
  const [kept] = useState(() => new Map()); // Nummer der Nachricht → Schlüssel, unter dem sie schon dastand
  const messages = useMemo(() => {
    const here = arrivals(waiting, stored, friendId);
    here.forEach((key, id) => kept.set(id, key));
    const known = new Set(here.values());
    const open = waiting.filter((e) => !known.has(e.id));
    return open.length ? [...stored, ...open.map((e) => ({ id: e.id, from: account, at: e.at, type: 'text', text: e.text, state: e.state }))] : stored;
  }, [waiting, stored, friendId, account, kept]);
  useEffect(() => {
    if (waiting.some((e) => e.state === 'failed')) outbox.arrived(box, new Set(arrivals(waiting, stored, friendId).values()));
  }, [waiting, stored, friendId, box]);
  const [reacting, setReacting] = useState(null); // eigene Reaktion, die noch unterwegs ist: { target, emoji }
  const reactions = useMemo(() => reactionsOf(reacting ? [...all, { type: 'reaction', from: account, ...reacting }] : all), [all, reacting, account]);
  const [picking, setPicking] = useState(null); // Nummer der Nachricht, deren Reaktionsleiste offen ist
  const react = async (target, emoji) => {
    setPicking(null);
    const mine = reactions.get(target)?.find((r) => r.from !== friendId)?.emoji || '';
    const next = mine === emoji ? '' : emoji;
    setReacting({ target, emoji: next });
    try {
      await sendReaction(friendId, target, next);
    } catch (err) {
      fail(err);
      notice(err?.status === 400 ? 'Reaktionen gehen erst, wenn der Dienst am Server aktualisiert ist.' : socialErrorText(err));
    }
    setReacting(null);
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
  // Wird die Fläche kleiner (Tastatur am Handy, mehrzeiliger Entwurf), bleibt die letzte Nachricht zu sehen
  useEffect(() => {
    const element = log.current;
    if (!element) return undefined;
    const watch = new ResizeObserver(() => {
      if (stick.current) element.scrollTop = element.scrollHeight;
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  // Was beim Öffnen schon dastand, steht einfach da; was danach kommt, gleitet herein
  const [seen, setSeen] = useState(null);
  const newest = stored.at(-1)?.id ?? 0;
  useEffect(() => {
    if (seen === null && chat && !chat.loading) setSeen(newest);
  }, [seen, chat, newest]);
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
  const [limitUntil, setLimitUntil] = useState(0);
  const [attaching, setAttaching] = useState(false);

  const fail = (err) => {
    if (err?.status === 429) setLimitUntil(Date.now() + (err.retryAfter || 30) * 1000);
  };
  const deliver = async (job) => {
    await job;
    const err = outbox.get(box).find((e) => e.state === 'failed')?.error;
    if (err) fail(err);
  };
  const send = (text) => {
    stick.current = true;
    deliver(outbox.add(box, friendId, text, newest));
  };
  const failed = waiting.filter((e) => e.state === 'failed');

  const gone = chat?.gone;
  const loadFailed = chat?.error && !stored.length && !chat?.loading;
  let day = null;
  return (
    <Frame name={name} friendId={friendId} single={single} onBack={onBack} onProfile={onProfile}>
      <div className="chat-log" ref={log} onScroll={onScroll} role="log" aria-label="Nachrichten" aria-live="polite">
        {chat?.hasMore && (
          <button className="ghost chat-older" onClick={older} disabled={chat.loadingOlder}>
            {chat.loadingOlder ? 'Ältere Nachrichten werden geladen …' : 'Ältere Nachrichten laden'}
          </button>
        )}
        {chat?.loading && !messages.length && <ChatSkeleton />}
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
            <div key={kept.get(m.id) || m.id} className={m.state || (seen !== null && m.id > seen && !kept.has(m.id)) || kept.has(m.id) ? 'chat-row fresh' : 'chat-row'}>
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
        <Composer friendId={friendId} name={name} limitUntil={limitUntil} onSend={send} onAttach={() => setAttaching(true)}>
          {chat?.error && messages.length > 0 && !failed.length && (
            <p className="error soc-error chat-problem" role="alert">
              {chat.error}
            </p>
          )}
          {failed.length > 0 && (
            <div className="chat-failed" role="alert">
              <span>Nicht gesendet. {socialErrorText(failed[0].error)}</span>
              <button type="button" className="ghost" onClick={() => deliver(outbox.retry(box, friendId))}>
                Erneut senden
              </button>
              <button type="button" className="ghost" onClick={() => outbox.drop(box)}>
                Verwerfen
              </button>
            </div>
          )}
        </Composer>
      )}
      {attaching && <Attach friendId={friendId} name={name} onClose={() => setAttaching(false)} onFail={fail} stick={stick} />}
    </Frame>
  );
}

// Die Eingabezeile. Was man tippt und wie lange eine Sendesperre noch dauert, gehört ihr allein: Kein Buchstabe zeichnet
// den Verlauf neu. children: Meldungen über dem Feld, während einer Sperre steht dort die Wartezeit.
function Composer({ friendId, name, limitUntil, onSend, onAttach, children }) {
  const phoneLike = useNarrow() || document.documentElement.classList.contains('touch');
  const [draft, setDraft] = useState(() => drafts.get(friendId) || '');
  const field = useRef(null);
  useEffect(() => {
    drafts.set(friendId, draft);
  }, [friendId, draft]);
  useLayoutEffect(() => {
    const element = field.current;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }, [draft]);
  useEffect(() => {
    if (!phoneLike) field.current.focus({ preventScroll: true });
  }, [phoneLike]);
  // Zeichnet die Wartezeit neu, bis die Sperre abgelaufen ist
  const [, tick] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (limitUntil <= Date.now()) return undefined;
    const timer = setInterval(() => {
      if (Date.now() >= limitUntil) clearInterval(timer);
      tick();
    }, 500);
    return () => clearInterval(timer);
  }, [limitUntil]);
  const wait = Math.max(0, Math.ceil((limitUntil - Date.now()) / 1000));
  const limited = wait > 0;
  const text = draft.trim();
  const send = () => {
    if (!text || limited) return;
    setDraft('');
    onSend(text);
  };
  return (
    <form
      className="chat-compose"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {limited ? (
        <p className="chat-problem chat-limit" role="status">
          Du schreibst zu schnell. In {wait} s geht es weiter.
        </p>
      ) : (
        children
      )}
      {/* Senden nimmt dem Feld nicht den Fokus: Die Tastatur am Handy bleibt offen */}
      <div className="chat-compose-row">
        <button type="button" className="icon-btn" onClick={onAttach} aria-label="Titel oder Playlist anhängen" title="Titel oder Playlist anhängen" disabled={limited}>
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
        <button type="submit" onMouseDown={(e) => e.preventDefault()} className={text ? 'icon-btn chat-send ready' : 'icon-btn chat-send'} disabled={!text || limited} aria-label="Senden" title="Senden">
          <Icon name="send" size={22} />
        </button>
      </div>
      {draft.length >= 900 && <small className="mono dim chat-count">{draft.length} / 1000</small>}
    </form>
  );
}

function Message({ m, opens, closes, mine, friendId, name, player, shares, open, reacts, picking, onPick, onReact }) {
  const card = m.wrapped || m.type !== 'text';
  const line = ['msg-line', mine && 'mine', opens && 'opens', closes && 'closes', reacts && 'reacted', m.state].filter(Boolean).join(' ');
  // Langes Drücken (Finger) oder Rechtsklick öffnet die Leiste, Doppeltipp setzt gleich ein Herz wie bei Spotify
  const hold = useRef(null);
  // Was noch nicht beim Dienst liegt, hat keine Nummer: Reagieren geht erst danach
  const press = m.state ? {} : {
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
      <div className={['msg', mine && 'mine', card && 'card'].filter(Boolean).join(' ')} title={closes ? undefined : timeOfDay(m.at)} {...press}>
        {m.wrapped && <WrappedMessage key={friendId + ':' + m.id} friendId={friendId} id={m.id} owner={mine ? null : name} />}
        {m.type === 'text' && (!m.wrapped || m.text !== 'MX Audio · Rückblick') && <p className="msg-text">{m.text}</p>}
        {m.type === 'track' && <TrackCard m={m} name={name} player={player} open={open} />}
        {m.type === 'playlist' && <PlaylistCard m={m} mine={mine} name={name} player={player} shares={shares} open={open} />}
      </div>
      {reacts && (
        <button className="msg-reacts" onClick={() => onPick(true)} aria-label={`Reaktionen: ${reacts.map((r) => `${r.from === friendId ? name : 'du'} ${r.emoji}`).join(', ')}`}>
          {[...new Set(reacts.map((r) => r.emoji))].join('')}
          {reacts.length > 1 && <span>{reacts.length}</span>}
        </button>
      )}
      {/* Innerhalb einer Gruppe nur für Screenreader; sichtbar steht die Zeit am Ende der Gruppe */}
      <time className={closes ? 'msg-time' : 'msg-time soc-sr'} dateTime={new Date(m.at).toISOString()}>
        {m.state === 'sending' ? 'Wird gesendet …' : timeOfDay(m.at)}
      </time>
    </div>
  );
}

// Die sechs Reaktionen über der Nachricht; die eigene ist markiert, erneutes Antippen nimmt sie zurück
function ReactionBar({ current, onReact, onClose, mine }) {
  const bar = useRef(null);
  // Sie schwebt über der Nachricht, ohne den Verlauf zu verschieben; ganz oben im Verlauf steht sie darunter
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const top = bar.current.closest('.chat-log')?.getBoundingClientRect().top ?? 0;
    setBelow(bar.current.getBoundingClientRect().top < top + 4);
  }, []);
  useEffect(() => {
    bar.current?.querySelector('button')?.focus({ preventScroll: true });
    const away = (e) => !bar.current?.contains(e.target) && onClose();
    // Esc schließt nur die Leiste, nicht gleich das Fenster des Chats darunter
    const key = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key, true);
    // Zurück-Taste des Handys (native/android.js): im Fenster kommt sie als cancel am Dialog an, auf der Seite als
    // app:close-panel. Auch sie schließt zuerst nur die Leiste.
    const back = (e) => {
      if (e.type === 'cancel' && !e.target.contains(bar.current)) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('cancel', back, true);
    window.addEventListener('app:close-panel', back);
    return () => {
      document.removeEventListener('cancel', back, true);
      window.removeEventListener('app:close-panel', back);
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  return (
    <div className={['msg-react-bar', mine && 'mine', below && 'below'].filter(Boolean).join(' ')} role="group" aria-label="Reagieren" ref={bar}>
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

// Abspielen auf einer Karte; läuft der Titel schon, hält derselbe Knopf ihn an
function CardPlay({ name, onPlay, disabled, on = false, playing = false, player }) {
  return (
    <button className="icon-btn chat-play" onClick={on ? player.toggle : onPlay} disabled={disabled} aria-label={on && playing ? `${name} anhalten` : `${name} abspielen`} title={on && playing ? 'Anhalten' : 'Abspielen'}>
      <Icon name={on && playing ? 'pause' : 'play'} size={18} />
    </button>
  );
}

// Geteilte Songs und Playlists als Karte: Cover mit etwas Rand auf einer Fläche in seiner eigenen Farbe, darunter Titel,
// Künstler und Abspielen. Ein Tipp auf Cover oder Titel öffnet Album oder Playlist.
function Card({ tint, art, title, sub, onOpen, openLabel, children }) {
  const inner = (
    <>
      {art}
      <span className="chat-card-text">
        <strong>{title}</strong>
        <small>{sub}</small>
      </span>
    </>
  );
  return (
    <div className="chat-card" style={tint ? { '--card-tint': tint } : undefined}>
      {onOpen ? (
        <button className="chat-card-open" onClick={onOpen} aria-label={openLabel}>
          {inner}
        </button>
      ) : (
        <div className="chat-card-open">{inner}</div>
      )}
      {children}
    </div>
  );
}

function TrackCard({ m, name, player, open }) {
  const title = m.track?.name || 'Titel';
  const albumId = m.track?.albumId || null;
  const tint = useTint(albumId);
  const on = usePlayerValue((p) => p.track?.id === m.trackId);
  const playing = usePlayerValue((p) => Boolean(p.playing));
  return (
    <Card tint={tint} art={<Cover id={albumId} size={360} />} title={title} sub={['Titel', m.track?.artist].filter(Boolean).join(' · ')} onOpen={albumId ? () => open({ type: 'album', id: albumId }) : null} openLabel={`Album zu ${title} öffnen`}>
      <CardPlay name={title} on={on} playing={playing} player={player} onPlay={() => playTrackById(player, m.trackId, m.track, { label: 'Aus dem Chat', name })} />
    </Card>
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
        <span className="chat-card-text">
          <strong>{playlist.name || 'Playlist'}</strong>
          <small>Playlist · nicht mehr geteilt</small>
        </span>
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
      <Card art={<PlaylistArt id={playlist.id} imageId={null} size={360} />} title={playlist.name} sub="Playlist · live geteilt" onOpen={() => open({ type: 'playlist', id: playlist.id, name: playlist.name })} openLabel={`Playlist ${playlist.name} öffnen`}>
        <CardPlay name={playlist.name} onPlay={play} disabled={busy} player={player} />
      </Card>
      {mine && (
        <button className="ghost chat-card-stop" onClick={stop} disabled={busy}>
          Freigabe beenden
        </button>
      )}
    </>
  );
}

// Song oder Playlist aus der eigenen Bibliothek anhängen
function Attach({ friendId, name, onClose, onFail, stick }) {
  const narrow = useNarrow();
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
  const body = (close) => (
    <>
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
      <button className="ghost" onClick={close}>
        Abbrechen
      </button>
    </>
  );
  // Am Handy ein Blatt von unten wie „Zur Playlist hinzufügen“, am PC das Fenster
  if (narrow) {
    return (
      <PlaylistSheet label="Anhängen" onClose={onClose}>
        {(close) => <div className="soc-attach-sheet">{body(close)}</div>}
      </PlaylistSheet>
    );
  }
  return (
    <Dialog className="picker soc-attach" label="Anhängen" onClose={onClose} closeOnBackdrop>
      <div className="picker-body">{body(onClose)}</div>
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
        {src ? <img src={src} alt={recap ? '' : 'Rückblick vergrößern'} /> : src === false ? 'Karte nicht verfügbar' : 'Rückblick wird geladen …'}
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
