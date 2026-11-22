import { useEffect, useRef, useState } from 'react';
import { api, isNative } from '../api.js';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { CROSSFADE_CHOICES, usePlayer } from '../player.jsx';
import { liveOn, setLive } from '../live.jsx';
import { useNarrow } from '../narrow.js';
import { ACCENTS, THEMES, applyAccent, applyTheme, coverColorsOn, currentAccent, currentTheme, setCoverColors, visibleAccent } from '../theme.js';
import { disconnectSpotify, useSpotify } from './Spotify.jsx';
import { loadMe, saveMe, socialErrorText, useMyProfile, useSocialAvailable } from '../social.js';
import { notice } from '../toast.js';
import { clearAll, offlineAvailable, setOfflineSetting, sizeText, usage, useOffline } from '../offline.js';

// Offline hören: Qualität, was von selbst geladen wird, Speicher
function OfflineSettings() {
  const { settings, progress, reachable } = useOffline();
  const { count, bytes } = usage();
  const [free, setFree] = useState(null);
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setFree(e.quota && e.usage != null ? e.quota - e.usage : null)).catch(() => {});
  }, [count]);
  const left = progress.total - progress.done;
  return (
    <>
      <h3>Offline</h3>
      <Row title="Qualität beim Herunterladen" hint="Klein: MP3 mit 256 kbit/s, rund 2 MB pro Minute. Original: wie auf dem Server (oft FLAC), etwa viermal so groß. Gilt für neue Downloads.">
        <label className="select">
          <select value={settings.quality} onChange={(e) => setOfflineSetting('quality', e.target.value)} aria-label="Qualität beim Herunterladen">
            <option value="small">Klein (256 kbit/s)</option>
            <option value="original">Original</option>
          </select>
        </label>
      </Row>
      <Row title="Favoriten und Angeheftetes automatisch" hint="Lädt alle Favoriten und angeheftete Alben und Playlists von selbst aufs Handy und hält sie aktuell.">
        <Switch checked={settings.auto} onChange={(on) => setOfflineSetting('auto', on)} label="Favoriten und Angeheftetes automatisch" />
      </Row>
      <Row title="Automatisch nur im WLAN" hint="Ohne WLAN lädt nur, was du selbst mit dem Pfeil herunterlädst.">
        <Switch checked={settings.wifiOnly} onChange={(on) => setOfflineSetting('wifiOnly', on)} label="Automatisch nur im WLAN" />
      </Row>
      <Row
        title="Auf dem Handy"
        hint={[`${count} Titel, ${sizeText(bytes)}`, free != null && `noch ${sizeText(free)} frei`, left > 0 && `lädt gerade ${left} weitere`, reachable === false && 'Jellyfin ist gerade nicht erreichbar'].filter(Boolean).join(' · ')}
      >
        <button className="secondary" disabled={!count && !left} onClick={() => window.confirm('Alle Downloads vom Handy löschen?') && clearAll()}>
          Alle löschen
        </button>
      </Row>
    </>
  );
}

