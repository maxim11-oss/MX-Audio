import '../profile-settings.css';
import '../profile-spotify.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { jf } from '../api.js';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Bars, isLive } from '../FriendActivity.jsx';
import { ago, serverTime, timesText } from '../format.js';
import { Icon } from '../icons.jsx';
import Menu from '../Menu.jsx';
import { PlaylistArt } from '../playlistArt.jsx';
import { usePlayerActions } from '../player.jsx';
import { Switch } from '../settings/parts.jsx';
import { MyAvatar, pickMyAvatar } from '../MyAvatar.jsx';
import { Avatar, ItemPicker } from '../ShareSheet.jsx';
import { blockUser, loadProfile, removeFriend, saveMe, showProfile, socialErrorText, useFriends, useMyProfile, useProfile } from '../social.js';
import { notice } from '../toast.js';
import { useTint } from '../tint.js';
import { groupedArtist } from '../artistNames.js';
import { playTrackById } from './Chat.jsx';
import { songWho, useWho, whoProps } from './music/PlaysWho.jsx';

// Das Profil: Kopf mit Name, Zahlen und Bio, darunter Lieblingssong, „Hört gerade“, „Zuletzt gehört“, „Diesen Monat“ (Top-Künstler
// und Top-Songs), bei Freunden „Was wir gemeinsam hören“ und Playlists. Angeheftete Playlists öffnet der Dienst für alle Freunde (nur Lesen).
// Das eigene Profil lässt sich bearbeiten (Dialog) und zeigt, was Freunde sehen, mit je einem Schalter. Bei Freunden
// gibt es Nachricht; Freund entfernen und Blockieren stehen im Menü (beide mit Bestätigung). Leere Abschnitte
// verschwinden bei fremden Profilen; beim eigenen steht dort ein kurzer Hinweis mit der passenden Aktion.

