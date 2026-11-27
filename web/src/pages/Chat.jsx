import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { useNarrow } from '../narrow.js';
import { loadPlaylist } from '../offline.js';
import { PlaylistArt } from '../playlistArt.jsx';
import { toTrack, usePlayerActions } from '../player.jsx';
import { Avatar, ItemPicker, shareErrorText } from '../ShareSheet.jsx';
import { createShare, loadMe, loadOlder, openChat, refreshLists, revokeShare, sendPlaylist, sendText, sendTrack, socialErrorText, useChat, useMyProfile, useShares, useUnread } from '../social.js';
import { notice } from '../toast.js';

// Der Chat mit einem Freund. Text steht nur als React-Text (white-space: pre-wrap in social.css), nie als HTML und
// ohne automatische Links. Songs und Playlists erscheinen als kleine Karten mit Abspielen.

const NOTICE_KEY = 'musikapp.chatNoticeSeen';
const noticeSeen = (id) => {
  try {
    return localStorage.getItem(`${NOTICE_KEY}.${id}`) === '1';
  } catch {
    return false;
  }
};
const rememberNotice = (id) => {
  try {
    localStorage.setItem(`${NOTICE_KEY}.${id}`, '1');
  } catch {
    // Ohne Speicher kommt der Hinweis beim nächsten Start wieder
  }
};

// Entwürfe bleiben je Freund stehen, solange die App läuft
const drafts = new Map();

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
  const acknowledged = confirmed || (account !== null && noticeSeen(account));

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
              rememberNotice(account);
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

function Thread({ friendId, name, single, onBack, onProfile, open }) {
  const chat = useChat(friendId);
  const unread = useUnread();
  const shares = useShares();
  const player = usePlayerActions();
  const phoneLike = useNarrow() || document.documentElement.classList.contains('touch');
  const messages = chat?.messages || [];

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
            <p>Noch keine Nachrichten. Schreib die erste oder schick einen Song.</p>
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
              <Message m={m} opens={opens} closes={closes} mine={m.from !== friendId} friendId={friendId} name={name} player={player} shares={shares} open={open} />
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
            <button type="button" className="icon-btn" onClick={() => setAttaching(true)} aria-label="Song oder Playlist anhängen" title="Song oder Playlist anhängen" disabled={limited}>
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

function Message({ m, opens, closes, mine, friendId, name, player, shares, open }) {
  const line = ['msg-line', mine && 'mine', opens && 'opens', closes && 'closes'].filter(Boolean).join(' ');
  return (
    <div className={line}>
      <div className={mine ? 'msg mine' : 'msg'} title={closes ? undefined : time(m.at)}>
        {m.type === 'text' && <p className="msg-text">{m.text}</p>}
        {m.type === 'track' && <TrackCard m={m} name={name} player={player} />}
        {m.type === 'playlist' && <PlaylistCard m={m} mine={mine} friendId={friendId} name={name} player={player} shares={shares} open={open} />}
      </div>
      {/* Innerhalb einer Gruppe nur für Screenreader; sichtbar steht die Zeit am Ende der Gruppe */}
      <time className={closes ? 'msg-time' : 'msg-time soc-sr'} dateTime={new Date(m.at).toISOString()}>
        {time(m.at)}
      </time>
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

function TrackCard({ m, name, player }) {
  const title = m.track?.name || 'Titel';
  return (
    <div className="chat-card">
      <Cover id={m.track?.albumId || null} size={96} />
      <span className="chat-card-text">
        <strong>{title}</strong>
        {m.track?.artist && <small>{m.track.artist}</small>}
      </span>
      <button className="icon-btn chat-play" onClick={() => playTrackById(player, m.trackId, m.track, { label: 'Aus dem Chat', name })} aria-label={`${title} abspielen`} title="Abspielen">
        <Icon name="play" size={18} />
      </button>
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
        <span className="cover cover-empty">
          <Icon name="queue" />
        </span>
        <span className="chat-card-text">
          <strong>{playlist.name || 'Playlist'}</strong>
          <small>nicht mehr geteilt</small>
        </span>
      </div>
    );
  }
  const play = async () => {
    setBusy(true);
    try {
      const tracks = (await loadPlaylist(playlist.id)).Items.filter((item) => item.Type === 'Audio').map(toTrack);
      if (!tracks.length) notice('Die Playlist ist leer.');
      else player.playTracks(tracks, 0, { from: { label: 'Aus der Playlist', name: playlist.name } });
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
        <PlaylistArt id={playlist.id} imageId={null} size={96} />
        <span className="chat-card-text">
          <strong>{playlist.name}</strong>
          <small>Playlist, live geteilt</small>
        </span>
        <button className="icon-btn chat-play" onClick={play} disabled={busy} aria-label={`${playlist.name} abspielen`} title="Abspielen">
          <Icon name="play" size={18} />
        </button>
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
            Song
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