// Spotify spiegeln (nur am PC, dort ist Spotify verbunden): Lieblingssongs und alle Playlists als Playlists in
// Jellyfin, fehlende Titel bei Lidarr angefragt (server/spotifyMirror.js)
function SpotifyMirror() {
  const [mirror, setMirror] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api('/import/mirror').then(setMirror).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  // Solange er läuft, alle paar Sekunden den Stand holen
  useEffect(() => {
    if (!mirror?.running) return undefined;
    const timer = setInterval(load, 2500);
    return () => clearInterval(timer);
  }, [mirror?.running]);
  if (!mirror?.available) return null;
  const act = (work) => {
    setError(null);
    work.then(setMirror).catch((err) => setError(err.message));
  };
  const last = mirror.last;
  const when = last?.at ? new Date(last.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : null;
  const hint = mirror.running
    ? mirror.progress?.step || 'Gleicht ab …'
    : last?.error
      ? `Zuletzt ${when}: ${last.error}`
      : last
        ? [
            `Zuletzt ${when}: ${last.lists} Listen, ${last.found} von ${last.tracks} Titeln in deiner Bibliothek`,
            last.requested ? `${last.requested} bei Lidarr angefragt` : null,
            last.waiting ? `${last.waiting} warten auf den nächsten Lauf` : null,
            last.skipped?.length ? `Spotify gibt fremde Playlists nicht heraus: ${last.skipped.join(', ')}` : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : 'Legt deine Lieblingssongs und alle deine Playlists als Playlists an und hält sie alle drei Stunden aktuell. Fehlende Titel fragt die App bei Lidarr an.';
  return (
    <>
      <Row title="Spotify spiegeln" hint={hint}>
        <Switch checked={mirror.on} onChange={(on) => act(api('/import/mirror', { method: 'PUT', body: { on } }))} label="Spotify spiegeln" />
      </Row>
      {mirror.on && (
        <Row title="Jetzt abgleichen" hint={error || 'Sonst läuft der Abgleich von selbst alle drei Stunden, solange MX Audio am PC offen ist.'}>
          <button className="secondary" disabled={mirror.running} onClick={() => act(api('/import/mirror/run', { method: 'POST' }))}>
            {mirror.running ? 'Läuft …' : 'Abgleichen'}
          </button>
        </Row>
      )}
    </>
  );
}

const SECTIONS = [
  ['playback', 'Wiedergabe'],
  // Offline gibt es nur am Handy (und beim Entwickeln im Browser)
  ...(offlineAvailable ? [['offline', 'Offline']] : []),
  ['look', 'Darstellung'],
  ['app', 'Programm'],
  ['accounts', 'Konten'],
];
// Eine Zeile: links, worum es geht, rechts der Schalter oder Knopf. Mit einem Schalter ist die ganze Zeile die
// Tippfläche (label). stack: Das Bedienelement steht unter dem Text, wenn es viel Platz braucht.
function Row({ title, hint, stack, children }) {
  const Tag = children?.type === Switch ? 'label' : 'div';
  return (
    <Tag className={stack ? 'set-row stack' : 'set-row'}>
      <div className="set-text">
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </div>
      <div className="set-control">{children}</div>
    </Tag>
  );
}

function Switch({ checked, onChange, label }) {
  return <input className="bare switch" type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />;
}

// Was Freunde von dir sehen (Dienst für Freunde und Chat); ohne den Dienst gibt es die Zeilen nicht
function FriendsPrivacy() {
  const available = useSocialAvailable();
  const me = useMyProfile();
  useEffect(() => {
    if (available === true && !me.loaded) loadMe().catch(() => {});
  }, [available, me.loaded]);
  if (available !== true || !me.profile) return null;
  const change = (patch) => saveMe(patch).catch((err) => notice(socialErrorText(err), 3000));
  return (
    <>
      <Row title="Hört gerade zeigen" hint="Deine Freunde sehen in deinem Profil und bei „Bei den anderen läuft“, was du gerade hörst.">
        <Switch checked={me.profile.showNow !== false} onChange={(on) => change({ showNow: on })} label="Hört gerade zeigen" />
      </Row>
      <Row title="Zuletzt gehört zeigen" hint="Deine Freunde sehen deine letzten 20 Titel. Standardmäßig aus.">
        <Switch checked={me.profile.showRecent === true} onChange={(on) => change({ showRecent: on })} label="Zuletzt gehört zeigen" />
      </Row>
    </>
  );
}

const DISCORD_STATUS = {
  connected: 'Verbunden. Dein Discord-Profil zeigt, was läuft.',
  waiting: 'Wartet auf Discord. Läuft die Discord-App auf diesem PC?',
  invalid: 'Discord kennt diese Application-ID nicht. Prüf die Nummer.',
  off: 'Trag die Application-ID ein.',
};

// Discord-Status: an, aus und die Application-ID der eigenen Discord-Anwendung
function Discord({ discord, onChange }) {
  const [clientId, setClientId] = useState(discord.clientId);
  const save = () => clientId.trim() !== discord.clientId && onChange({ enabled: true, clientId: clientId.trim() });
  return (
    <>
      <Row title="Discord-Status" hint="Dein Discord-Profil zeigt, was du gerade hörst, mit Restzeit. Bei Spotify-Titeln auch das Cover.">
        <Switch checked={discord.enabled} onChange={(on) => onChange({ enabled: on, clientId: clientId.trim() })} label="Discord-Status" />
      </Row>
      {discord.enabled && (
        <div className="set-discord">
          <ol className="steps">
            <li>
              <a className="link" href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">
                discord.com/developers/applications
              </a>{' '}
              öffnen und mit „New Application“ eine Anwendung anlegen. Ihr Name steht später im Profil, also etwa „MX Audio“.
            </li>
            <li>Wahlweise unter „General Information“ ein „App Icon“ hochladen. Es erscheint, wenn sich zu einem Titel kein Cover findet.</li>
            <li>Die „Application ID“ von der Seite „General Information“ hier einfügen.</li>
          </ol>
          <label>
            Application-ID
            <input
              className="mono"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="18 bis 20 Ziffern"
            />
          </label>
          <p className="set-note" role="status">{DISCORD_STATUS[discord.clientId ? discord.status : 'off']}</p>
        </div>
      )}
    </>
  );
}

// Fernbedienung vom Handy: an, aus, Link und QR-Code zum Abfotografieren
function Remote({ remote, onChange }) {
  return (
    <>
      <Row title="Fernbedienung vom Handy" hint="Steuert die Wiedergabe aus dem Browser des Handys: Pause, Weiter, Lautstärke. Das Handy muss im selben WLAN sein.">
        <Switch checked={remote.enabled} onChange={(on) => onChange({ enabled: on })} label="Fernbedienung vom Handy" />
      </Row>
      {remote.enabled && (
        <div className="set-remote">
          {remote.link ? (
            <>
              {remote.qr && <img className="set-qr" src={remote.qr} alt="QR-Code zur Fernbedienung" />}
              <div>
                <p>Mit der Kamera des Handys den Code fotografieren oder diese Adresse im Browser öffnen:</p>
                <p className="mono set-link">{remote.link}</p>
                <p className="set-note">
                  Wer den Link hat, kann die Musik steuern. Fragt Windows beim ersten Mal nach der Firewall, „Private Netzwerke“ erlauben.
                </p>
                <button className="secondary" onClick={() => onChange({ renew: true })}>
                  Neuen Link erstellen
                </button>
              </div>
            </>
          ) : (
            <p className="set-note" role="status">Wird gestartet … Ist der PC mit einem Netzwerk verbunden?</p>
          )}
        </div>
      )}
    </>
  );
}

// Trennen fragt einmal nach, statt beim ersten Klick die Anmeldung zu verwerfen
function Disconnect({ onConfirm }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="secondary" onClick={() => setAsking(true)}>
        Trennen
      </button>
    );
  }
  return (
    <span className="set-confirm">
      <button className="secondary danger" onClick={onConfirm}>
        Wirklich trennen
      </button>
      <button className="ghost" onClick={() => setAsking(false)}>
        Abbrechen
      </button>
    </span>
  );
}

