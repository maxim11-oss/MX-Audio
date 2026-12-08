import '../profile-settings.css';
import { Fragment, useEffect, useRef, useState } from 'react';
import { api, isNative } from '../api.js';
import { APP_ICONS } from '../appIcons.js';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { CROSSFADE_CHOICES, usePlayer } from '../player.jsx';
import { liveOn, setLive } from '../live.jsx';
import { useNarrow } from '../narrow.js';
import { ACCENTS, THEMES, applyAccent, applyTheme, coverColorsOn, currentAccent, currentTheme, setCoverColors, visibleAccent } from '../theme.js';
import { disconnectSpotify, useSpotify } from './Spotify.jsx';
import { LASTFM_SHOWN } from '../lastfmShown.js';
import { loadMe, saveMe, socialErrorText, useMyProfile, useSocialAvailable } from '../social.js';
import { notice } from '../toast.js';
import { rovingKeys, tabStop } from '../rovingKeys.js';
import { pickMyAvatar, removeMyAvatar, useMyAvatar } from '../MyAvatar.jsx';
import { NO_SPACE_TEXT } from '../downloadSpace.js';
import { allowFolder, clearAll, offlineAvailable, offlineOnPcAvailable, setOfflineSetting, sizeText, usage, useFolder, useOffline } from '../offline.js';
import LocalFolders from '../settings/LocalFolders.jsx';
import { ConfirmButton, Row, Switch, mirrorHint, useMirror } from '../settings/parts.jsx';
import { Discord, ErrorLog, NativeUpdate, Remote } from '../settings/program.jsx';

// Einstellungen. Am PC links die Bereiche und eine Suche, rechts der Inhalt; am Handy stehen alle Bereiche
// untereinander auf einer Seite mit einer Reihe Sprungknöpfen oben. Jede Einstellung ist ein Eintrag (entries):
// Er gehört zu einem Bereich, hat Name und Erklärung (dort sucht die Suche) und zeichnet seine Zeile.
// Gespeichert wird wie vorher: dieselben Handler, dieselben Schlüssel (musikapp.crossfade, …).

