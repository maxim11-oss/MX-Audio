import '../profile-settings.css';
import { Fragment, useEffect, useRef, useState } from 'react';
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
import { ConfirmButton, Row, Switch, mirrorHint, useMirror } from '../settings/parts.jsx';
import { Discord, ErrorLog, NativeUpdate, Remote } from '../settings/program.jsx';

// Einstellungen. Am PC links die Bereiche und eine Suche, rechts der Inhalt; am Handy stehen alle Bereiche
// untereinander auf einer Seite mit einer Reihe Sprungknöpfen oben. Jede Einstellung ist ein Eintrag (entries):
// Er gehört zu einem Bereich, hat Name und Erklärung (dort sucht die Suche) und zeichnet seine Zeile.
// Gespeichert wird wie vorher: dieselben Handler, dieselben Schlüssel (musikapp.crossfade, musikapp.rest, …).

const SECTIONS = [
  ['accounts', 'Konto'],
  ['playback', 'Wiedergabe'],
  ['sound', 'Klang'],
  ['look', 'Darstellung'],
  ['offline', 'Offline und Speicher'],
  ['services', 'Verbundene Dienste'],
  ['privacy', 'Datenschutz und Freunde'],
  ['app', 'App und Updates'],
  ['advanced', 'Erweitert'],
];
const SECTION_KEY = 'musikapp.settingsSection';

const readSection = () => {
  try {
    const saved = localStorage.getItem(SECTION_KEY);
    return SECTIONS.some(([id]) => id === saved) ? saved : null;
  } catch {
    return null;
  }
};