// Android-App: Version und Updates aus dem Download-Repo (Autostart und Tastenkürzel gibt es dort nicht)
function NativeProgram() {
  const [info, setInfo] = useState(null); // Ergebnis von checkForUpdate
  const [state, setState] = useState('checking'); // checking | ready | loading | failed
  const check = () => {
    setState('checking');
    import('../native/update.js')
      .then((updater) => updater.checkForUpdate())
      .then((result) => {
        setInfo(result);
        setState('ready');
      })
      .catch(() => setState('failed'));
  };
  useEffect(check, []);
  const install = async () => {
    setState('loading');
    try {
      const updater = await import('../native/update.js');
      await updater.installUpdate(info.latest, (ok) => setState(ok ? 'ready' : 'failed'));
    } catch {
      setState('failed');
    }
  };

  const hint =
    state === 'checking'
      ? 'Suche nach Updates …'
      : state === 'loading'
        ? 'Wird geladen … Danach fragt Android, ob die App installiert werden darf.'
        : state === 'failed'
          ? 'Das hat nicht geklappt. Prüfe die Verbindung und versuche es noch einmal.'
          : info?.available
            ? `Version ${info.latest.version} ist da.`
            : info?.latest
              ? 'Du hast die neueste Version.'
              : 'Im Download-Repo liegt noch keine Android-Version.';
  return (
    <>
      <h3>Programm</h3>
      <Row title={`Updates · Version ${info?.current.version || '…'}`} hint={hint}>
        {info?.available && state !== 'loading' ? (
          <button className="primary" onClick={install}>
            Installieren
          </button>
        ) : (
          <button className="secondary" onClick={check} disabled={state === 'checking' || state === 'loading'}>
            Jetzt suchen
          </button>
        )}
      </Row>
    </>
  );
}

