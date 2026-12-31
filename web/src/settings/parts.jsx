import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Bausteine der Einstellungen. Eine Zeile: links worum es geht, rechts der Schalter oder Knopf. Mit einem Schalter
// ist die ganze Zeile die Tippfläche (label). stack: Das Bedienelement steht unter dem Text.
export function Switch({ checked, onChange, label }) {
  return <input className="bare switch" type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />;
}

export function Row({ title, hint, stack, children }) {
  const Tag = children?.type === Switch ? 'label' : 'div';
  return (
    <Tag className={stack ? 'set-row stack' : 'set-row'}>
      <div className="set-text">
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </div>
      {children != null && children !== false && <div className="set-control">{children}</div>}
    </Tag>
  );
}

// Ein üblicher Eintrag der Einstellungen: Titel und Erklärung stehen einmal da und gelten für die Zeile und die Suche.
// words: weitere Wörter nur für die Suche. add: siehe pages/Settings.jsx
export const row = (add, section, id, { title, hint, words, stack }, control) =>
  add(section, id, title, hint, <Row title={title} hint={hint} stack={stack}>{control}</Row>, { words });

// Dasselbe mit einem Schalter (er muss direkt in der Zeile stehen, sonst ist sie keine Tippfläche)
export const toggle = (add, section, id, text, checked, onChange) =>
  row(add, section, id, text, <Switch checked={checked} onChange={onChange} label={text.title} />);

// Heikle Aktion: fragt einmal nach, statt beim ersten Klick auszuführen
export function ConfirmButton({ label = 'Trennen', confirmLabel = 'Wirklich trennen', className = 'secondary', onConfirm, disabled }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className={className} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span
      className="set-confirm"
      onKeyDown={(e) => {
        // Esc nimmt nur die Rückfrage zurück, nicht die ganzen Einstellungen
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setAsking(false);
        }
      }}
    >
      <button
        className="secondary danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button className="ghost" autoFocus onClick={() => setAsking(false)}>
        Abbrechen
      </button>
    </span>
  );
}

// Spotify spiegeln (nur am PC, dort ist Spotify verbunden): Lieblingssongs und alle Playlists als Playlists in
// Jellyfin, fehlende Titel bei Lidarr angefragt (server/spotifyMirror.js). Stand und Aktionen für die beiden Zeilen.
export function useMirror() {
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
  const act = (work) => {
    setError(null);
    work.then(setMirror).catch((err) => setError(err.message));
  };
  return { mirror, error, act };
}

export function mirrorHint(mirror) {
  const last = mirror.last;
  const when = last?.at ? new Date(last.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : null;
  if (mirror.running) return mirror.progress?.step || 'Gleicht ab …';
  if (last?.error) return `Zuletzt ${when}: ${last.error}`;
  if (last) {
    return [
      `Zuletzt ${when}: ${last.lists} Listen, ${last.found} von ${last.tracks} Titeln in deiner Bibliothek`,
      last.requested ? `${last.requested} bei Lidarr angefragt` : null,
      last.waiting ? `${last.waiting} warten auf den nächsten Lauf` : null,
      last.skipped?.length ? `Spotify gibt fremde Playlists nicht heraus: ${last.skipped.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return 'Legt deine Lieblingstitel und alle deine Playlists als Playlists an und hält sie alle drei Stunden aktuell. Fehlende Titel fragt die App bei Lidarr an.';
}
