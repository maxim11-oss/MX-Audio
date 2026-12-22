// Anmeldeformular für den Jellyfin-Server
import '../../side-pages.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { addressesToTry, connectTrouble, wrongPlace } from '../../connectText.js';

export function Connect({ server: suggested, onConnected }) {
  const [server, setServer] = useState(suggested || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [trouble, setTrouble] = useState(null); // { field, text, hint }
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState([]);
  const form = useRef(null);

  // Vor der Anmeldung gibt es noch keinen Server, der fehlen könnte: Die Leiste „nicht erreichbar“ (App.jsx) bleibt weg
  useLayoutEffect(() => {
    document.documentElement.classList.add('signing-in');
    return () => document.documentElement.classList.remove('signing-in');
  }, []);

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

  // Mit der Maus steht der Cursor gleich im falschen Feld; am Touchscreen spränge die Tastatur vor die Meldung
  const fail = (next) => {
    setTrouble(next);
    setBusy(false);
    if (next.field && !document.documentElement.classList.contains('touch')) form.current?.elements[next.field]?.focus();
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const addresses = addressesToTry(server);
    if (!addresses.length) return fail({ field: 'server', text: 'Das ist keine gültige Adresse.', hint: 'Sie sieht zum Beispiel so aus: http://192.168.1.50:8096' });
    setBusy(true);
    setTrouble(null);
    let first = null;
    for (const address of addresses) {
      try {
        await api('/music/connect', { method: 'POST', body: { server: address, username, password } });
        onConnected();
        return undefined;
      } catch (err) {
        if (!wrongPlace(err)) return fail(connectTrouble(err, address));
        first ??= { err, address };
      }
    }
    return fail(connectTrouble(first.err, first.address));
  };

  // Wer etwas ändert, sieht die alte Meldung nicht weiter
  const change = (set) => (e) => {
    set(e.target.value);
    setTrouble(null);
  };
  const wrong = (field) => (trouble?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'connect-trouble' } : {});
  const others = found.filter((entry) => entry.address !== server);

  return (
    <div className="page">
      <form className="connect login" onSubmit={submit} ref={form}>
        <h1>
          Musik aus <em>Jellyfin</em>
        </h1>
        <p className="dim">
          Melde dich mit deinem Jellyfin-Konto an. Adresse, Benutzername und Passwort bekommst du von der Person, die den Server
          betreibt. Dein Passwort speichert die App nicht.
        </p>
        <label>
          Adresse des Jellyfin-Servers
          <input name="server" value={server} onChange={change(setServer)} placeholder="http://192.168.1.50:8096" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} required {...wrong('server')} />
        </label>
        {others.length > 0 && (
          <div className="connect-found">
            <span className="dim">Im Heimnetz gefunden:</span>
            {others.map((entry) => (
              <button
                key={entry.address}
                type="button"
                className="secondary"
                onClick={() => {
                  setServer(entry.address);
                  setTrouble(null);
                }}
                title={entry.address}
              >
                <span>{entry.name}</span>
              </button>
            ))}
          </div>
        )}
        <label>
          Jellyfin-Benutzername
          <input name="username" value={username} onChange={change(setUsername)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required {...wrong('username')} />
        </label>
        <div className="connect-password">
          <label>
            Jellyfin-Passwort
            <input name="password" type={visible ? 'text' : 'password'} value={password} onChange={change(setPassword)} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} {...wrong('password')} />
          </label>
          <button type="button" className="ghost" onClick={() => setVisible(!visible)} aria-label={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}>
            {visible ? 'Verbergen' : 'Anzeigen'}
          </button>
        </div>
        {trouble && (
          <div className="connect-trouble" id="connect-trouble" role="alert">
            <p className="error">{trouble.text}</p>
            {trouble.hint && <p className="dim">{trouble.hint}</p>}
          </div>
        )}
        <button className="primary" disabled={busy}>
          {busy ? 'Wird verbunden …' : 'Verbinden'}
        </button>
      </form>
    </div>
  );
}
