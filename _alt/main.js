const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const REDIRECT_PORT = 8888;
const REDIRECT = `http://127.0.0.1:${REDIRECT_PORT}/callback`;

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0a0b0e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Die App laedt nur eigene lokale Dateien und spricht nur mit deinem eigenen
      // Jellyfin-Server. Damit der Server ohne CORS-Gefummel erreichbar ist
      // (auch fuer den Equalizer), wird die Same-Origin-Sperre abgeschaltet.
      webSecurity: false
    }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- Spotify-Import (PKCE, kein Client-Secret noetig) ----------

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function playlistIdFromLink(link) {
  const m = String(link).match(/playlist[/:]([A-Za-z0-9]{10,})/);
  return m ? m[1] : null;
}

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
      res.end(`<html><body style="font-family:sans-serif;background:#0a0b0e;color:#fff;padding:48px"><h2>${ok ? 'Fertig' : 'Abgebrochen'}</h2><p>Du kannst dieses Fenster schliessen und zur App zurueckgehen.</p></body></html>`);
      clearTimeout(timer);
      srv.close();
      ok ? resolve(code) : reject(new Error('Spotify-Login wurde abgebrochen.'));
    });
    const timer = setTimeout(() => {
      srv.close();
      reject(new Error('Zeit fuer den Spotify-Login ist abgelaufen.'));
    }, 120000);
    srv.on('error', () => {
      clearTimeout(timer);
      reject(new Error(`Port ${REDIRECT_PORT} ist belegt. Schliesse das andere Programm und versuche es nochmal.`));
    });
    srv.listen(REDIRECT_PORT, '127.0.0.1', () => shell.openExternal(authUrl));
  });
}

async function spotifyImport({ clientId, link }) {
  const id = playlistIdFromLink(link);
  if (!clientId) throw new Error('Bitte trage zuerst deine Spotify Client-ID ein.');
  if (!id) throw new Error('Das sieht nicht nach einem Spotify-Playlist-Link aus.');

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
      scope: 'playlist-read-private playlist-read-collaborative',
      state
    });

  const code = await waitForCode(authUrl, state);

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier
    })
  });
  if (!tokenRes.ok) throw new Error('Spotify hat den Login nicht akzeptiert (Client-ID pruefen).');
  const { access_token: token } = await tokenRes.json();
  const headers = { Authorization: `Bearer ${token}` };

  const infoRes = await fetch(`https://api.spotify.com/v1/playlists/${id}?fields=name`, { headers });
  if (!infoRes.ok) throw new Error('Playlist nicht gefunden oder kein Zugriff darauf.');
  const name = (await infoRes.json()).name || 'Spotify-Import';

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
        tracks.push({
          title: t.name,
          artist: (t.artists || []).map((a) => a.name).join(', '),
          album: t.album && t.album.name ? t.album.name : ''
        });
      }
      url = data.next;
    }
    if (!failed) break;
    if (kind === 'items') throw new Error('Spotify hat die Titelliste nicht herausgegeben.');
  }
  return { name, tracks };
}

ipcMain.handle('spotify:import', async (_e, args) => {
  try {
    return { ok: true, data: await spotifyImport(args) };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});
