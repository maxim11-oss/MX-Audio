import { useEffect, useState } from 'react';
import { isNative } from './api.js';

// Nur in der Android-App: Hinweis, wenn im Download-Repo eine neuere Version liegt. Die App sucht beim Start
// und alle sechs Stunden; „Später" blendet den Hinweis für diese Version aus.
const LATER = 'musikapp.update-later';
const skipped = (version) => {
  try {
    return localStorage.getItem(LATER) === version;
  } catch {
    return false;
  }
};
const loadUpdater = () => import('./native/update.js');

export default function UpdateNotice() {
  const [latest, setLatest] = useState(null);
  const [state, setState] = useState('idle'); // idle | loading | failed

  useEffect(() => {
    if (!isNative) return undefined;
    let alive = true;
    const check = () =>
      loadUpdater()
        .then((updater) => updater.checkForUpdate())
        .then((result) => {
          if (alive && result.available && !skipped(result.latest.version)) setLatest(result.latest);
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 6 * 60 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!latest) return null;

  const install = async () => {
    setState('loading');
    try {
      const updater = await loadUpdater();
      await updater.installUpdate(latest, (ok) => setState(ok ? 'idle' : 'failed'));
    } catch {
      setState('failed');
    }
  };
  const later = () => {
    try {
      localStorage.setItem(LATER, latest.version);
    } catch {
      // Ohne Speicher kommt der Hinweis beim nächsten Start wieder
    }
    setLatest(null);
  };

  return (
    <div className="update-notice" role="status">
      <p>
        <strong>Version {latest.version} ist da.</strong>
        <small>
          {state === 'loading'
            ? 'Wird geladen … Danach fragt Android, ob die App installiert werden darf.'
            : state === 'failed'
              ? 'Das Laden hat nicht geklappt. Prüfe die Verbindung und versuche es noch einmal.'
              : 'Die neue Version installiert sich über die alte; deine Anmeldung bleibt.'}
        </small>
      </p>
      <div>
        <button className="ghost" onClick={later} disabled={state === 'loading'}>
          Später
        </button>
        <button className="primary" onClick={install} disabled={state === 'loading'}>
          {state === 'failed' ? 'Nochmal' : 'Installieren'}
        </button>
      </div>
    </div>
  );
}
