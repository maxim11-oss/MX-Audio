import { useState } from 'react';
import { isNative } from '../../api.js';
import { NativeUpdate } from '../../settings/program.jsx';
import { NEWS, newsDate, newsUpTo } from '../../whatsNew.js';

// Bereich „Updates und Neues“: oben die Versionskarte (installierte Version, Stand des Updates, bei einem fertigen
// Update dessen Neuerungen und „Neu starten“), darunter, was die letzten Versionen gebracht haben (whatsNew.js).
// Am Handy (Android) bleibt oben die bisherige Zeile aus program.jsx.

// Installierte Version: am PC vom Programmfenster, sonst die Version, mit der die Oberfläche gebaut wurde
const BUILT = typeof __MX_VERSION__ === 'string' ? __MX_VERSION__ : '';
export const installedVersion = (desktop) => desktop?.version || BUILT;

// Kurzer Stand für die Versionskarte unten in der Leiste
export function updateShort(desktop) {
  const update = desktop?.update;
  if (!desktop?.available) return 'Updates und Neues';
  if (update?.state === 'ready') return `Update ${update.version} bereit`;
  if (update?.state === 'downloading') return update.percent ? `Update wird geladen · ${update.percent} %` : 'Update wird geladen …';
  if (update?.state === 'checking') return 'Sucht nach Updates …';
  if (update?.state === 'error') return 'Suche fehlgeschlagen';
  return 'Aktuell · Was ist neu';
}

export function newsEntries(add, { desktop, chooseDesktop, refreshDesktop, updateState, updateText }) {
  const version = installedVersion(desktop);
  if (isNative) {
    add('news', 'update', 'Updates', 'Version', <NativeUpdate />, { words: 'version aktualisieren update' });
  } else {
    add(
      'news',
      'update',
      'Updates',
      updateText || '',
      <UpdateCard desktop={desktop} version={version} state={desktop?.available ? updateState : 'browser'} text={updateText} chooseDesktop={chooseDesktop} refreshDesktop={refreshDesktop} />,
      { words: 'version aktualisieren update neu starten herunterladen' }
    );
  }
  add('news', 'whatsnew', 'Was ist neu', 'Neuerungen der letzten Versionen', <WhatsNew version={version} />, {
    words: `neuerungen änderungen changelog versionen ${NEWS.flatMap((entry) => entry.items).join(' ')}`,
  });
}

// Versionskarte am PC (und im Browser)
function UpdateCard({ desktop, version, state, text, chooseDesktop, refreshDesktop }) {
  const update = desktop?.update || {};
  const busy = state === 'checking' || state === 'downloading';
  const notes = state === 'ready' || state === 'downloading' ? update.notes || [] : [];
  const ready = state === 'ready';
  const status =
    state === 'browser'
      ? 'Im Browser kommen Updates mit der Seite, im installierten Programm von selbst.'
      : ready
        ? `Installiert ist ${version}. Neu starten spielt das Update jetzt ein, sonst beim nächsten Beenden.`
        : text;
  return (
    <div className="set-update" data-state={state}>
      <div className="set-update-head">
        <div className="set-update-title">
          <small>{ready ? 'Update bereit' : 'Installiert'}</small>
          <strong>MX Audio {ready ? update.version : version}</strong>
        </div>
        {ready ? (
          <button className="primary" onClick={() => chooseDesktop({ installUpdate: true })}>
            Neu starten
          </button>
        ) : (
          state !== 'unavailable' &&
          state !== 'browser' && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                chooseDesktop({ checkUpdate: true });
                setTimeout(refreshDesktop, 600);
              }}
            >
              {state === 'checking' ? 'Sucht …' : state === 'downloading' ? 'Lädt …' : 'Nach Updates suchen'}
            </button>
          )
        )}
      </div>
      <p className="set-update-state" role="status">
        {status}
      </p>
      {state === 'downloading' && (
        <div className="set-progress" role="progressbar" aria-label="Update wird geladen" aria-valuemin={0} aria-valuemax={100} aria-valuenow={update.percent || 0}>
          <i style={{ width: `${update.percent || 0}%` }} />
        </div>
      )}
      {notes.length > 0 && (
        <div className="set-update-notes">
          <strong>Das bringt Version {update.version}</strong>
          <ul>
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// Was die letzten Versionen gebracht haben; die drei neuesten offen, ältere auf Wunsch
const FIRST = 3;
function WhatsNew({ version }) {
  const [all, setAll] = useState(false);
  const list = newsUpTo(version);
  const shown = all ? list : list.slice(0, FIRST);
  if (!list.length) return null;
  return (
    <div className="set-news">
      {shown.map((entry) => (
        <section className="set-news-item" key={entry.version} aria-label={`Version ${entry.version}`}>
          <header>
            <strong>Version {entry.version}</strong>
            {entry.version === version && <span className="set-tag">Installiert</span>}
            {entry.date && <small>{newsDate(entry.date)}</small>}
          </header>
          <ul>
            {entry.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      {list.length > FIRST && (
        <button className="ghost set-news-more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? 'Weniger zeigen' : `Ältere Versionen zeigen (${list.length - FIRST})`}
        </button>
      )}
    </div>
  );
}
