import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadConfig } from './config.js';
import { Store } from './store.js';
import { createMusic } from './music.js';
import { createRequests } from './requests.js';
import { createLastfm } from './lastfm.js';
import { createRelated } from './related.js';
import { createDiscover } from './discover.js';
import { createPins } from './pins.js';
import { createTaste } from './taste.js';
import { accountList } from './accountList.js';
import { createCredits } from './credits.js';
import { createDna } from './dna.js';
import { createGenius } from './genius.js';
import { createSpotify } from './spotify.js';
import { createWishlists } from './wishlists.js';
import { createSpotifyMirror } from './spotifyMirror.js';
import { createCovers } from './covers.js';
import { createVideos } from './videos.js';
import { createLocalMusic } from './localMusic.js';
import { createCrashLog, installCrashHandlers } from './crashGuard.js';
import { holdSignals } from './dna.js';
import { heavy } from './heavy.js';
import { keepConnections } from './keepAlive.js';
import { pagePolicy } from './csp.js';
import { apiHostAllowed, fetchSiteAllowed, hostOriginAllowed, tokenAllowed } from './guard.js';

// Der eingebaute Server von MX Audio, nur für das eigene Fenster. Er lauscht ausschließlich auf 127.0.0.1
// und kommt deshalb ohne eigenes Passwort aus.
// openExternal öffnet eine Adresse im Browser des Rechners (für den Spotify-Login)
// desktop: liest und setzt die Einstellungen des Programmfensters (im Hintergrund weiterspielen, Autostart)
// token: Sitzungs-Token (main.js); /api verlangt es in der Kopfzeile X-MX-Token. Ohne desktop (Entwicklung mit
// Vite auf anderem Port, Tests) gilt jeder lokale Port und ohne token keine Anmeldung.
// playLog: schreibt eine Zeile ins Wiedergabe-Protokoll (server/playLog.js), sonst landet sie in der Konsole
export function startServer({ dataDir, port, openExternal, desktop, token, playLog }) {
  keepConnections();
  const config = loadConfig(dataDir);
  const store = new Store(config.dataDir);
  const credits = createCredits(config.dataDir);
  const dna = createDna(config.dataDir, credits, { genius: createGenius(config.geniusToken), heavy, calm: 60_000 });
  const music = createMusic(store, config.jellyfin, credits, 'PC', dna, { dataDir: config.dataDir, log: playLog });
  credits.start(music.library, heavy);
  const requests = createRequests(store, config.lidarr, music.social, music.library);
  requests.start();
  const spotify = createSpotify(store, openExternal);
  const covers = createCovers(spotify.token);
  const mirror = createSpotifyMirror({ store, spotify, music, requests, openExternal });
  mirror.schedule();
  const lastfm = createLastfm(store, { suggestedUser: config.lastfmUser, libraryArtists: music.libraryArtists, social: music.social });
  const videos = createVideos(config.dataDir);
  const localMusic = createLocalMusic(store, config.dataDir);
  localMusic.start();

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    // Die Seite mit dem Musikvideo (web/public/video.html) lädt das eigene Fenster unter "localhost" in einen
    // Rahmen, und sie muss YouTube ihre Herkunft nennen (siehe youtube.js); alle anderen bleiben streng
    if (req.path !== '/video.html') res.set({ 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' });
    next();
  });

  // Nur das eigene Fenster darf den Server ansprechen: keine Webseite, die im Browser nebenher offen ist
  // (auch nicht von einem anderen lokalen Port), und kein fremder Hostname, der auf diesen Rechner zeigt.
  // Der echte Port steht erst nach dem Start fest (ownPort).
  let ownPort = null;
  const anyPort = !desktop;
  app.use((req, res, next) => {
    if (!hostOriginAllowed({ host: req.headers.host, origin: req.headers.origin, port: ownPort, anyPort })) return res.status(403).json({ error: 'Fremde Herkunft.' });
    next();
  });
  // Die API zusätzlich nur mit dem Token des eigenen Fensters (schützt auch vor anderen Benutzern am Rechner,
  // die kein Origin senden). Bilder und Musik gehen ebenfalls durch: main.js hängt die Kopfzeile an jede
  // Anfrage des Fensters an den Server an, auch an <img> und <audio>.
  app.use('/api', (req, res, next) => {
    // Im Programmfenster nur von der Herkunft der App-Seite (127.0.0.1), nicht von localhost (video.html)
    if (!apiHostAllowed({ host: req.headers.host, origin: req.headers.origin, anyPort }) || !fetchSiteAllowed(req.headers['sec-fetch-site']) || !tokenAllowed(req.headers['x-mx-token'], token)) return res.status(403).json({ error: 'Fremde Herkunft.' });
    next();
  });
  // Großzügig genug für die Wunschliste einer langen importierten Playlist
  app.use(express.json({ limit: '2mb' }));

  // Cover der Playlists von Spotify (siehe syncPlaylistCovers): 100 s nach dem Start (nicht in den ersten 60 s, die
  // der Oberfläche gehören, und nicht zugleich mit der Bibliotheksabfrage der Besetzungen), dann alle sechs Stunden
  // und gleich nach einem Import
  const syncCovers = () => music.syncPlaylistCovers(spotify.token).catch(() => ({ updated: 0 }));
  setTimeout(syncCovers, 100000).unref();
  setInterval(syncCovers, 6 * 60 * 60 * 1000).unref();
  app.post('/api/music/playlist-covers', async (req, res) => res.json(await syncCovers()));
  app.use('/api/music', music.router);
  app.use('/api/requests', requests.router);
  app.use('/api/lastfm', lastfm.router);
  app.use('/api/pins', createPins(music.social));
  app.use('/api/taste', createTaste(music.social));
  app.use('/api/library', accountList(music.social, 'library', 'items'));
  app.use('/api/import/mirror', mirror.router);
  app.use('/api/import/lists', createWishlists(store, music.social).router);
  app.use('/api/import', spotify.router);
  app.use('/api/spotify', spotify.account);
  app.use('/api/videos', videos.router);
  app.use('/api/related', createRelated(config.dataDir).router);
  app.use('/api/discover', createDiscover(config.dataDir, music).router);
  app.use('/api/local', localMusic.router);
  app.get('/api/desktop', (req, res) => res.json(desktop ? { available: true, ...desktop.get() } : { available: false }));
  app.put('/api/desktop', (req, res) => {
    if (!desktop) return res.status(409).json({ error: 'Das geht nur im Programmfenster.' });
    desktop.set(req.body || {});
    res.json({ available: true, ...desktop.get() });
  });
  // Ein öffentliches Cover für Alben, die in Jellyfin keins haben (dieselbe Suche wie für Discord)
  app.get('/api/covers/find', async (req, res) => {
    const text = (value) => String(value || '').slice(0, 200);
    const url = await covers.find({ artist: text(req.query.artist), album: text(req.query.album), title: text(req.query.title) }).catch(() => null);
    res.json({ url });
  });
  // Was läuft, für den Discord-Status des Programmfensters. Cover aus Jellyfin sind außerhalb des Heimnetzes
  // nicht zu sehen; für sie sucht covers.js dasselbe Album in öffentlichen Katalogen.
  let presenceTurn = 0;
  app.put('/api/desktop/presence', async (req, res) => {
    res.json({ ok: true });
    if (!desktop?.presence) return;
    const turn = ++presenceTurn;
    const track = req.body?.track;
    if (!track || typeof track !== 'object') return desktop.presence(null);
    const clean = (value) => String(value || '').slice(0, 200);
    const time = (value) => (Number.isFinite(value) ? value : null);
    const shown = { title: clean(track.title), artist: clean(track.artist), album: clean(track.album), start: time(track.start), end: time(track.end) };
    const image = covers.isPublic(track.image) ? track.image : await covers.find(shown);
    // Inzwischen läuft schon etwas anderes: diese Antwort kommt zu spät
    if (turn === presenceTurn) desktop.presence({ ...shown, image });
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannte Anfrage.' }));

  // Was eine Route wirft, kommt als lesbarer Text an statt als HTML-Seite mit Programmzeilen
  app.use('/api', apiError);

  if (fs.existsSync(config.webDir)) {
    // Dateien unter /assets tragen ihren Hash im Namen und ändern sich nie: Ohne das hier fragte das Fenster bei jedem
    // Start (mehr als eine Stunde nach dem letzten) für jede einzelne nach, ob sie noch gilt
    app.use('/assets', express.static(path.join(config.webDir, 'assets'), { index: false, maxAge: '1y', immutable: true }));
    app.use(express.static(config.webDir, { index: false, maxAge: '1h' }));
    app.get('/{*page}', (req, res) => {
      res.set('Cache-Control', 'no-store');
      // Jedes Mal frisch von der Platte: Die Prüfsumme des Startskripts muss zu genau dieser Seite passen (csp.js)
      const html = fs.readFileSync(path.join(config.webDir, 'index.html'), 'utf8');
      res.set('Content-Security-Policy', pagePolicy(html));
      res.type('html').send(html);
    });
  } else {
    app.get('/', (req, res) => res.type('text').send('Oberfläche fehlt. Bitte zuerst "npm run build" ausführen.'));
  }

  // Der feste Port hält Lautstärke, Warteschlange und Farbschema über Neustarts hinweg (der Browser-Speicher
  // hängt an der Adresse). Ist er belegt, nimmt die App für diesen Lauf einen anderen.
  return listenOnFreePort(app, port ?? config.port).then((listening) => {
    ownPort = listening.port;
    // Uploads (Musik an den Vergleichsdienst) laufen über diesen Server und dürfen bis zu 20 Minuten dauern;
    // Nodes Vorgabe wären 5 Minuten. Die Kopfzeilen müssen dagegen schnell kommen.
    listening.server.requestTimeout = 20 * 60_000;
    listening.server.headersTimeout = 60_000;
    return { ...listening, flush: dna.flush };
  });
}

export function apiError(err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 600 ? err.status : 500;
  const text =
    err.code === 'ENOSPC'
      ? 'Speichern nicht möglich: Auf dem Laufwerk ist kein Platz mehr.'
      : err.code === 'EACCES' || err.code === 'EROFS' || err.code === 'EPERM'
        ? 'Speichern nicht möglich: Der Einstellungsordner ist schreibgeschützt.'
        : status === 413
          ? 'Das ist zu viel auf einmal.'
          : status < 500
            ? 'Die Anfrage war unvollständig.'
            : 'In der App ist etwas schiefgegangen. Versuch es noch einmal.';
  if (status >= 500) console.error(`${req.method} ${req.path}:`, err?.stack || err);
  return res.status(status).json({ error: text });
}

// Ist der gewünschte Port belegt oder gesperrt (Windows reserviert manche Bereiche, dann EACCES), kommen erst feste
// Ausweichports an die Reihe, damit die Einstellungen der Oberfläche auch dort beim nächsten Start noch da sind
// (4311 gehört der Fernbedienung). Erst zuletzt irgendein freier.
// Express 5 ruft den Rückruf von app.listen auch bei einem Fehler auf (mit dem Fehler als Argument)
export function listenOnFreePort(app, wanted) {
  const others = wanted ? [wanted + 2, wanted + 3, wanted + 4, 0].filter((port) => port < 65536) : [];
  return new Promise((resolve, reject) => {
    const listen = (candidate) => {
      const server = app.listen(candidate, '127.0.0.1', (err) => {
        if (!err) resolve({ port: server.address().port, server });
        else if (['EADDRINUSE', 'EACCES'].includes(err.code) && others.length) listen(others.shift());
        else reject(err);
      });
    };
    listen(wanted);
  });
}

// Ohne Fenster starten (für die Arbeit an der Oberfläche): node server/index.js
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  installCrashHandlers(createCrashLog(path.resolve(process.env.DATA_DIR || 'data')));
  const { port } = await startServer({ dataDir: path.resolve(process.env.DATA_DIR || 'data') });
  // Eigenständig beendet Strg+C/SIGTERM den Prozess; vorher wird Ausstehendes (SongDNA) 'exit'-sicher geschrieben
  holdSignals();
  console.log(`Server von MX Audio läuft auf http://127.0.0.1:${port}`);
}
