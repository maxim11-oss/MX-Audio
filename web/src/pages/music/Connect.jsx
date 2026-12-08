// Anmeldeformular für den Jellyfin-Server
import { useEffect, useState } from 'react';
import { api } from '../../api.js';

export function Connect({ server: suggested, onConnected }) {
  const [server, setServer] = useState(suggested || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState([]);

  // Jellyfin-Server im Heimnetz suchen; ein einzelner Fund füllt das leere Feld gleich aus
  useEffect(() => {
    let alive = true;
    api('/music/discover')
      .then((data) => {
        if (!alive) return;
        setFound(data.servers);
        if (data.servers.length === 1) setServer((current) => current || data.servers[0].address);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/music/connect', { method: 'POST', body: { server, username, password } });
      onConnected();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <form className="connect" onSubmit={submit}>
        <h1>
          Musik aus <em>Jellyfin</em>
        </h1>
        <p className="dim">
          Einmal mit deinem Jellyfin-Konto verbinden. Die App merkt sich nur den Zugangsschlüssel, den Jellyfin
          ausstellt, nicht das Passwort.
        </p>
        <label>
          Adresse des Jellyfin-Servers
          <input value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://192.168.1.50:8096" inputMode="url" required />
        </label>
        {found.some((entry) => entry.address !== server) && (
          <div className="connect-found">
            <span className="dim">Im Heimnetz gefunden:</span>
            {found
              .filter((entry) => entry.address !== server)
              .map((entry) => (
                <button key={entry.address} type="button" className="secondary" onClick={() => setServer(entry.address)} title={entry.address}>
                  {entry.name}
                </button>
              ))}
          </div>
        )}
        <label>
          Jellyfin-Benutzername
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Jellyfin-Passwort
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          Verbinden
        </button>
      </form>
    </div>
  );
}