// initialSection: der Bereich, der beim Öffnen gewählt ist (etwa 'accounts' aus dem Seitenmenü am Handy)
export default function Settings({ account, onDisconnect, onShortcuts, onClose, initialSection }) {
  const { normalize, setNormalize, crossfade, setCrossfade } = usePlayer();
  // Auf dem Handy beginnt es bei der Liste der Bereiche (null), außer ein Bereich ist ausdrücklich gewünscht
  const [section, setSection] = useState(() => initialSection || (window.matchMedia('(max-width: 760px)').matches ? null : 'playback'));
  const [theme, setTheme] = useState(currentTheme);
  const [coverColors, setCoverColorsState] = useState(coverColorsOn);
  const [accent, setAccent] = useState(currentAccent);
  const [lively, setLively] = useState(liveOn);
  const chooseAccent = (hex) => {
    applyAccent(hex);
    setAccent(hex);
  };
  const narrow = useNarrow();
  // Handy: zu einem Bereich springen (seine Überschrift steht dann oben)
  const body = useRef(null);
  const jump = (id, smooth = true) => {
    const name = SECTIONS.find(([key]) => key === id)?.[1];
    const head = [...(body.current?.querySelectorAll('h3') || [])].find((h) => h.textContent === name);
    head?.scrollIntoView({ block: 'start', behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  // Aus dem Seitenmenü direkt zu einem Bereich (etwa Konten)
  useEffect(() => {
    if (narrow && initialSection) jump(initialSection, false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [rest, setRest] = useState(() => {
    try {
      return localStorage.getItem('musikapp.rest') !== 'off';
    } catch {
      return true;
    }
  });
  const [desktop, setDesktop] = useState(null);
  const [lidarr, setLidarr] = useState(null);
  const [lastfm, setLastfm] = useState(null);
  const spotify = useSpotify();

  const loadAccounts = () => {
    api('/requests/status').then(setLidarr).catch(() => setLidarr(null));
    api('/lastfm/status').then(setLastfm).catch(() => setLastfm(null));
  };
  useEffect(() => {
    api('/desktop').then(setDesktop).catch(() => {});
    loadAccounts();
  }, []);

  const chooseDesktop = (patch) => {
    setDesktop((current) => ({
      ...current,
      ...patch,
      discord: patch.discord ? { ...current.discord, ...patch.discord } : current.discord,
      remote: patch.remote ? { ...current.remote, ...patch.remote } : current.remote,
    }));
    api('/desktop', { method: 'PUT', body: patch }).then(setDesktop).catch(() => {});
    // Die Verbindung zu Discord und der Link der Fernbedienung stehen erst einen Moment später
    if (patch.discord || patch.remote) setTimeout(() => api('/desktop').then(setDesktop).catch(() => {}), 1500);
  };
  const chooseRest = (on) => {
    setRest(on);
    try {
      localStorage.setItem('musikapp.rest', on ? 'on' : 'off');
    } catch {
      // Ohne Speicher gilt die Wahl nur bis zum Neustart
    }
  };
  // Solange gesucht oder geladen wird, den Stand nachfragen, damit die Zeile mitläuft
  const updateState = desktop?.update?.state;
  useEffect(() => {
    if (updateState !== 'checking' && updateState !== 'downloading') return undefined;
    const timer = setInterval(() => api('/desktop').then(setDesktop).catch(() => {}), 2000);
    return () => clearInterval(timer);
  }, [updateState]);
  const updateText = {
    unavailable: 'Updates gibt es nur im installierten Programm.',
    idle: 'Die App sucht beim Start und alle paar Stunden von selbst.',
    checking: 'Suche nach Updates …',
    downloading: `Version ${desktop?.update?.version || ''} wird geladen …`,
    ready: `Version ${desktop?.update?.version || ''} ist bereit und wird beim nächsten Beenden eingespielt.`,
    none: 'Du hast die neueste Version.',
    error: `Die Suche hat nicht geklappt: ${desktop?.update?.error || 'unbekannter Fehler'}`,
  }[updateState];

  const disconnectFrom = (path) => api(path, { method: 'POST' }).catch(() => {}).then(loadAccounts);

  return (
    <Dialog className="settings" label="Einstellungen" onClose={onClose} closeOnBackdrop>
      {/* Handy: alle Bereiche stehen untereinander auf einer Seite. Oben Zurück und der Titel, darunter eine Reihe
          Knöpfe, die zum jeweiligen Bereich springen. */}
      {narrow && (
        <header className="set-phone-head">
          <button className="icon-btn" onClick={onClose} aria-label="Einstellungen schließen">
            <Icon name="back" size={24} />
          </button>
          <h2>Einstellungen</h2>
          <span />
        </header>
      )}
      {narrow && (
        <nav className="set-jump" aria-label="Zu einem Bereich springen">
          {SECTIONS.map(([id, name]) => (
            <button key={id} onClick={() => jump(id)}>
              {name}
            </button>
          ))}
        </nav>
      )}
      <div className="set-shell">
        <nav className="set-nav" aria-label="Bereiche der Einstellungen">
          <h2>Einstellungen</h2>
          {SECTIONS.map(([id, name]) => (
            <button key={id} aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}>
              {name}
            </button>
          ))}
          <span className="set-version">{desktop?.version ? `MX Audio ${desktop.version}` : 'MX Audio'}</span>
        </nav>

        <div className="set-body" ref={body}>
          <button className="icon-btn set-close" onClick={onClose} aria-label="Einstellungen schließen">
            <Icon name="close" size={18} />
          </button>

          {(narrow || section === 'playback') && (
            <>
              <h3>Wiedergabe</h3>
              <Row title="Überblenden" hint={narrow ? 'Titel gehen ineinander über. Aus heißt lückenlos, ohne Pause. Alben laufen immer lückenlos.' : 'Lässt das Ende eines Titels in den Anfang des nächsten laufen. Aus heißt lückenlos: ohne Pause dazwischen. Titel eines Albums laufen immer lückenlos ineinander; Spotify-Titel nie.'}>
                <label className="select">
                  <select value={crossfade} onChange={(e) => setCrossfade(Number(e.target.value))} aria-label="Überblenden">
                    {CROSSFADE_CHOICES.map((seconds) => (
                      <option key={seconds} value={seconds}>
                        {seconds ? `${seconds} Sekunden` : 'Aus (lückenlos)'}
                      </option>
                    ))}
                  </select>
                </label>
              </Row>
              <Row title="Lautstärke angleichen" hint={narrow ? 'Senkt laute Titel ab, damit alle ähnlich laut klingen.' : 'Senkt laute Titel ab, damit alle ähnlich laut klingen. Nutzt die Messwerte aus Jellyfin; angehoben wird nie.'}>
                <Switch checked={normalize} onChange={setNormalize} label="Lautstärke angleichen" />
              </Row>
              {desktop?.available && !narrow && (
                <Row title="Beim Schließen weiterspielen" hint="Läuft Musik, schließt das X nur das Fenster. Die App bleibt über das Symbol neben der Uhr erreichbar.">
                  <Switch checked={desktop.background} onChange={(on) => chooseDesktop({ background: on })} label="Beim Schließen weiterspielen" />
                </Row>
              )}
              <p className="set-note">{narrow ? 'Den Klangregler öffnet das Symbol unten links im großen Player.' : 'Den Klangregler findest du im großen Player unter „Klang“.'}</p>
            </>
          )}

          {(narrow || section === 'offline') && <OfflineSettings />}

          {(narrow || section === 'look') && (
            <>
              <h3>Darstellung</h3>
              <div className="set-themes" role="radiogroup" aria-label="Farbschema">
                {THEMES.map(([id, name]) => {
                  return (
                    <button
                      key={id}
                      role="radio"
                      aria-checked={theme === id}
                      className="set-theme"
                      onClick={() => {
                        applyTheme(id);
                        setTheme(id);
                      }}
                    >
                      {/* Die Farben kommen aus styles.css (.set-swatch[data-swatch]) */}
                      <span className="set-swatch" data-swatch={id} aria-hidden="true">
                        <i />
                        <i />
                        <b />
                      </span>
                      {name}
                    </button>
                  );
                })}
              </div>
              <Row
                title="Akzentfarbe"
                stack
                hint={
                  accent && visibleAccent(accent) !== accent
                    ? 'Diese Farbe ist auf dem dunklen Grund kaum zu sehen; die App nimmt sie etwas heller.'
                    : 'Für den Abspielknopf, aktives Zufällig und den laufenden Titel. „Schema“ nimmt die Farbe des Farbschemas.'
                }
              >
                <span className="set-accents" role="radiogroup" aria-label="Akzentfarbe">
                  <button role="radio" aria-checked={!accent} className="set-accent set-accent-auto" onClick={() => chooseAccent(null)} title="Wie das Farbschema">
                    Schema
                  </button>
                  {ACCENTS.map(([hex, name]) => (
                    <button key={hex} role="radio" aria-checked={accent === hex} className="set-accent" style={{ '--swatch': hex }} onClick={() => chooseAccent(hex)} title={name} aria-label={name} />
                  ))}
                  <label className="set-accent set-accent-own" title="Eigene Farbe" style={accent && !ACCENTS.some(([hex]) => hex === accent) ? { '--swatch': accent } : undefined}>
                    <input type="color" value={accent || '#1ed760'} onChange={(e) => chooseAccent(e.target.value)} aria-label="Eigene Farbe" />
                  </label>
                </span>
              </Row>
              <Row
                title="Farbe vom Cover"
                hint={
                  narrow
                    ? coverColors
                      ? 'Der große Player trägt die Farbe des laufenden Covers. Die übrige App bleibt schwarz.'
                      : 'Auch der große Player bleibt dunkel, egal was läuft.'
                    : coverColors
                      ? 'Der große Player und der obere Rand des Inhalts tragen die Farbe des laufenden Covers. Die übrige App bleibt schwarz.'
                      : 'Auch der große Player und der Inhalt bleiben dunkel, egal was läuft.'
                }
              >
                <Switch
                  checked={coverColors}
                  onChange={(on) => {
                    setCoverColors(on);
                    setCoverColorsState(on);
                  }}
                  label="Farbe vom Cover"
                />
              </Row>
              {narrow && (
                <Row title="Lebendiger Player" hint="Im großen Player dreht sich ein Farbfeld aus der Coverfarbe, und das Cover geht mit dem Bass mit.">
                  <Switch
                    checked={lively}
                    onChange={(on) => {
                      setLive(on);
                      setLively(on);
                    }}
                    label="Lebendiger Player"
                  />
                </Row>
              )}
              {!narrow && <Row title="Ruhemodus nach 10 Minuten" hint="Zeigt ohne Eingabe eine ruhige Ansicht mit Uhr und laufender Musik.">
                <Switch checked={rest} onChange={chooseRest} label="Ruhemodus nach 10 Minuten" />
              </Row>}
            </>
          )}

          {(narrow || section === 'app') && isNative && <NativeProgram />}
          {(narrow || section === 'app') && !isNative && (
            <>
              <h3>Programm</h3>
              {desktop?.canAutostart ? (
                <Row title="Mit Windows starten" hint="Öffnet MX Audio nach der Anmeldung an Windows, ohne Fenster im Hintergrund.">
                  <Switch checked={desktop.autostart} onChange={(on) => chooseDesktop({ autostart: on })} label="Mit Windows starten" />
                </Row>
              ) : (
                <p className="set-note">„Mit Windows starten“ gibt es nur im installierten Programm.</p>
              )}
              {desktop?.available && (
                <Row title={`Updates · Version ${desktop.version}`} hint={updateText}>
                  {updateState === 'ready' ? (
                    <button className="primary" onClick={() => chooseDesktop({ installUpdate: true })}>
                      Neu starten
                    </button>
                  ) : (
                    updateState !== 'unavailable' && (
                      <button
                        className="secondary"
                        disabled={updateState === 'checking' || updateState === 'downloading'}
                        onClick={() => {
                          chooseDesktop({ checkUpdate: true });
                          setTimeout(() => api('/desktop').then(setDesktop).catch(() => {}), 600);
                        }}
                      >
                        Jetzt suchen
                      </button>
                    )
                  )}
                </Row>
              )}
              {desktop?.discord && <Discord discord={desktop.discord} onChange={(discord) => chooseDesktop({ discord })} />}
              {desktop?.remote && <Remote remote={desktop.remote} onChange={(change) => chooseDesktop({ remote: change })} />}
              <Row title="Tastenkürzel" hint="Wiedergabe, Lautstärke, Suche und mehr.">
                <button className="secondary" onClick={onShortcuts}>
                  Anzeigen
                </button>
              </Row>
            </>
          )}

          {(narrow || section === 'accounts') && (
            <>
              <h3>Konten</h3>
              <Row title="Jellyfin" hint={`Verbunden als ${account.userName}${account.server ? ` · ${account.server.replace(/^https?:\/\//, '')}` : ''}`}>
                <Disconnect onConfirm={onDisconnect} />
              </Row>
              <Row
                title="Lidarr"
                hint={
                  lidarr?.configured
                    ? `${lidarr.shared ? 'Über deinen Server eingerichtet' : 'Eingerichtet'}${lidarr.error ? `. ${lidarr.error}` : ''}`
                    : 'Nicht eingerichtet. Das geht im Bereich „Anfragen“.'
                }
              >
                {lidarr?.configured && !lidarr.shared && <Disconnect onConfirm={() => disconnectFrom('/requests/disconnect')} />}
              </Row>
              <Row title="Last.fm" hint={lastfm?.connected ? `Verbunden als ${lastfm.username}` : 'Nicht verbunden. Das geht im Bereich „Statistik“.'}>
                {lastfm?.connected && <Disconnect onConfirm={() => disconnectFrom('/lastfm/disconnect')} />}
              </Row>
              {spotify?.available && (
                <Row title="Spotify" hint={spotify.connected ? `Verbunden${spotify.name ? ` als ${spotify.name}` : ''}` : 'Nicht verbunden. Das geht im Bereich „Spotify“.'}>
                  {spotify.connected && <Disconnect onConfirm={disconnectSpotify} />}
                </Row>
              )}
              <SpotifyMirror />
              <FriendsPrivacy />
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
