import '../profile-settings.css';
import { Fragment, useEffect, useRef, useState } from 'react';
import { api, isNative } from '../api.js';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { usePlayer } from '../player.jsx';
import { liveOn } from '../live.jsx';
import { useNarrow } from '../narrow.js';
import { applyAccent, coverColorsOn, currentAccent, currentTheme } from '../theme.js';
import { useSpotify } from './Spotify.jsx';
import { LASTFM_SHOWN } from '../lastfmShown.js';
import { loadMe, saveMe, socialErrorText, useMyProfile, useSocialAvailable } from '../social.js';
import { notice } from '../toast.js';
import { useMyAvatar } from '../MyAvatar.jsx';
import { usage, useFolder, useOffline } from '../offline.js';
import { useMirror } from '../settings/parts.jsx';
import { accountEntries } from './settings/accounts.jsx';
import { appEntries } from './settings/app.jsx';
import { lookEntries } from './settings/look.jsx';
import { offlineEntries } from './settings/offline.jsx';
import { playbackEntries } from './settings/playback.jsx';
import { privacyEntries } from './settings/privacy.jsx';
import { profileEntries } from './settings/profile.jsx';
import { SECTIONS, SECTION_KEY, fold, readSection } from './settings/sections.js';
import { serviceEntries } from './settings/services.jsx';
import { useDesktopSettings } from './settings/useDesktopSettings.js';

// Einstellungen. Am PC links die Bereiche und eine Suche, rechts der Inhalt; am Handy stehen alle Bereiche
// untereinander auf einer Seite mit einer Reihe Sprungknöpfen oben. Jede Einstellung ist ein Eintrag (entries):
// Er gehört zu einem Bereich, hat Name und Erklärung (dort sucht die Suche) und zeichnet seine Zeile.
// Gespeichert wird wie vorher: dieselben Handler, dieselben Schlüssel (musikapp.crossfade, …).

// initialSection: der Bereich, der beim Öffnen gewählt ist (etwa 'accounts' aus dem Seitenmenü am Handy)
// onRequests / onImport: Musik anfragen und Playlist importieren stehen unter „Konto und Server“; die Knöpfe
// schließen die Einstellungen und öffnen den jeweiligen Bereich
export default function Settings({ account, onDisconnect, onShortcuts, onClose, initialSection, onRequests, onImport }) {
  const { normalize, setNormalize, crossfade, setCrossfade, similar, setSimilar } = usePlayer();
  const narrow = useNarrow();
  // Am PC der gewählte Bereich: erst der gewünschte, dann der zuletzt offene, sonst der erste Bereich
  const [section, setSection] = useState(() => (SECTIONS.some(([id]) => id === initialSection) ? initialSection : readSection() || SECTIONS[0][0]));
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

  // Handy: Der Knopf des Bereichs, in dem man gerade liest, ist hervorgehoben (wie ein gewählter Chip)
  const jumpBar = useRef(null);
  const [reading, setReading] = useState(null);
  useEffect(() => {
    if (!narrow) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = (jumpBar.current?.getBoundingClientRect().bottom ?? 0) + 24;
      const heads = [...(body.current?.querySelectorAll('h3') || [])];
      let id = null;
      for (const [key, name] of SECTIONS) {
        const head = heads.find((h) => h.textContent === name);
        if (head && head.getBoundingClientRect().top <= line) id = key;
      }
      setReading(id || SECTIONS.find(([, name]) => heads.some((h) => h.textContent === name))?.[0] || null);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [narrow]);
  // Der hervorgehobene Knopf bleibt in der Reihe sichtbar
  useEffect(() => {
    jumpBar.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [reading]);

  const { desktop, save: saveDesktop, refresh: refreshDesktop } = useDesktopSettings();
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
    refreshDesktop();
    loadAccounts();
  }, []);

  // Speichern: siehe useDesktopSettings (optimistisch, bei Fehler zurück mit Hinweis)
  const chooseDesktop = (patch) => {
    saveDesktop(patch);
    // Die Verbindung zu Discord und der Link der Fernbedienung stehen erst einen Moment später
    if (patch.discord || patch.remote) setTimeout(refreshDesktop, 1500);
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
    const timer = setInterval(refreshDesktop, 2000);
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

  const disconnectFrom = (path) =>
    api(path, { method: 'POST' })
      .catch(() => notice('Das Trennen hat nicht geklappt.', 3000))
      .then(loadAccounts);
  const changePrivacy = (patch) => saveMe(patch).catch((err) => notice(socialErrorText(err), 3000));

  // ── Alle Einstellungen ───────────────────────────────────
  const entries = [];
  const add = (sectionId, id, title, hint, node, extra = {}) => entries.push({ section: sectionId, id, title, hint: hint || '', node, ...extra });

  accountEntries(add, { account, onDisconnect, onRequests, onImport });
  profileEntries(add, { picture });
  playbackEntries(add, { crossfade, setCrossfade, similar, setSimilar, normalize, setNormalize, desktop, narrow, chooseDesktop });
  lookEntries(add, { theme, setTheme, accent, chooseAccent, appIcon, chooseAppIcon, coverColors, setCoverColorsState, lively, setLively, narrow });
  offlineEntries(add, { offline, folder, count, bytes, free });
  serviceEntries(add, { desktop, lidarr, lastfm, spotify, mirror, mirrorError, mirrorAct, chooseDesktop, disconnectFrom });
  privacyEntries(add, { social, me, changePrivacy });
  appEntries(add, { desktop, chooseDesktop, refreshDesktop, updateState, updateText });

  // ── Anzeige ──────────────────────────────────────────────
  const sections = SECTIONS.filter(([id]) => entries.some((entry) => entry.section === id));
  const current = sections.some(([id]) => id === section) ? section : sections[0]?.[0];
  const choose = (id) => {
    setSection(id);
    setQuery('');
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      // Ohne Speicher beginnt es beim nächsten Mal wieder beim ersten Bereich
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
    <Dialog className={narrow ? 'settings' : 'settings set-pc'} label="Einstellungen" onClose={onClose} closeOnBackdrop exit={narrow ? "down" : undefined}>
      {(dismiss) => (
        <>
          {/* Handy: alle Bereiche stehen untereinander auf einer Seite. Oben Zurück und der Titel, darunter eine Reihe
              Knöpfe, die zum jeweiligen Bereich springen. */}
          {narrow && (
            <header className="set-phone-head">
              <button className="icon-btn" onClick={() => dismiss()} aria-label="Einstellungen schließen">
                <Icon name="back" size={24} />
              </button>
              <h2>Einstellungen</h2>
              <span />
            </header>
          )}
          {narrow && (
            <nav className="set-jump" aria-label="Zu einem Bereich springen" ref={jumpBar}>
              {sections.map(([id, name]) => (
                <button key={id} aria-current={reading === id ? 'location' : undefined} onClick={() => jump(id)}>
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
                  <button className="icon-btn set-close" onClick={() => dismiss()} aria-label="Einstellungen schließen">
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
        </>
      )}
    </Dialog>
  );
}