const SECTIONS = [
  ['profile', 'Profil'],
  ['accounts', 'Konto und Server'],
  ['playback', 'Wiedergabe und Klang'],
  ['look', 'Darstellung'],
  ['offline', 'Offline und Speicher'],
  ['services', 'Verbundene Dienste'],
  ['privacy', 'Freunde'],
  ['app', 'App'],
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
// onRequests / onImport: Musik anfragen und Playlist importieren stehen unter „Konto und Server“; die Knöpfe
// schließen die Einstellungen und öffnen den jeweiligen Bereich
export default function Settings({ account, onDisconnect, onShortcuts, onClose, initialSection, onRequests, onImport }) {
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

  const [desktop, setDesktop] = useState(null);
  const [lidarr, setLidarr] = useState(null);
  const [lastfm, setLastfm] = useState(null);
  const spotify = useSpotify();
  const { mirror, error: mirrorError, act: mirrorAct } = useMirror();
  const offline = useOffline();
  const folder = useFolder();
  const { count, bytes } = usage();
  const [free, setFree] = useState(null);
  const social = useSocialAvailable();
  const me = useMyProfile();
  const picture = useMyAvatar();

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setFree(e.quota && e.usage != null ? e.quota - e.usage : null)).catch(() => {});
  }, [count]);
  useEffect(() => {
    if (social === true && !me.loaded) loadMe().catch(() => {});
  }, [social, me.loaded]);

  const loadAccounts = () => {
    api('/requests/status').then(setLidarr).catch(() => setLidarr({ failed: true }));
    if (LASTFM_SHOWN) api('/lastfm/status').then(setLastfm).catch(() => setLastfm({ failed: true }));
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
  // Farbe des App-Icons: am PC merkt sie sich das Programmfenster, am Handy Android selbst. Im Browser gibt es keins.
  const [phoneIcon, setPhoneIcon] = useState(null);
  useEffect(() => {
    if (isNative) import('../native/appIcon.js').then((icons) => icons.getAppIcon()).then(setPhoneIcon).catch(() => {});
  }, []);
  const appIcon = isNative ? phoneIcon : desktop?.icon;
  const chooseAppIcon = (id) => {
    if (!isNative) return chooseDesktop({ icon: id });
    const before = phoneIcon;
    setPhoneIcon(id);
    return import('../native/appIcon.js')
      .then((icons) => icons.setAppIcon(id))
      .catch(() => {
        setPhoneIcon(before);
        notice('Das Icon ließ sich nicht ändern.');
      });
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

  // Konto: Anmeldung und Abmelden in einer Zeile
  const jellyfinHint = `${account.userName}${account.server ? ` · ${account.server.replace(/^https?:\/\//, '')}` : ''}`;
  add(
    'accounts',
    'jellyfin',
    'Jellyfin',
    jellyfinHint,
    <Row title="Jellyfin" hint={jellyfinHint}>
      <ConfirmButton label="Abmelden" confirmLabel="Wirklich abmelden" onConfirm={onDisconnect} />
    </Row>,
    { words: 'konto server benutzer anmeldung abmelden trennen ausloggen' }
  );

  // Musik importieren: Anfragen bei Lidarr und Playlist-Import, früher eigene Einträge im Menü oben rechts
  const importHint = 'Fehlende Alben und Künstler bei Lidarr bestellen.';
  add(
    'accounts',
    'request',
    'Musik anfragen',
    importHint,
    <>
      <h4 className="set-sub">Musik importieren</h4>
      <Row title="Musik anfragen" hint={importHint}>
        <button className="secondary" onClick={onRequests}>
          Öffnen
        </button>
      </Row>
    </>,
    { words: 'lidarr anfragen bestellen album künstler importieren' }
  );
  const listHint = 'Aus einem Spotify-Link, einer CSV- oder M3U-Datei oder als Text.';
  add(
    'accounts',
    'import',
    'Playlist importieren',
    listHint,
    <Row title="Playlist importieren" hint={listHint}>
      <button className="secondary" onClick={onImport}>
        Öffnen
      </button>
    </Row>,
    { words: 'spotify csv m3u playlist importieren musik' }
  );

  // Profilbild: liegt bei Jellyfin am Konto
  add(
    'profile',
    'picture',
    'Profilbild',
    picture.src ? '' : 'Noch keins gewählt',
    <Row title="Profilbild" hint={picture.src ? '' : 'Noch keins gewählt'}>
      <span className="set-actions">
        <button className="secondary" disabled={picture.busy} onClick={pickMyAvatar}>
          {picture.src ? 'Ändern' : 'Wählen'}
        </button>
        {picture.src && (
          <button className="ghost" disabled={picture.busy} onClick={removeMyAvatar}>
            Entfernen
          </button>
        )}
      </span>
    </Row>,
    { words: 'avatar foto bild konto' }
  );

  // Wiedergabe
  const crossfadeHint = 'Aus heißt lückenlos, ohne Pause.';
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
    const hint = 'Das X schließt nur das Fenster, solange Musik läuft.';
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
  const normalizeHint = 'Alle Titel ähnlich laut.';
  add(
    'playback',
    'normalize',
    'Lautstärke angleichen',
    normalizeHint,
    <Row title="Lautstärke angleichen" hint={normalizeHint}>
      <Switch checked={normalize} onChange={setNormalize} label="Lautstärke angleichen" />
    </Row>,
    { words: 'normalisieren replaygain' }
  );

  // Darstellung
  add(
    'look',
    'theme',
    'Farbschema',
    'Abendlicht Mitternacht Wald',
    <Row title="Farbschema" stack>
      <div className="set-themes" role="radiogroup" aria-label="Farbschema" onKeyDown={rovingKeys}>
        {THEMES.map(([id, name], i) => (
          <button
            key={id}
            role="radio"
            aria-checked={theme === id}
            tabIndex={tabStop(theme === id, i, THEMES.some(([t]) => t === theme))}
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
  // Ohne Akzent ist „Schema“ gewählt; eine eigene Farbe aus dem Farbfeld trifft keinen der Knöpfe
  const accentChosen = !accent || ACCENTS.some(([hex]) => hex === accent);
  const accentHint =
    accent && visibleAccent(accent) !== accent
      ? 'Auf dunklem Grund kaum zu sehen, die App hellt sie etwas auf.'
      : '';
  add(
    'look',
    'accent',
    'Akzentfarbe',
    accentHint,
    <Row title="Akzentfarbe" stack hint={accentHint}>
      <span className="set-accents" role="radiogroup" aria-label="Akzentfarbe" onKeyDown={rovingKeys}>
        <button role="radio" aria-checked={!accent} tabIndex={tabStop(!accent, 0, accentChosen)} className="set-accent set-accent-auto" onClick={() => chooseAccent(null)} title="Wie das Farbschema">
          Schema
        </button>
        {ACCENTS.map(([hex, name], i) => (
          <button key={hex} role="radio" aria-checked={accent === hex} tabIndex={tabStop(accent === hex, i + 1, accentChosen)} className="set-accent" style={{ '--swatch': hex }} onClick={() => chooseAccent(hex)} title={name} aria-label={name} />
        ))}
        <label className="set-accent set-accent-own" title="Eigene Farbe" style={accent && !ACCENTS.some(([hex]) => hex === accent) ? { '--swatch': accent } : undefined}>
          <input type="color" value={accent || '#1ed760'} onChange={(e) => chooseAccent(e.target.value)} aria-label="Eigene Farbe" />
        </label>
      </span>
    </Row>,
    { words: 'farbe grün blau pink' }
  );
  if (appIcon) {
    const iconHint = isNative ? 'Auf dem Startbildschirm kann das Symbol kurz verschwinden.' : '';
    add(
      'look',
      'app-icon',
      'App-Symbol',
      iconHint,
      <Row title="App-Symbol" stack hint={iconHint}>
        <span className="set-accents" role="radiogroup" aria-label="App-Symbol" onKeyDown={rovingKeys}>
          {APP_ICONS.map(({ id, name, background }, i) => (
            <button key={id} role="radio" aria-checked={appIcon === id} tabIndex={tabStop(appIcon === id, i, APP_ICONS.some((a) => a.id === appIcon))} className="set-accent" style={{ '--swatch': background }} onClick={() => chooseAppIcon(id)} title={name} aria-label={name} />
          ))}
        </span>
      </Row>,
      { words: 'icon farbe blau orange logo' }
    );
  }
  const coverHint = 'Der große Player trägt die Farbe des Covers.';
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
  // Am Tablet (Touch im PC-Layout) hat der Schalter nichts zu tun: Dort bleibt der große Player wie er ist
  if (narrow || !document.documentElement.classList.contains('touch')) {
    const hint = narrow ? 'Farbfeld und Bass im großen Player.' : 'Treibende Coverfarben und Bass im großen Player.';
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

  // Offline und Speicher. Am Handy immer; am PC erst nach dem Schalter „Herunterladen am PC“, vorher steht nur
  // er da (und „Downloads löschen“, falls von früher noch etwas liegt)
  const { settings, progress, reachable, noSpace } = offline;
  const left = progress.total - progress.done;
  if (offlineOnPcAvailable) {
    const pcHint = 'Zeigt den Pfeil auf Alben und Playlists. Heruntergeladenes spielt auch ohne Verbindung zu Jellyfin.';
    add(
      'offline',
      'pc',
      'Herunterladen am PC',
      pcHint,
      <Row title="Herunterladen am PC" hint={pcHint}>
        <Switch checked={settings.pc} onChange={(on) => setOfflineSetting('pc', on)} label="Herunterladen am PC" />
      </Row>,
      { words: 'download offline laptop unterwegs' }
    );
    const localHint = 'Erscheint in der Bibliothek als „Lokale\u00a0Musik“.';
    add('offline', 'local', 'Musikordner auf diesem PC', localHint, <LocalFolders hint={localHint} />, { words: 'lokal ordner dateien festplatte mp3 flac' });
  }
  if (offlineAvailable) {
    const qualityHint = 'Original ist etwa viermal so groß.';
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
    const autoHint = 'Lädt von selbst und hält sie aktuell.';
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
    const wifiHint = 'Sonst nur, was du selbst herunterlädst.';
    if (isNative) add(
      'offline',
      'wifi',
      'Automatisch nur im WLAN',
      wifiHint,
      <Row title="Automatisch nur im WLAN" hint={wifiHint}>
        <Switch checked={settings.wifiOnly} onChange={(on) => setOfflineSetting('wifiOnly', on)} label="Automatisch nur im WLAN" />
      </Row>,
      { words: 'mobilfunk datenvolumen' }
    );
    // Kopie im Ordner MX Audio: überlebt das Löschen und Neuinstallieren der App (nur Android-App)
    if (folder.available) {
      const keepHint = folder.granted
        ? folder.busy
          ? 'Wird gerade gesichert oder eingelesen …'
          : `Aktiv: Die Downloads liegen auch im Ordner „MX Audio“ auf dem Gerät und sind nach einer Neuinstallation wieder da.`
        : 'Legt die Downloads zusätzlich im Ordner „MX Audio“ ab. Nach dem Löschen und Neuinstallieren der App sind sie dann sofort wieder da. Nach einer Neuinstallation musst du das hier einmal neu erlauben.';
      add(
        'offline',
        'keep',
        'Downloads im Ordner sichern',
        keepHint,
        <Row title="Downloads im Ordner sichern" hint={keepHint}>
          {folder.granted ? <span className="dim">An</span> : (
            <button className="secondary" onClick={allowFolder}>
              Erlauben
            </button>
          )}
        </Row>,
        { words: 'neuinstallieren ordner sichern wiederherstellen speicher' }
      );
    }
  }
  if (offlineAvailable || count > 0) {
    const usageHint = [noSpace && NO_SPACE_TEXT, `${count} Titel, ${sizeText(bytes)}`, free != null && `noch ${sizeText(free)} frei`, left > 0 && !noSpace && `lädt ${left} weitere`, reachable === false && 'Jellyfin nicht erreichbar'].filter(Boolean).join(' · ');
    add(
      'offline',
      'clear',
      'Downloads löschen',
      usageHint,
      <Row title="Downloads löschen" hint={usageHint}>
        <ConfirmButton label="Alle löschen" confirmLabel="Wirklich löschen" disabled={!count && !left} onConfirm={clearAll} />
      </Row>,
      { words: 'speicher platz entfernen' }
    );
  }

  // Verbundene Dienste
  const lidarrHint = !lidarr
    ? 'Wird geprüft …'
    : lidarr.failed
      ? 'Nicht abrufbar'
      : lidarr.configured
        ? `${lidarr.shared ? 'Über deinen Server' : 'Eingerichtet'}${lidarr.error ? `. ${lidarr.error}` : ''}`
        : 'Nicht eingerichtet';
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
  const lastfmHint = !lastfm ? 'Wird geprüft …' : lastfm.failed ? 'Nicht abrufbar' : lastfm.connected ? `Verbunden als ${lastfm.username}` : 'Nicht verbunden';
  if (LASTFM_SHOWN) add(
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
    const hint = spotify.connected ? `Verbunden${spotify.name ? ` als ${spotify.name}` : ''}` : 'Nicht verbunden';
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
      const runHint = mirrorError || 'Sonst alle drei Stunden.';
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
    add('services', 'discord', 'Discord-Status', 'Zeigt in Discord, was du hörst.', <Discord discord={desktop.discord} onChange={(discord) => chooseDesktop({ discord })} />, {
      words: 'application id rich presence',
    });
  }

  // Datenschutz und Freunde (nur mit dem Dienst für Freunde)
  if (social === true && me.profile) {
    const nowHint = 'Freunde sehen, was du gerade hörst.';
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
    const recentHint = 'Freunde sehen deine letzten 20 Titel.';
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
    add('app', 'update', 'Updates', 'Version', <NativeUpdate />, { words: 'version aktualisieren' });
  } else {
    if (desktop?.canAutostart) {
      const hint = 'Im Hintergrund, ohne Fenster.';
      const title = desktop.platform === 'linux' ? 'Beim Anmelden starten' : 'Mit Windows starten';
      add(
        'app',
        'autostart',
        title,
        hint,
        <Row title={title} hint={hint}>
          <Switch checked={desktop.autostart} onChange={(on) => chooseDesktop({ autostart: on })} label={title} />
        </Row>,
        { words: 'autostart' }
      );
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
  }
  add('app', 'errors', 'Anzeige-Fehler', 'Für die Fehlersuche', <ErrorLog />, {
    words: 'fehler schwarz absturz problem log hängt',
  });

  // Fernbedienung
  if (!isNative && desktop?.remote) {
    add(
      'app',
      'remote',
      'Fernbedienung vom Handy',
      'Pause, Weiter, Lautstärke',
      <Remote remote={desktop.remote} platform={desktop.platform} onChange={(change) => chooseDesktop({ remote: change })} />,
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

  // Eine Überschrift mit ihren Einträgen
  const renderSection = (id, list) => {
    const Wrap = narrow ? Fragment : 'section';
    return (
      <Wrap key={id} {...(narrow ? {} : { className: 'set-sec', 'aria-label': sectionName(id) })}>
        <h3>{sectionName(id)}</h3>
        <div className="set-list">
          {list.map((entry) => (
            <Fragment key={entry.id}>{entry.node}</Fragment>
          ))}
        </div>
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
                  type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off"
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