const since = (at) => new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export default function Profile({ id, single, full, onBack, onMessage, onGone, open }) {
  const state = useProfile(id);
  const me = useMyProfile();
  const { friends } = useFriends();
  const player = usePlayerActions();
  const isMe = me.profile?.id === id;
  const [editing, setEditing] = useState(false);
  const [whoBox, showWho] = useWho();
  const [asking, setAsking] = useState(null); // 'remove' | 'block'
  useEffect(() => {
    loadProfile(id).catch(() => {});
  }, [id]);

  const profile = state?.profile;
  const pinned = profile?.pinnedPlaylistIds;
  // Lieblingssong und angeheftete Playlists nachschlagen: Der Dienst gibt Freunden Lesezugriff auf angeheftete Playlists
  const wanted = useMemo(() => [profile?.favoriteTrackId, ...(pinned || [])].filter(Boolean).join(','), [profile?.favoriteTrackId, pinned]);
  const [items, setItems] = useState({});
  useEffect(() => {
    if (!wanted) {
      setItems({});
      return undefined;
    }
    let alive = true;
    jf('Items', { ids: wanted })
      .then((data) => alive && setItems(Object.fromEntries((data.Items || []).map((item) => [item.Id, item]))))
      .catch(() => alive && setItems({}));
    return () => {
      alive = false;
    };
  }, [wanted]);

  // Der Kopf färbt sich wie bei Spotify nach einem Bild des Profils: Lieblingssong, sonst Top-Song, sonst was läuft
  const favoriteItem = items[profile?.favoriteTrackId];
  const tint = useTint(
    (favoriteItem?.AlbumPrimaryImageTag && favoriteItem.AlbumId) || state?.top?.tracks?.find((t) => t.hasImage)?.albumId || (profile?.now?.item?.hasImage && profile.now.item.albumId) || null
  );

  const head = (
    <header className="prof-top">
      {(single || full) && onBack && (
        <button className="icon-btn" onClick={onBack} aria-label="Zurück" title="Zurück">
          <Icon name="back" size={22} />
        </button>
      )}
    </header>
  );

  if (!profile) {
    return (
      <section className={`${single ? 'prof single' : full ? 'prof full' : 'prof'} px`} aria-label="Profil">
        {head}
        {!state?.error && !state?.gone && <Loading id={id} isMe={isMe} name={isMe ? me.profile.name : friends.find((friend) => friend.id === id)?.name} />}
        <div className={state?.error || state?.gone ? 'prof-state' : 'soc-sr'}>
          <p className={state?.error ? 'error soc-error' : 'widget-note'} role={state?.error ? 'alert' : 'status'}>
            {state?.gone ? 'Dieses Profil gibt es nicht oder ist für dich nicht sichtbar.' : state?.error || 'Profil wird geladen …'}
          </p>
          {state?.error && !state.gone && (
            <button className="secondary" onClick={() => loadProfile(id).catch(() => {})}>
              Erneut versuchen
            </button>
          )}
        </div>
      </section>
    );
  }

  const favorite = items[profile.favoriteTrackId];
  const playlists = (pinned || []).map((pid) => items[pid]).filter(Boolean);
  const recent = state.recent || [];
  // Top des Monats: nur, wenn der Dienst es kennt (showTop im Profil) und es etwas zu zeigen gibt
  const top = state.top;
  const hasTopData = Boolean(top && (top.artists.length || top.tracks.length));
  const topKnown = profile.showTop !== undefined;
  // Sammeleinträge wie „Jay-Z & Kanye West“ sind keine eigenen Künstler (so zählt es auch die Statistik): weg damit
  const topNames = new Set((top?.artists || []).map((a) => a.name.toLowerCase()));
  const topArtists = (top?.artists || []).filter((a) => !groupedArtist(a.name, (part) => topNames.has(part.toLowerCase())));
  // „Was wir gemeinsam hören“ (nur bei Freunden, nur wenn der Dienst es kennt und es etwas gibt). Je Künstler und Song
  // stehen beide Zahlen da; Sammelnamen wie oben fallen weg, drei Künstler bleiben.
  const common = isMe ? null : state.common;
  const commonNames = new Set((common?.artists || []).map((a) => a.name.toLowerCase()));
  const commonArtists = (common?.artists || []).filter((a) => !groupedArtist(a.name, (part) => commonNames.has(part.toLowerCase()))).slice(0, 3);
  const commonTracks = (common?.tracks || []).slice(0, 3);
  const tip = common?.tip || null;
  const hasCommon = commonArtists.length > 0 || commonTracks.length > 0 || Boolean(tip);
  const first = profile.name;
  const now = profile.now;
  const share = (patch) => saveMe(patch).then(() => loadProfile(id)).catch((err) => notice(socialErrorText(err), 3000));

  const confirm = async () => {
    const kind = asking;
    setAsking(null);
    try {
      if (kind === 'remove') {
        await removeFriend(id);
        notice(`${first} ist nicht mehr dein Freund`, 2200);
      } else {
        await blockUser(id);
        notice(`${first} ist blockiert`, 2200);
      }
      onGone();
    } catch (err) {
      notice(socialErrorText(err));
    }
  };

  // Nur Zahlen, die es wirklich gibt: Playlists im Profil, bei dir die Freunde, bei Freunden seit wann
  const facts = [
    playlists.length > 0 && count(playlists.length, 'öffentliche Playlist', 'öffentliche Playlists'),
    isMe && friends.length > 0 && count(friends.length, 'Freund', 'Freunde'),
    !isMe && profile.since && `Freunde seit ${since(profile.since)}`,
  ].filter(Boolean);

  const nowLabel = now && (now.playing ? 'Pausiert' : `Zuletzt ${ago(Date.now() - now.secondsAgo * 1000)}`);
  const hasNow = Boolean(now);
  const hasRecent = profile.showRecent !== false && recent.length > 0;
  const loadingRecent = profile.showRecent !== false && state.loading && !recent.length;
  const showFavorite = Boolean(favorite) || isMe;
  const showNow = hasNow || isMe;
  const showRecent = hasRecent || loadingRecent || isMe;
  const showLists = playlists.length > 0 || isMe;
  const loadingTop = topKnown && profile.showTop === true && state.loading && !top;
  const showTop = topKnown && (hasTopData || loadingTop || isMe);
  const nothing = !isMe && !favorite && !hasNow && !hasRecent && !loadingRecent && !hasTopData && !loadingTop && !playlists.length && !hasCommon;

  return (
    <section className={`${single ? 'prof single' : full ? 'prof full' : 'prof'} px`} style={tint ? { '--px-tint': tint } : undefined} aria-label={`Profil von ${first}`}>
      {head}
      <div className="prof-body">
        {/* Kopf wie das Spotify-Profil: großes rundes Bild, darüber „Profil“, der Name riesig, darunter die Fakten mit
            Punkten. Die Bio steht klein darunter (gibt es bei Spotify nicht, bei uns schon) */}
        <header className="prof-hero">
          {isMe ? (
            <button className="prof-avatar-edit" onClick={pickMyAvatar} aria-label="Profilbild ändern" title="Profilbild ändern">
              <MyAvatar name={first} />
              <span className="prof-avatar-hint" aria-hidden="true">
                <Icon name="edit" size={20} />
              </span>
            </button>
          ) : (
            <Avatar id={id} name={first} />
          )}
          <div className="prof-hero-text">
            <h2>{first}</h2>
            {facts.length > 0 && (
              <p className="prof-facts">
                {facts.map((fact) => (
                  <span key={fact}>{fact}</span>
                ))}
              </p>
            )}
          </div>
        </header>
        {profile.bio ? (
          <p className="prof-bio">{profile.bio}</p>
        ) : (
          isMe && (
            <p className="prof-bio dim">
              Noch keine Bio.{' '}
              <button className="link prof-inline" onClick={() => setEditing(true)}>
                Bio schreiben
              </button>
            </p>
          )
        )}
        {/* Aktionsreihe unter dem Kopf: beim eigenen Profil „Bearbeiten“ als umrandeter Knopf, bei Freunden „Nachricht“
            und die drei Punkte */}
        <div className="prof-actions">
          {isMe ? (
            <button className="px-outline" onClick={() => setEditing(true)}>
              Bearbeiten
            </button>
          ) : (
            <>
              <button className="primary" onClick={() => onMessage(id)}>
                Nachricht
              </button>
              <Menu label={`Weitere Aktionen für ${first}`} className="icon-btn prof-more">
                <button role="menuitem" className="danger" onClick={() => setAsking('remove')}>
                  Freund entfernen
                </button>
                <button role="menuitem" className="danger" onClick={() => setAsking('block')}>
                  Blockieren
                </button>
              </Menu>
            </>
          )}
        </div>

        {nothing && <p className="dim prof-nothing">{first} hat noch nichts im Profil geteilt.</p>}

        {/* Zuerst, was gerade läuft und was die Person selbst zeigen will, danach die Zahlen */}
        {(showNow || showFavorite) && (
          <div className="prof-duo">
        {showNow && (
          <section className="prof-block" aria-label="Hört gerade">
            <div className="prof-block-head">
              <h3>Hört gerade</h3>
              {isMe && <Visible name="Hört gerade" checked={profile.showNow !== false} onChange={(on) => share({ showNow: on })} />}
            </div>
            {hasNow ? (
              <button className="prof-now" onClick={() => playTrackById(player, now.item.id, now.item, { label: 'Von ' + first, name: first })} title="Abspielen">
                <Cover key={now.item.id} id={now.item.hasImage ? now.item.albumId : null} size={240} />
                <span className="track-title">
                  <strong className={isLive(now) ? 'live' : undefined}>
                    {isLive(now) && <Bars />}
                    <span>{now.item.name}</span>
                  </strong>
                  <small>{now.item.artist}</small>
                  {!isLive(now) && <small>{nowLabel}</small>}
                </span>
              </button>
            ) : (
              <Empty text={profile.showNow === false ? 'Deine Freunde sehen nicht, was du hörst. Mit dem Schalter änderst du das.' : 'Gerade läuft nichts. Freunde sehen hier, was du hörst.'} />
            )}
          </section>
        )}
        {showFavorite && (
          <section className="prof-block" aria-label="Lieblingstitel">
            <div className="prof-block-head">
              <h3>Lieblingstitel</h3>
            </div>
            {favorite ? (
              <TrackRow item={favorite} player={player} />
            ) : (
              <Empty text="Wähle einen Titel, den deine Freunde zuerst sehen.">
                <button className="secondary" onClick={() => setEditing(true)}>
                  Titel wählen
                </button>
              </Empty>
            )}
          </section>
        )}
          </div>
        )}

        {showLists && (
          <section className="prof-block" aria-label="Öffentliche Playlists">
            <h3>Öffentliche Playlists</h3>
            {playlists.length > 0 ? (
              <div className="prof-playlists px-row">
                {playlists.map((list) => (
                  <button key={list.Id} className="prof-list px-card" onClick={() => open({ type: 'playlist', id: list.Id, name: list.Name })}>
                    <PlaylistArt id={list.Id} imageId={list.ImageTags?.Primary ? list.Id : null} size={240} />
                    <strong>{list.Name}</strong>
                    <small>Playlist</small>
                  </button>
                ))}
              </div>
            ) : (
              <Empty text="Heft Playlists an dein Profil. Deine Freunde können sie öffnen und anhören, aber nicht ändern.">
                <button className="secondary" onClick={() => setEditing(true)}>
                  Playlists wählen
                </button>
              </Empty>
            )}
          </section>
        )}

        {showTop && (
          <section className="prof-block" aria-label="Top-Künstler diesen Monat">
            <div className="prof-block-head">
              <h3>Top-Künstler diesen Monat</h3>
              {isMe && <Visible name="Top-Künstler und Top-Titel" checked={profile.showTop !== false} onChange={(on) => share({ showTop: on })} />}
            </div>
            {profile.showTop === false && !isMe ? null : loadingTop ? (
              <p className="widget-note" role="status">Wird geladen …</p>
            ) : !topArtists.length ? (
              <Empty text="Diesen Monat noch nichts gehört. Sobald du Musik hörst, stehen hier deine Top-Künstler." />
            ) : (
              <div className="px-row px-one">
                {topArtists.map((artist) => (
                  <button key={artist.id} className="px-card" onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })}>
                    <Cover id={artist.hasImage ? artist.id : null} size={240} className="round" />
                    <strong>{artist.name}</strong>
                    <small>Künstler</small>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {showTop && (profile.showTop !== false || isMe) && top?.tracks?.length > 0 && (
          <section className="prof-block" aria-label="Top-Titel diesen Monat">
            <div className="prof-block-head">
              <h3>Top-Titel diesen Monat</h3>
            </div>
            <ol className="px-tracks">
              {top.tracks.map((track, i) => (
                <li key={track.id}>
                  <button onClick={() => playTrackById(player, track.id, track, { label: 'Von ' + first, name: first })} title="Abspielen">
                    <span className="px-no">{i + 1}</span>
                    <Cover id={track.hasImage ? track.albumId : null} size={96} />
                    <span className="track-title">
                      <strong>{track.name}</strong>
                      <small>{track.artist}</small>
                    </span>
                    <Plays n={track.plays} who={whoProps(showWho, { key: track.id, load: songWho(track.id) })} />
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}

        {hasCommon && (
          <section className="prof-block prof-common" aria-label="Was wir gemeinsam hören">
            <div className="prof-block-head">
              <h3>Was wir gemeinsam hören</h3>
              {(commonArtists.length > 0 || commonTracks.length > 0) && (
                <span className="prof-pair-head" aria-hidden="true">
                  <MyAvatar name={me.profile?.name || 'Du'} />
                  <Avatar id={id} name={first} />
                </span>
              )}
            </div>
            {commonArtists.length > 0 && (
              <>
                <h4>Künstler</h4>
                <ul className="px-tracks px-plain">
                  {commonArtists.map((artist) => (
                    <li key={artist.id}>
                      <button onClick={() => open({ type: 'artist', id: artist.id, name: artist.name })}>
                        <Cover id={artist.hasImage ? artist.id : null} size={96} className="round" />
                        <span className="track-title">
                          <strong>{artist.name}</strong>
                          <small>Künstler</small>
                        </span>
                        <Pair entry={artist} friend={{ id, name: first }} who={whoProps(showWho, { key: `common-${artist.id}`, people: pairPeople(artist, me.profile, { id, name: first }) })} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {commonTracks.length > 0 && (
              <>
                <h4>Titel</h4>
                <ul className="px-tracks px-plain">
                  {commonTracks.map((track) => (
                    <li key={track.id}>
                      <button onClick={() => playTrackById(player, track.id, track, { label: 'Von ' + first, name: first })} title="Abspielen">
                        <Cover id={track.hasImage ? track.albumId : null} size={96} />
                        <span className="track-title">
                          <strong>{track.name}</strong>
                          <small>{track.artist}</small>
                        </span>
                        <Pair entry={track} friend={{ id, name: first }} who={whoProps(showWho, { key: `common-${track.id}`, people: pairPeople(track, me.profile, { id, name: first }) })} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {tip && (
              <>
                <h4>Tipp von {first}</h4>
                <ul className="px-tracks px-plain">
                  <li>
                    <button onClick={() => playTrackById(player, tip.id, tip, { label: 'Von ' + first, name: first })} title="Abspielen">
                      <Cover id={tip.hasImage ? tip.albumId : null} size={96} />
                      <span className="track-title">
                        <strong>{tip.name}</strong>
                        <small>{tip.artist}</small>
                      </span>
                      <Plays n={tip.plays} />
                    </button>
                  </li>
                </ul>
              </>
            )}
          </section>
        )}

        {showRecent && (
          <section className="prof-block" aria-label="Zuletzt gehört">
            <div className="prof-block-head">
              <h3>Zuletzt gehört</h3>
              {isMe && <Visible name="Zuletzt gehört" checked={profile.showRecent === true} onChange={(on) => share({ showRecent: on })} />}
            </div>
            {profile.showRecent === false ? (
              <Empty text="Deine Freunde sehen deinen Verlauf nicht. Mit dem Schalter änderst du das." />
            ) : loadingRecent ? (
              <p className="widget-note" role="status">Verlauf wird geladen …</p>
            ) : !recent.length ? (
              <Empty text="Noch nichts gehört. Sobald du Musik hörst, steht sie hier." />
            ) : (
              <ul className="prof-recent">
                {recent.map((entry, i) => (
                  <li key={`${entry.track.id}-${i}`}>
                    <button onClick={() => playTrackById(player, entry.track.id, entry.track, { label: 'Von ' + first, name: first })} title="Abspielen">
                      <Cover id={entry.track.hasImage ? entry.track.albumId : null} size={96} />
                      <span className="track-title">
                        <strong>{entry.track.name}</strong>
                        <small>{entry.track.artist}</small>
                      </span>
                      <span className="prof-when">{ago(serverTime(entry.at))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}


        {/* Wie „Folge ich“ bei Spotify: die eigenen Freunde als runde Bilder */}
        {isMe && friends.length > 0 && (
          <section className="prof-block" aria-label="Freunde">
            <div className="prof-block-head">
              <h3>Freunde</h3>
            </div>
            <div className="px-row px-one">
              {friends.map((friend) => (
                <button key={friend.id} className="px-card px-person" onClick={() => showProfile(friend.id)}>
                  <Avatar id={friend.id} name={friend.name} />
                  <strong>{friend.name}</strong>
                  <small>Profil</small>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {whoBox}
      {editing && <EditDialog profile={me.profile || profile} favorite={favorite} onClose={() => setEditing(false)} onSaved={() => loadProfile(id).catch(() => {})} />}

      {asking && (
        <Dialog className="picker soc-confirm" label={asking === 'remove' ? 'Freund entfernen' : 'Blockieren'} onClose={() => setAsking(null)} closeOnBackdrop>
          <div className="picker-body">
            <h2>{asking === 'remove' ? `${first} als Freund entfernen?` : `${first} blockieren?`}</h2>
            <p>
              {asking === 'remove'
                ? `Der Chat wird für euch beide gelöscht, und geteilte Playlists sind für euch beide nicht mehr freigegeben. Ihr könnt euch später wieder eine Anfrage schicken.`
                : `Der Chat wird für euch beide gelöscht, geteilte Playlists enden, und ${first} kann dich nicht mehr finden oder anfragen. Du kannst die Sperre später aufheben.`}
            </p>
            <div className="soc-confirm-actions">
              <button className="secondary danger" onClick={confirm}>
                {asking === 'remove' ? 'Entfernen' : 'Blockieren'}
              </button>
              <button className="ghost" onClick={() => setAsking(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}

// Solange das Profil lädt: Bild und Name stehen schon (aus der Freundesliste), darunter Platzhalter in Form der Abschnitte
function Loading({ id, isMe, name }) {
  return (
    <div className="prof-body prof-loading" aria-hidden="true">
      <header className="prof-hero">
        {isMe ? <MyAvatar name={name || ''} /> : <Avatar id={id} name={name || ''} />}
        <div className="prof-hero-text">{name && <h2>{name}</h2>}</div>
      </header>
      <div className="soc-skeleton">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

// Wiedergaben dieses Monats, klein und gedämpft rechts in der Zeile (ältere Antworten ohne Zahl: nichts)
function Plays({ n, who }) {
  if (!Number.isFinite(n)) return null;
  return (
    <span className={who ? 'prof-plays stat-who' : 'prof-plays'} title={`${n} ${n === 1 ? 'Wiedergabe' : 'Wiedergaben'}`} {...(who || {})}>
      {timesText(n)}
    </span>
  );
}

// Wer wie oft gehört hat, für die Antippen-Anzeige (PlaysWho.jsx): du und der Freund
const pairPeople = (entry, mine, friend) => [
  { id: mine?.id || '', name: mine?.name || 'Du', plays: entry.mine, me: true },
  { id: friend.id, name: friend.name, plays: entry.theirs, me: false },
]
  .filter((person) => person.plays > 0)
  .sort((a, b) => b.plays - a.plays);

// Beide Zahlen in zwei festen Spalten: deine, dann die des Freundes (die Bilder dazu stehen einmal über den Spalten).
// Die größere ist weiß. Antippen zeigt sie groß wie überall (Wer wie oft gehört hat).
function Pair({ entry, friend, who }) {
  const fmt = (n) => n.toLocaleString('de-DE');
  return (
    <span className="prof-pair stat-who" title={`Du ${timesText(entry.mine)}, ${friend.name} ${timesText(entry.theirs)}`} {...who}>
      <span className={entry.mine >= entry.theirs ? 'most' : undefined}>
        <span className="soc-sr">Du </span>
        {fmt(entry.mine)}
      </span>
      <span className={entry.theirs >= entry.mine ? 'most' : undefined}>
        <span className="soc-sr">{friend.name} </span>
        {fmt(entry.theirs)}
      </span>
    </span>
  );
}

// Ein leerer Abschnitt im eigenen Profil: ein Satz und, wenn es eine gibt, die Aktion dazu
function Empty({ text, children }) {
  return (
    <div className="prof-empty">
      <p className="dim">{text}</p>
      {children}
    </div>
  );
}

// Schalter neben einer Abschnittsüberschrift: ob Freunde diesen Abschnitt sehen (dieselbe Einstellung wie unter
// Einstellungen, Datenschutz und Freunde)
function Visible({ name, checked, onChange }) {
  return (
    <label className="prof-visible" title="Für Freunde sichtbar">
      <span>Sichtbar</span>
      <Switch checked={checked} onChange={onChange} label={`${name} für Freunde sichtbar`} />
    </label>
  );
}

function TrackRow({ item, player }) {
  const artist = item.Artists?.join(', ') || item.AlbumArtist || '';
  return (
    <button className="prof-now" onClick={() => playTrackById(player, item.Id, { name: item.Name, artist, albumId: item.AlbumId, hasImage: Boolean(item.AlbumPrimaryImageTag) })} title="Abspielen">
      <Cover id={item.AlbumPrimaryImageTag ? item.AlbumId : null} size={240} />
      <span className="track-title">
        <strong>{item.Name}</strong>
        <small>{artist}</small>
      </span>
    </button>
  );
}

// Profil bearbeiten als Dialog: Anzeigename (nur wenn der Dienst ihn kennt, dann nennt er accountName), Bio, Lieblingssong und angeheftete Playlists
function EditDialog({ profile, favorite, onClose, onSaved }) {
  const canRename = profile.accountName !== undefined;
  const [name, setName] = useState(profile.displayName || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [song, setSong] = useState(profile.favoriteTrackId ? { id: profile.favoriteTrackId, name: favorite?.Name || 'Aktueller Lieblingstitel' } : null);
  const [picked, setPicked] = useState(() => new Set(profile.pinnedPlaylistIds || []));
  const [lists, setLists] = useState(null);
  const [listsFailed, setListsFailed] = useState(false);
  const [listsTry, setListsTry] = useState(0);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Der Cursor steht gleich im Bio-Feld (autoFocus greift hier nicht, das Fenster öffnet erst danach)
  const bioField = useRef(null);
  useEffect(() => bioField.current?.focus(), []);
  useEffect(() => {
    let alive = true;
    setListsFailed(false);
    jf('Items', { includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' })
      .then((data) => alive && setLists(data.Items || []))
      .catch(() => alive && setListsFailed(true));
    return () => {
      alive = false;
    };
  }, [listsTry]);

  const toggle = (listId) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(listId)) {
        if (next.size >= 12) return now;
        next.add(listId);
      }
      return next;
    });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Den Namen nur schicken, wenn er geändert wurde: So hält ein inzwischen vergebener die Bio nicht auf
      const renamed = canRename && name.trim() !== (profile.displayName || '');
      await saveMe({ ...(renamed && { displayName: name.trim() }), bio: bio.trim(), favoriteTrackId: song?.id || null, pinnedPlaylistIds: [...picked] });
      onSaved();
      onClose();
    } catch (err) {
      setError(socialErrorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog className="prof-dialog" label="Profil bearbeiten" onClose={onClose}>
      <form className="prof-edit" onSubmit={save}>
        <header className="prof-edit-head">
          <h2>Profil bearbeiten</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="prof-edit-body">
          {canRename && (
            <label className="prof-field">
              <strong>Anzeigename</strong>
              <input className="prof-name" type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder={profile.accountName} autoComplete="off" spellCheck={false} />
              <small className="dim">So sehen dich deine Freunde. Lass das Feld leer für deinen Kontonamen {profile.accountName}.</small>
            </label>
          )}
          <label className="prof-field">
            <strong>Bio</strong>
            <textarea ref={bioField} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={3} placeholder="Ein, zwei Sätze über dich" />
            <small className="prof-counter">{[...bio].length} / 160</small>
          </label>

          <div className="prof-field">
            <strong>Lieblingstitel</strong>
            {song && !searching && (
              <p className="prof-song">
                <span className="prof-song-name">{song.name}</span>
                <button type="button" className="ghost" onClick={() => setSong(null)}>
                  Entfernen
                </button>
              </p>
            )}
            {!searching ? (
              <button type="button" className="secondary" onClick={() => setSearching(true)}>
                {song ? 'Anderen wählen' : 'Titel wählen'}
              </button>
            ) : (
              <>
                <ItemPicker
                  kind="track"
                  onPick={(item) => {
                    setSong({ id: item.Id, name: item.Name });
                    setSearching(false);
                  }}
                />
                <button type="button" className="ghost" onClick={() => setSearching(false)}>
                  Abbrechen
                </button>
              </>
            )}
          </div>

          <div className="prof-field">
            <strong>Playlists im Profil</strong>
            <small className="dim">Deine Freunde können angeheftete Playlists öffnen und anhören, aber nicht ändern. Das gilt für Playlists, die dir gehören. {picked.size} von 12 gewählt.</small>
            {!lists && !listsFailed && <p className="widget-note" role="status">Playlists werden geladen …</p>}
            {!lists && listsFailed && (
              <div className="prof-state inline">
                <p className="error soc-error" role="alert">Die Playlists konnten nicht geladen werden. Deine Auswahl bleibt erhalten.</p>
                <button type="button" className="secondary" onClick={() => setListsTry((n) => n + 1)}>
                  Erneut versuchen
                </button>
              </div>
            )}
            {lists && !lists.length && <p className="dim">Du hast noch keine Playlists.</p>}
            {lists?.length > 0 && (
              <ul className="prof-pins">
                {lists.map((list) => (
                  <li key={list.Id}>
                    <label>
                      <input type="checkbox" checked={picked.has(list.Id)} disabled={!picked.has(list.Id) && picked.size >= 12} onChange={() => toggle(list.Id)} />
                      <span>{list.Name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {/* Außerhalb des scrollenden Teils: So sieht man den Grund, wo immer man gerade steht */}
        {error && (
          <p className="error soc-error prof-edit-error" role="alert">
            {error}
          </p>
        )}
        <footer className="prof-edit-foot">
          <button className="ghost" type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Speichert …' : 'Speichern'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