// Für die Suche: klein, ohne Akzente und Umlautpunkte („Überblenden“ findet man auch mit „uberblenden“)
const fold = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// initialSection: der Bereich, der beim Öffnen gewählt ist (etwa 'accounts' aus dem Seitenmenü am Handy)
export default function Settings({ account, onDisconnect, onShortcuts, onClose, initialSection }) {
  const { normalize, setNormalize, crossfade, setCrossfade } = usePlayer();
  const narrow = useNarrow();
  // Am PC der gewählte Bereich: erst der gewünschte, dann der zuletzt offene, sonst Wiedergabe
  const [section, setSection] = useState(() => (SECTIONS.some(([id]) => id === initialSection) ? initialSection : readSection() || 'playback'));
  const [query, setQuery] = useState('');
  const [theme, setTheme] = useState(currentTheme);
  const [coverColors, setCoverColorsState] = useState(coverColorsOn);
  const [accent, setAccent] = useState(currentAccent);
  const [lively, setLively] = useState(liveOn);
  const chooseAccent = (hex) => {
    applyAccent(hex);
    setAccent(hex);
  };
  const body = useRef(null);
  const search = useRef(null);

  // Handy: zu einem Bereich springen (seine Überschrift steht dann oben)
  const jump = (id, smooth = true) => {
    const name = SECTIONS.find(([key]) => key === id)?.[1];
    const head = [...(body.current?.querySelectorAll('h3') || [])].find((h) => h.textContent === name);
    head?.scrollIntoView({ block: 'start', behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  // Aus dem Seitenmenü direkt zu einem Bereich (etwa Konto)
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
  const { mirror, error: mirrorError, act: mirrorAct } = useMirror();
  const offline = useOffline();
  const { count, bytes } = usage();
  const [free, setFree] = useState(null);
  const social = useSocialAvailable();
  const me = useMyProfile();

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setFree(e.quota && e.usage != null ? e.quota - e.usage : null)).catch(() => {});
  }, [count]);
  useEffect(() => {
    if (social === true && !me.loaded) loadMe().catch(() => {});
  }, [social, me.loaded]);

  const loadAccounts = () => {
    api('/requests/status').then(setLidarr).catch(() => setLidarr({ failed: true }));
    api('/lastfm/status').then(setLastfm).catch(() => setLastfm({ failed: true }));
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
  const changePrivacy = (patch) => saveMe(patch).catch((err) => notice(socialErrorText(err), 3000));

  // ── Alle Einstellungen ───────────────────────────────────
  const entries = [];
  const add = (sectionId, id, title, hint, node, extra = {}) => entries.push({ section: sectionId, id, title, hint: hint || '', node, ...extra });

  // Konto
  const jellyfinHint = `Verbunden als ${account.userName}${account.server ? ` · ${account.server.replace(/^https?:\/\//, '')}` : ''}`;
  add('accounts', 'jellyfin', 'Jellyfin', jellyfinHint, <Row title="Jellyfin" hint={jellyfinHint} />, { words: 'konto server benutzer anmeldung' });
  const jellyfinOut = 'Trennt MX Audio von deinem Jellyfin-Server. Danach meldest du dich neu an.';
  add(
    'accounts',
    'jellyfin-out',
    'Abmelden',
    jellyfinOut,
    <Row title="Abmelden" hint={jellyfinOut}>
      <ConfirmButton label="Abmelden" confirmLabel="Wirklich abmelden" onConfirm={onDisconnect} />
    </Row>,
    { danger: true, words: 'jellyfin trennen konto ausloggen' }
  );

  // Wiedergabe
  const crossfadeHint = 'Titel gehen ineinander über. Aus heißt lückenlos, ohne Pause. Alben laufen immer lückenlos.';
  add(
    'playback',
    'crossfade',
    'Überblenden',
    crossfadeHint,
    <Row title="Überblenden" hint={crossfadeHint}>
      <label className="select">
        <select value={crossfade} onChange={(e) => setCrossfade(Number(e.target.value))} aria-label="Überblenden">
          {CROSSFADE_CHOICES.map((seconds) => (
            <option key={seconds} value={seconds}>
              {seconds ? `${seconds} Sekunden` : 'Aus (lückenlos)'}
            </option>
          ))}
        </select>
      </label>
    </Row>,
    { words: 'crossfade lückenlos gapless übergang' }
  );
  if (desktop?.available && !narrow) {
    const hint = 'Läuft Musik, schließt das X nur das Fenster. Die App bleibt über das Symbol neben der Uhr erreichbar.';
    add(
      'playback',
      'background',
      'Beim Schließen weiterspielen',
      hint,
      <Row title="Beim Schließen weiterspielen" hint={hint}>
        <Switch checked={desktop.background} onChange={(on) => chooseDesktop({ background: on })} label="Beim Schließen weiterspielen" />
      </Row>,
      { words: 'hintergrund fenster tray' }
    );
  }

  // Klang
  const normalizeHint = 'Senkt laute Titel ab, damit alle ähnlich laut klingen.';
  add(
    'sound',
    'normalize',
    'Lautstärke angleichen',
    normalizeHint,
    <Row title="Lautstärke angleichen" hint={normalizeHint}>
      <Switch checked={normalize} onChange={setNormalize} label="Lautstärke angleichen" />
    </Row>,
    { words: 'normalisieren replaygain' }
  );
  const eqHint = narrow ? 'Den Klangregler öffnet das Symbol unten links im großen Player.' : 'Den Klangregler findest du im großen Player unter „Klang“.';
  add('sound', 'eq', 'Klangregler', eqHint, <Row title="Klangregler" hint={eqHint} />, { words: 'equalizer eq bass höhen' });

  // Darstellung
  add(
    'look',
    'theme',
    'Farbschema',
    'Abendlicht Mitternacht Wald',
    <Row title="Farbschema" stack>
      <div className="set-themes" role="radiogroup" aria-label="Farbschema">
        {THEMES.map(([id, name]) => (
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
        ))}
      </div>
    </Row>,
    { words: 'farben dunkel theme design' }
  );
  const accentHint =
    accent && visibleAccent(accent) !== accent
      ? 'Diese Farbe ist auf dem dunklen Grund kaum zu sehen; die App nimmt sie etwas heller.'
      : 'Für den Abspielknopf, aktives Zufällig und den laufenden Titel. „Schema“ nimmt die Farbe des Farbschemas.';
  add(
    'look',
    'accent',
    'Akzentfarbe',
    accentHint,
    <Row title="Akzentfarbe" stack hint={accentHint}>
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
    </Row>,
    { words: 'farbe grün blau pink' }
  );
  const coverHint = narrow
    ? coverColors
      ? 'Der große Player trägt die Farbe des laufenden Covers. Die übrige App bleibt schwarz.'
      : 'Auch der große Player bleibt dunkel, egal was läuft.'
    : coverColors
      ? 'Der große Player und der obere Rand des Inhalts tragen die Farbe des laufenden Covers. Die übrige App bleibt schwarz.'
      : 'Auch der große Player und der Inhalt bleiben dunkel, egal was läuft.';
  add(
    'look',
    'cover-colors',
    'Farbe vom Cover',
    coverHint,
    <Row title="Farbe vom Cover" hint={coverHint}>
      <Switch
        checked={coverColors}
        onChange={(on) => {
          setCoverColors(on);
          setCoverColorsState(on);
        }}
        label="Farbe vom Cover"
      />
    </Row>,
    { words: 'cover farbverlauf' }
  );
  if (narrow) {
    const hint = 'Im großen Player dreht sich ein Farbfeld aus der Coverfarbe, und das Cover geht mit dem Bass mit.';
    add(
      'look',
      'lively',
      'Lebendiger Player',
      hint,
      <Row title="Lebendiger Player" hint={hint}>
        <Switch
          checked={lively}
          onChange={(on) => {
            setLive(on);
            setLively(on);
          }}
          label="Lebendiger Player"
        />
      </Row>,
      { words: 'animation bewegung' }
    );
  }

  // Offline und Speicher (nur Handy und Entwicklung im Browser)
  if (offlineAvailable) {
    const { settings, progress, reachable } = offline;
    const left = progress.total - progress.done;
    const qualityHint = 'Klein: MP3 mit 256 kbit/s, rund 2 MB pro Minute. Original: wie auf dem Server (oft FLAC), etwa viermal so groß. Gilt für neue Downloads.';
    add(
      'offline',
      'quality',
      'Qualität beim Herunterladen',
      qualityHint,
      <Row title="Qualität beim Herunterladen" hint={qualityHint}>
        <label className="select">
          <select value={settings.quality} onChange={(e) => setOfflineSetting('quality', e.target.value)} aria-label="Qualität beim Herunterladen">
            <option value="small">Klein (256 kbit/s)</option>
            <option value="original">Original</option>
          </select>
        </label>
      </Row>,
      { words: 'download flac mp3 offline' }
    );
    const autoHint = 'Lädt alle Favoriten und angeheftete Alben und Playlists von selbst aufs Handy und hält sie aktuell.';
    add(
      'offline',
      'auto',
      'Favoriten und Angeheftetes automatisch',
      autoHint,
      <Row title="Favoriten und Angeheftetes automatisch" hint={autoHint}>
        <Switch checked={settings.auto} onChange={(on) => setOfflineSetting('auto', on)} label="Favoriten und Angeheftetes automatisch" />
      </Row>,
      { words: 'download offline' }
    );
    const wifiHint = 'Ohne WLAN lädt nur, was du selbst mit dem Pfeil herunterlädst.';
    add(
      'offline',
      'wifi',
      'Automatisch nur im WLAN',
      wifiHint,
      <Row title="Automatisch nur im WLAN" hint={wifiHint}>
        <Switch checked={settings.wifiOnly} onChange={(on) => setOfflineSetting('wifiOnly', on)} label="Automatisch nur im WLAN" />
      </Row>,
      { words: 'mobilfunk datenvolumen' }
    );
    const usageHint = [`${count} Titel, ${sizeText(bytes)}`, free != null && `noch ${sizeText(free)} frei`, left > 0 && `lädt gerade ${left} weitere`, reachable === false && 'Jellyfin ist gerade nicht erreichbar'].filter(Boolean).join(' · ');
    add('offline', 'usage', 'Auf dem Handy', usageHint, <Row title="Auf dem Handy" hint={usageHint} />, { words: 'speicher platz downloads' });
    const clearHint = 'Entfernt alle heruntergeladenen Titel von diesem Gerät. Online bleibt alles, wie es ist.';
    add(
      'offline',
      'clear',
      'Alle Downloads löschen',
      clearHint,
      <Row title="Alle Downloads löschen" hint={clearHint}>
        <ConfirmButton label="Alle löschen" confirmLabel="Wirklich löschen" disabled={!count && !left} onConfirm={clearAll} />
      </Row>,
      { danger: true, words: 'speicher entfernen' }
    );
  }

  // Verbundene Dienste
  const lidarrHint = !lidarr
    ? 'Stand wird geprüft …'
    : lidarr.failed
      ? 'Der Stand ließ sich gerade nicht abrufen.'
      : lidarr.configured
        ? `${lidarr.shared ? 'Über deinen Server eingerichtet' : 'Eingerichtet'}${lidarr.error ? `. ${lidarr.error}` : ''}`
        : 'Nicht eingerichtet. Das geht im Bereich „Anfragen“.';
  add(
    'services',
    'lidarr',
    'Lidarr',
    lidarrHint,
    <Row title="Lidarr" hint={lidarrHint}>
      {lidarr?.configured && !lidarr.shared && <ConfirmButton onConfirm={() => disconnectFrom('/requests/disconnect')} />}
    </Row>,
    { words: 'anfragen alben wünschen' }
  );
  const lastfmHint = !lastfm ? 'Stand wird geprüft …' : lastfm.failed ? 'Der Stand ließ sich gerade nicht abrufen.' : lastfm.connected ? `Verbunden als ${lastfm.username}` : 'Nicht verbunden. Das geht im Bereich „Statistik“.';
  add(
    'services',
    'lastfm',
    'Last.fm',
    lastfmHint,
    <Row title="Last.fm" hint={lastfmHint}>
      {lastfm?.connected && <ConfirmButton onConfirm={() => disconnectFrom('/lastfm/disconnect')} />}
    </Row>,
    { words: 'scrobbeln statistik' }
  );
  if (spotify?.available) {
    const hint = spotify.connected ? `Verbunden${spotify.name ? ` als ${spotify.name}` : ''}` : 'Nicht verbunden. Das geht im Bereich „Spotify“.';
    add(
      'services',
      'spotify',
      'Spotify',
      hint,
      <Row title="Spotify" hint={hint}>
        {spotify.connected && <ConfirmButton onConfirm={disconnectSpotify} />}
      </Row>,
      { words: 'premium konto' }
    );
  }
  if (mirror?.available) {
    const hint = mirrorHint(mirror);
    add(
      'services',
      'mirror',
      'Spotify spiegeln',
      hint,
      <Row title="Spotify spiegeln" hint={hint}>
        <Switch checked={mirror.on} onChange={(on) => mirrorAct(api('/import/mirror', { method: 'PUT', body: { on } }))} label="Spotify spiegeln" />
      </Row>,
      { words: 'playlists lieblingssongs abgleich' }
    );
    if (mirror.on) {
      const runHint = mirrorError || 'Sonst läuft der Abgleich von selbst alle drei Stunden, solange MX Audio am PC offen ist.';
      add(
        'services',
        'mirror-run',
        'Jetzt abgleichen',
        runHint,
        <Row title="Jetzt abgleichen" hint={runHint}>
          <button className="secondary" disabled={mirror.running} onClick={() => mirrorAct(api('/import/mirror/run', { method: 'POST' }))}>
            {mirror.running ? 'Läuft …' : 'Abgleichen'}
          </button>
        </Row>,
        { words: 'spotify spiegeln' }
      );
    }
  }
  if (!isNative && desktop?.discord) {
    add('services', 'discord', 'Discord-Status', 'Dein Discord-Profil zeigt, was du gerade hörst, mit Restzeit. Bei Spotify-Titeln auch das Cover.', <Discord discord={desktop.discord} onChange={(discord) => chooseDesktop({ discord })} />, {
      words: 'application id rich presence',
    });
  }

  // Datenschutz und Freunde (nur mit dem Dienst für Freunde)
  if (social === true && me.profile) {
    const nowHint = 'Deine Freunde sehen in deinem Profil und bei „Bei den anderen läuft“, was du gerade hörst.';
    add(
      'privacy',
      'show-now',
      'Hört gerade zeigen',
      nowHint,
      <Row title="Hört gerade zeigen" hint={nowHint}>
        <Switch checked={me.profile.showNow !== false} onChange={(on) => changePrivacy({ showNow: on })} label="Hört gerade zeigen" />
      </Row>,
      { words: 'profil freunde sichtbar' }
    );
    const recentHint = 'Deine Freunde sehen deine letzten 20 Titel. Standardmäßig aus.';
    add(
      'privacy',
      'show-recent',
      'Zuletzt gehört zeigen',
      recentHint,
      <Row title="Zuletzt gehört zeigen" hint={recentHint}>
        <Switch checked={me.profile.showRecent === true} onChange={(on) => changePrivacy({ showRecent: on })} label="Zuletzt gehört zeigen" />
      </Row>,
      { words: 'profil freunde verlauf sichtbar' }
    );
  }

  // App und Updates
  if (isNative) {
    add('app', 'update', 'Updates', 'Version und neue Versionen der App', <NativeUpdate />, { words: 'version aktualisieren' });
  } else {
    if (desktop?.canAutostart) {
      const hint = 'Öffnet MX Audio nach der Anmeldung an Windows, ohne Fenster im Hintergrund.';
      add(
        'app',
        'autostart',
        'Mit Windows starten',
        hint,
        <Row title="Mit Windows starten" hint={hint}>
          <Switch checked={desktop.autostart} onChange={(on) => chooseDesktop({ autostart: on })} label="Mit Windows starten" />
        </Row>,
        { words: 'autostart' }
      );
    } else {
      const hint = 'Das gibt es nur im installierten Programm.';
      add('app', 'autostart', 'Mit Windows starten', hint, <Row title="Mit Windows starten" hint={hint} />, { words: 'autostart' });
    }
    if (desktop?.available) {
      add(
        'app',
        'update',
        'Updates',
        updateText,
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
        </Row>,
        { words: 'version aktualisieren' }
      );
    }
    add(
      'app',
      'shortcuts',
      'Tastenkürzel',
      'Wiedergabe, Lautstärke, Suche und mehr.',
      <Row title="Tastenkürzel" hint="Wiedergabe, Lautstärke, Suche und mehr.">
        <button className="secondary" onClick={onShortcuts}>
          Anzeigen
        </button>
      </Row>,
      { words: 'tastatur hotkeys' }
    );
  }
  add('app', 'errors', 'Anzeige-Fehler', 'Hilft bei der Fehlersuche, wenn die Oberfläche hängen bleibt.', <ErrorLog />, {
    words: 'fehler schwarz absturz problem log hängt',
  });

  // Erweitert: selten gebraucht
  if (!narrow) {
    const hint = 'Zeigt ohne Eingabe eine ruhige Ansicht mit Uhr und laufender Musik.';
    add(
      'advanced',
      'rest',
      'Ruhemodus nach 10 Minuten',
      hint,
      <Row title="Ruhemodus nach 10 Minuten" hint={hint}>
        <Switch checked={rest} onChange={chooseRest} label="Ruhemodus nach 10 Minuten" />
      </Row>,
      { words: 'bildschirmschoner uhr' }
    );
  }
  if (!isNative && desktop?.remote) {
    add(
      'advanced',
      'remote',
      'Fernbedienung vom Handy',
      'Steuert die Wiedergabe aus dem Browser des Handys: Pause, Weiter, Lautstärke. Das Handy muss im selben WLAN sein.',
      <Remote remote={desktop.remote} onChange={(change) => chooseDesktop({ remote: change })} />,
      { words: 'qr link wlan' }
    );
  }

  // ── Anzeige ──────────────────────────────────────────────
  const sections = SECTIONS.filter(([id]) => entries.some((entry) => entry.section === id));
  const current = sections.some(([id]) => id === section) ? section : sections[0]?.[0];
  const choose = (id) => {
    setSection(id);
    setQuery('');
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      // Ohne Speicher beginnt es beim nächsten Mal wieder bei Wiedergabe
    }
    body.current?.scrollTo({ top: 0 });
  };

  const q = narrow ? '' : query.trim();
  const terms = fold(q).split(/\s+/).filter(Boolean);
  const sectionName = (id) => SECTIONS.find(([key]) => key === id)[1];
  const found = terms.length
    ? entries.filter((entry) => {
        const text = fold(`${entry.title} ${entry.hint} ${entry.words || ''} ${sectionName(entry.section)}`);
        return terms.every((term) => text.includes(term));
      })
    : null;

  // Eine Überschrift mit ihren Einträgen; heikle Aktionen stehen getrennt darunter
  const renderSection = (id, list) => {
    const normal = list.filter((entry) => !entry.danger);
    const danger = list.filter((entry) => entry.danger);
    const Wrap = narrow ? Fragment : 'section';
    return (
      <Wrap key={id} {...(narrow ? {} : { className: 'set-sec', 'aria-label': sectionName(id) })}>
        <h3>{sectionName(id)}</h3>
        {normal.length > 0 && (
          <div className="set-list">
            {normal.map((entry) => (
              <Fragment key={entry.id}>{entry.node}</Fragment>
            ))}
          </div>
        )}
        {danger.length > 0 && (
          <div className="set-danger" role="group" aria-label="Heikle Aktionen">
            <h4>Heikle Aktionen</h4>
            {danger.map((entry) => (
              <Fragment key={entry.id}>{entry.node}</Fragment>
            ))}
          </div>
        )}
      </Wrap>
    );
  };

  // Am PC: „/“ springt in die Suche, solange nichts getippt wird
  useEffect(() => {
    if (narrow) return undefined;
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      search.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [narrow]);

  // Am PC steht der Fokus beim Öffnen auf dem gewählten Bereich (nicht auf dem ersten der Liste)
  useEffect(() => {
    if (!narrow) document.querySelector('dialog.set-pc .set-nav [aria-current]')?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pfeil hoch und runter wandern durch die Bereiche
  const navKeys = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const buttons = [...e.currentTarget.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length].focus();
  };

  return (
    <Dialog className={narrow ? 'settings' : 'settings set-pc'} label="Einstellungen" onClose={onClose} closeOnBackdrop>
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
          {sections.map(([id, name]) => (
            <button key={id} onClick={() => jump(id)}>
              {name}
            </button>
          ))}
        </nav>
      )}
      <div className="set-shell">
        <nav className="set-nav" aria-label="Bereiche der Einstellungen" onKeyDown={navKeys}>
          <h2>Einstellungen</h2>
          {sections.map(([id, name]) => (
            <button key={id} aria-current={!q && current === id ? 'page' : undefined} onClick={() => choose(id)}>
              {name}
            </button>
          ))}
          <span className="set-version">{desktop?.version ? `MX Audio ${desktop.version}` : 'MX Audio'}</span>
        </nav>

        <div className="set-body" ref={body}>
          {!narrow && (
            <div className="set-bar">
              <label className="search set-search">
                <Icon name="search" size={18} />
                <input
                  ref={search}
                  className="bare"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.preventDefault();
                      e.stopPropagation();
                      setQuery('');
                    }
                  }}
                  placeholder="Einstellungen durchsuchen"
                  aria-label="Einstellungen durchsuchen"
                  aria-keyshortcuts="/"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button className="icon-btn set-close" onClick={onClose} aria-label="Einstellungen schließen">
                <Icon name="close" size={18} />
              </button>
            </div>
          )}

          {narrow && sections.map(([id]) => renderSection(id, entries.filter((entry) => entry.section === id)))}

          {!narrow && found && (
            <>
              <p className="set-found" role="status">
                {found.length ? `${found.length} ${found.length === 1 ? 'Einstellung' : 'Einstellungen'} gefunden` : `Nichts gefunden für „${q}“.`}
              </p>
              {found.length === 0 && (
                <button className="secondary" onClick={() => setQuery('')}>
                  Suche leeren
                </button>
              )}
              {sections.map(([id]) => {
                const list = found.filter((entry) => entry.section === id);
                return list.length ? renderSection(id, list) : null;
              })}
            </>
          )}

          {!narrow && !found && current && renderSection(current, entries.filter((entry) => entry.section === current))}
        </div>
      </div>
    </Dialog>
  );
}
