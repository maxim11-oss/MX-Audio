import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

const REDIRECT_PORT = 8888;
const REDIRECT = `http://127.0.0.1:${REDIRECT_PORT}/callback`;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function playlistIdFromLink(link) {
  const m = String(link).match(/playlist[/:]([A-Za-z0-9]{10,})/);
  return m ? m[1] : null;
}

// Was die Wiedergabe im eigenen Fenster braucht: Spotifys Player (streaming), die eigenen Playlists und
// Lieblingssongs lesen, Lieblingssongs setzen
const PLAY_SCOPE = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-library-modify',
  'user-follow-read',
].join(' ');
const CLIENT_ID = /^[0-9a-f]{32}$/i;

// Spotify in der Musikapp (PKCE, kein Client-Secret nötig): der Playlist-Import, der nur Titel, Künstler und
// Album liest, und die Anmeldung, mit der die App Musik direkt von Spotify abspielt.
export function createSpotify(store, openExternal) {
  function waitForCode(authUrl, state) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url, `http://127.0.0.1:${REDIRECT_PORT}`);
        if (u.pathname !== '/callback') {
          res.statusCode = 404;
          res.end();
          return;
        }
        const code = u.searchParams.get('code');
        const ok = code && u.searchParams.get('state') === state;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<html><body style="font-family:sans-serif;background:#13100e;color:#f3ebde;padding:48px"><h2>${ok ? 'Fertig' : 'Abgebrochen'}</h2><p>Du kannst dieses Fenster schließen und zur Musikapp zurückgehen.</p></body></html>`);
        clearTimeout(timer);
        srv.close();
        ok ? resolve(code) : reject(new Error('Der Spotify-Login wurde abgebrochen.'));
      });
      const timer = setTimeout(() => {
        srv.close();
        reject(new Error('Die Zeit für den Spotify-Login ist abgelaufen.'));
      }, 120000);
      srv.on('error', () => {
        clearTimeout(timer);
        reject(new Error(`Port ${REDIRECT_PORT} ist belegt. Schließe das andere Programm und versuche es nochmal.`));
      });
      srv.listen(REDIRECT_PORT, '127.0.0.1', () => openExternal(authUrl));
    });
  }

  // Öffnet den Spotify-Login im Browser und tauscht die Antwort gegen die Schlüssel
  async function authorize(clientId, scope) {
    const verifier = b64url(crypto.randomBytes(64));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(12));
    const authUrl =
      'https://accounts.spotify.com/authorize?' +
      new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge_method: 'S256',
        code_challenge: challenge,
        scope,
        state,
      });

    const code = await waitForCode(authUrl, state);

    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier }),
    });
    if (!tokenRes.ok) throw new Error('Spotify hat den Login nicht akzeptiert (Client-ID prüfen).');
    return tokenRes.json();
  }

  async function load(clientId, link) {
    const id = playlistIdFromLink(link);
    if (!id) throw new Error('Das sieht nicht nach einem Spotify-Playlist-Link aus.');

    const { access_token: token } = await authorize(clientId, 'playlist-read-private playlist-read-collaborative');
    const headers = { Authorization: `Bearer ${token}` };

    const infoRes = await fetch(`https://api.spotify.com/v1/playlists/${id}?fields=name`, { headers });
    if (!infoRes.ok) throw new Error('Playlist nicht gefunden oder kein Zugriff darauf.');
    const name = (await infoRes.json()).name || 'Spotify-Import';

    // Spotify hat die Titelliste schon unter zwei Adressen ausgeliefert; die zweite ist der Ersatz
    const tracks = [];
    for (const kind of ['tracks', 'items']) {
      let url = `https://api.spotify.com/v1/playlists/${id}/${kind}?limit=100`;
      let failed = false;
      tracks.length = 0;
      while (url) {
        const r = await fetch(url, { headers });
        if (!r.ok) {
          failed = true;
          break;
        }
        const data = await r.json();
        for (const it of data.items || []) {
          const t = it.track || it.item;
          if (!t || !t.name) continue;
          tracks.push({ title: t.name, artist: (t.artists || []).map((a) => a.name).join(', '), album: t.album?.name || '' });
        }
        url = data.next;
      }
      if (!failed) break;
      if (kind === 'items') throw new Error('Spotify hat die Titelliste nicht herausgegeben.');
    }
    return { name, tracks };
  }

  const router = express.Router();
  let busy = false;

  // Die Wunschliste eines Imports in ihrer ursprünglichen Reihenfolge: jeder Eintrag mit Titel, Künstler
  // und – wenn er in der Bibliothek lag – der Id des Titels. Jellyfin selbst kann fehlende Titel nicht in
  // einer Playlist führen; so bleiben sie in der App an ihrem Platz sichtbar.
  const ID = /^[0-9a-f]{32}$/;
  router.get('/lists/:id', (req, res) => {
    res.json({ items: store.data.imports?.[req.params.id]?.items || [] });
  });
  router.put('/lists/:id', (req, res) => {
    const input = req.body?.items;
    if (!ID.test(req.params.id) || !Array.isArray(input) || input.length > 5000) return res.status(400).json({ error: 'Ungültige Liste.' });
    const items = input.map((entry) => ({
      title: String(entry?.title || '').slice(0, 300),
      artist: String(entry?.artist || '').slice(0, 300),
      id: ID.test(entry?.id) ? entry.id : null,
    }));
    store.data.imports = { ...store.data.imports, [req.params.id]: { at: Date.now(), items } };
    store.save();
    res.json({ ok: true });
  });

  router.get('/status', (req, res) => {
    res.json({ available: Boolean(openExternal), clientId: store.data.spotifyClientId || '' });
  });

  router.post('/spotify', async (req, res) => {
    const clientId = String(req.body?.clientId || '').trim();
    if (!openExternal) return res.status(409).json({ error: 'Der Spotify-Login geht nur in der Musikapp am PC. Nimm hier eine Datei oder Text.' });
    if (!CLIENT_ID.test(clientId)) return res.status(400).json({ error: 'Die Client-ID besteht aus 32 Zeichen (Ziffern und a–f).' });
    if (busy) return res.status(409).json({ error: 'Es läuft schon ein Spotify-Login. Schließe ihn im Browser ab oder warte zwei Minuten.' });
    if (clientId !== store.data.spotifyClientId) {
      store.data.spotifyClientId = clientId;
      store.save();
    }
    busy = true;
    try {
      res.json(await load(clientId, req.body?.link));
    } catch (err) {
      res.status(502).json({ error: err.cause ? 'Spotify ist nicht erreichbar.' : err.message });
    } finally {
      busy = false;
    }
  });

  // Die Anmeldung für die Wiedergabe bleibt bestehen: Gespeichert wird nur der Schlüssel, mit dem sich die
  // App bei Spotify einen neuen, eine Stunde gültigen Zugang holt.
  const account = express.Router();
  let access = null;
  let refreshing = null;
  const forget = () => {
    access = null;
    store.data.spotify = null;
    store.save();
  };
  async function refresh() {
    const saved = store.data.spotify;
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: saved.refreshToken, client_id: saved.clientId }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 400 || res.status === 401) {
      forget();
      throw Object.assign(new Error('Die Spotify-Anmeldung ist abgelaufen. Verbinde Spotify neu.'), { status: 409 });
    }
    if (!res.ok) throw Object.assign(new Error('Spotify ist nicht erreichbar.'), { status: 502 });
    const data = await res.json();
    // Spotify tauscht den Schlüssel dabei gelegentlich aus; der alte gilt dann nicht mehr
    if (data.refresh_token && data.refresh_token !== saved.refreshToken) {
      store.data.spotify = { ...saved, refreshToken: data.refresh_token };
      store.save();
    }
    access = { token: data.access_token, until: Date.now() + data.expires_in * 1000 };
    return access;
  }

  account.get('/status', (req, res) => {
    const saved = store.data.spotify;
    res.json({ available: Boolean(openExternal), clientId: store.data.spotifyClientId || '', connected: Boolean(saved?.refreshToken), name: saved?.name || '' });
  });

  account.post('/login', async (req, res) => {
    const clientId = String(req.body?.clientId || '').trim();
    if (!openExternal) return res.status(409).json({ error: 'Spotify läuft nur in der Musikapp am PC.' });
    if (!CLIENT_ID.test(clientId)) return res.status(400).json({ error: 'Die Client-ID besteht aus 32 Zeichen (Ziffern und a–f).' });
    if (busy) return res.status(409).json({ error: 'Es läuft schon ein Spotify-Login. Schließe ihn im Browser ab oder warte zwei Minuten.' });
    busy = true;
    try {
      const tokens = await authorize(clientId, PLAY_SCOPE);
      if (!tokens.refresh_token) throw new Error('Spotify hat keinen dauerhaften Zugang ausgestellt.');
      const me = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${tokens.access_token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      store.data.spotifyClientId = clientId;
      store.data.spotify = { clientId, refreshToken: tokens.refresh_token, name: me?.display_name || me?.id || '' };
      store.save();
      access = { token: tokens.access_token, until: Date.now() + tokens.expires_in * 1000 };
      res.json({ connected: true, name: store.data.spotify.name });
    } catch (err) {
      res.status(502).json({ error: err.cause ? 'Spotify ist nicht erreichbar.' : err.message });
    } finally {
      busy = false;
    }
  });

  account.post('/disconnect', (req, res) => {
    forget();
    res.json({ ok: true });
  });

  // Ein gültiger Zugang, kurz vor dem Ablauf ein neuer; null ohne Verbindung
  async function token() {
    if (!store.data.spotify?.refreshToken) return null;
    if (!access || access.until - Date.now() < 5 * 60 * 1000) access = await (refreshing ??= refresh().finally(() => (refreshing = null)));
    return access.token;
  }

  // Der Zugang für Spotifys Player und die Abfragen der Oberfläche
  account.get('/token', async (req, res) => {
    if (!store.data.spotify?.refreshToken) return res.status(409).json({ error: 'Spotify ist nicht verbunden.' });
    try {
      await token();
      res.json({ token: access.token, expiresIn: Math.round((access.until - Date.now()) / 1000) });
    } catch (err) {
      res.status(err.status || 502).json({ error: err.status ? err.message : 'Spotify ist nicht erreichbar.' });
    }
  });

  return { router, account, token };
}
