import fs from 'node:fs';
import path from 'node:path';
import electron, { app, BrowserWindow, Menu, Notification, Tray, dialog, nativeImage, nativeTheme, screen, session, shell } from 'electron';
import updater from 'electron-updater';
import { startServer } from './server/index.js';
import { createCrashLog, createRestartLimiter, injectionScript, installCrashHandlers } from './server/crashGuard.js';
import { createPlayLog } from './server/playLog.js';
import { launchMode, mouseCommand } from './server/windowActions.js';
import { linuxAutostart } from './server/autostart.js';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { createPresence } from './server/discord.js';
import { createRemote } from './server/remote.js';
import { newToken, permissionAllowed, sameOrigin } from './server/guard.js';
import { execFile } from 'node:child_process';
import { setLauncherIcon, setShortcutIcons } from './server/appIcon.js';
import { appIconId, appIconName } from './web/src/appIcons.js';
import { cleanRestartEnv, waitForLock } from './server/restart.js';
import { notesFrom } from './server/releaseNotes.js';
import { answerWithin, fitBounds, readState, writeState } from './server/windowState.js';
import { createRetry, updateErrorText } from './server/updateRetry.js';

const { autoUpdater } = updater;

// Der Name ist MX Audio; Datenordner, Programmdatei und Kennung heißen weiter "musikapp", damit Anmeldungen,
// Einstellungen, Updates, angeheftete Symbole und der Autostart beim Umbenennen erhalten bleiben
app.setPath('userData', path.join(app.getPath('appData'), 'musikapp'));
app.setName('MX Audio');
// Gleiche Kennung wie die Verknüpfungen im Startmenü und in der Taskleiste (appId in package.json). Ohne sie meldet
// sich die App als "electron.app.Musikapp", und Windows zeigt sie beim Autostart oder nach einem Update als zweites
// Symbol neben dem angehefteten, statt sie dem angehefteten zuzuordnen.
if (process.platform === 'win32') app.setAppUserModelId('local.musikapp');
const NAME = 'MX Audio';

let win = null;
// Abstürze: Fehler des Hauptprozesses und des Servers ins Protokoll (server/crashGuard.js); der Prozess läuft weiter
const crashLog = createCrashLog(app.getPath('userData'));
// Störungen der Wiedergabe (Fenster und eigener Server) in wiedergabe.log im Datenordner, unter Linux auch ins Journal
const playLog = createPlayLog(app.getPath('userData'));
installCrashHandlers(crashLog);
const reloads = createRestartLimiter({ max: 3, windowMs: 5 * 60 * 1000 });
// Discord-Status: an und aus und die Application-ID stehen in window.json (state.discord)
const presence = createPresence();
// Fernbedienung vom Handy: an und aus und der geheime Schlüssel im Link stehen in window.json (state.remote)
let serverPort = null;
let flushServer = null;
// Sitzungs-Token: Der Server (server/index.js) verlangt es für /api; es kommt nur im eigenen Fenster und hier an
const sessionToken = newToken();
const remote = createRemote({
  coverHeaders: () => ({ 'X-MX-Token': sessionToken }),
  getState: () => player('state'),
  command: (name, arg) => command(name, arg)(),
  cover: (id) => `http://127.0.0.1:${serverPort}/api/music/jf/Items/${id}/Images/Primary?fillWidth=500&fillHeight=500&quality=90`,
});
let remoteQr = null;
// Startet oder stoppt die Fernbedienung nach state.remote und erzeugt den QR-Code zum Link
async function applyRemote() {
  await remote.set(state.remote?.enabled ? state.remote.token : null);
  const link = remote.link();
  remoteQr = link ? await QRCode.toDataURL(link, { margin: 1, width: 360 }).catch(() => null) : null;
}
let tray = null;
let quitting = false;

// Das Icon in der gewählten Farbe (state.icon, siehe web/src/appIcons.js)
const iconFile = (ending = '.png') => path.join(import.meta.dirname, 'build', `${appIconName(state.icon)}${ending}`);
const trayImage = () => nativeImage.createFromPath(iconFile()).resize({ width: 32, height: 32, quality: 'best' });
const thumbIcon = (name) => nativeImage.createFromPath(path.join(import.meta.dirname, 'build', `thumb-${name}.png`));

// Größe und Lage des Fensters und die Wahl "im Hintergrund weiterlaufen" überdauern den Neustart
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
let state = {};
function loadState() {
  state = readState(stateFile());
  // Nur übernehmen, was auf einen angeschlossenen Bildschirm passt
  const { bounds } = state;
  const known = [bounds?.x, bounds?.y, bounds?.width, bounds?.height].every(Number.isFinite);
  const fitted = known ? fitBounds(bounds, screen.getDisplayMatching(bounds).workArea) : null;
  if (fitted) state.bounds = fitted;
  else delete state.bounds;
}
// Ohne Fenster oder ohne Fokus gestartet: Maximiert wird erst, wenn das Fenster wirklich nach vorn kommt
let maximizeLater = false;
function saveState() {
  try {
    if (win) Object.assign(state, { bounds: win.getNormalBounds(), maximized: maximizeLater || win.isMaximized() });
    writeState(stateFile(), state);
  } catch {
    // Ohne gemerkten Stand öffnet das Fenster beim nächsten Mal in der Standardgröße
  }
}
// Voreinstellung: Schließen beendet die App nicht, solange Musik läuft
const keepsRunning = () => state.background !== false;

function showWindow() {
  // Kein Fenster mehr, aber die App beendet sich gerade: Dann hängt sie (so am 10.12. nach dem Update) und hält die
  // Startsperre. Sofort beenden, damit der nächste Start wieder ein Fenster bekommt; Ausstehendes schreibt 'exit'.
  if (!win) {
    if (quitting) app.exit(0);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// Die Oberfläche stellt window.musikapp bereit (siehe player.jsx)
const player = (call) => (win ? win.webContents.executeJavaScript(`window.musikapp?.${call}()`).catch(() => undefined) : Promise.resolve(undefined));

// Ein Befehl der Menüleiste: Die Oberfläche führt ihn aus (window.musikapp.command in player.jsx)
const command = (name, arg = null) => () => {
  win?.webContents.executeJavaScript(`window.musikapp?.command(${JSON.stringify(name)}, ${JSON.stringify(arg)})`).catch(() => undefined);
};
// Diese Kürzel wertet die Oberfläche selbst aus; das Menü zeigt sie nur an
const hint = (accelerator) => ({ accelerator, registerAccelerator: false });

const AREAS = ['Entdecken', 'Alben', 'Künstler', 'Playlists', 'Favoriten', 'Genres', 'Statistik', 'Anfragen', 'Spotify'];
const AREA_IDS = ['discover', 'albums', 'artists', 'playlists', 'favorites', 'genres', 'stats', 'requests', 'spotify'];

// Die Menüleiste bleibt verborgen (Alt blendet sie ein); sie führt jeden Befehl der App und zeigt die Tastenkürzel
function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Datei',
        submenu: [
          { label: 'Playlist importieren …', click: command('import') },
          { label: 'Einstellungen …', click: command('settings'), ...hint('CommandOrControl+,') },
          { type: 'separator' },
          {
            label: 'Beenden',
            accelerator: 'CommandOrControl+Q',
            click: () => {
              quitting = true;
              app.quit();
            },
          },
        ],
      },
      {
        label: 'Bearbeiten',
        submenu: [
          { role: 'undo', label: 'Rückgängig' },
          { role: 'redo', label: 'Wiederholen' },
          { type: 'separator' },
          { role: 'cut', label: 'Ausschneiden' },
          { role: 'copy', label: 'Kopieren' },
          { role: 'paste', label: 'Einfügen' },
          { role: 'selectAll', label: 'Alles auswählen' },
        ],
      },
      {
        label: 'Ansicht',
        submenu: [
          { label: 'Seitenleiste ein- und ausblenden', click: command('sidebar'), ...hint('CommandOrControl+B') },
          { label: 'Großer Player', click: command('now') },
          { type: 'separator' },
          { role: 'reload', label: 'Neu laden' },
          { type: 'separator' },
          { role: 'zoomIn', label: 'Vergrößern', accelerator: 'CommandOrControl+Plus' },
          { role: 'zoomOut', label: 'Verkleinern' },
          { role: 'resetZoom', label: 'Originalgröße' },
          { type: 'separator' },
          { role: 'togglefullscreen', label: 'Vollbild' },
        ],
      },
      {
        label: 'Wiedergabe',
        submenu: [
          { label: 'Wiedergabe / Pause', click: command('toggle'), ...hint('Space') },
          { label: 'Nächster Titel', click: command('next'), ...hint('N') },
          { label: 'Vorheriger Titel', click: command('previous'), ...hint('P') },
          { type: 'separator' },
          { label: 'Zufällige Reihenfolge an / aus', click: command('shuffle') },
          { label: 'Wiederholen umschalten', click: command('repeat') },
          { type: 'separator' },
          { label: 'Lauter', click: command('volume', 0.05), ...hint('CommandOrControl+Up') },
          { label: 'Leiser', click: command('volume', -0.05), ...hint('CommandOrControl+Down') },
          { label: 'Stumm', click: command('mute'), ...hint('M') },
          { type: 'separator' },
          { label: 'Radio zum laufenden Titel', click: command('radio') },
          { label: 'Klangregler …', click: command('now', 'sound') },
          {
            label: 'Schlummern',
            submenu: [
              { label: '15 Minuten', click: command('sleep', 15) },
              { label: '30 Minuten', click: command('sleep', 30) },
              { label: '1 Stunde', click: command('sleep', 60) },
              { label: 'Ende des Titels', click: command('sleep', 'track') },
              { type: 'separator' },
              { label: 'Ausschalten', click: command('sleep') },
            ],
          },
        ],
      },
      {
        label: 'Gehe zu',
        submenu: [
          ...AREAS.map((label, i) => ({ label, click: command('go', AREA_IDS[i]), ...hint(`CommandOrControl+${i + 1}`) })),
          { type: 'separator' },
          { label: 'Suche', click: command('search'), ...hint('CommandOrControl+F') },
          { label: 'Schnellsuche', click: command('palette'), ...hint('CommandOrControl+K') },
          { type: 'separator' },
          { label: 'Zurück', click: command('back'), ...hint('Alt+Left') },
          { label: 'Vor', click: command('forward'), ...hint('Alt+Right') },
        ],
      },
      {
        label: 'Hilfe',
        submenu: [
          { label: 'Tastenkürzel', click: command('shortcuts') },
          { type: 'separator' },
          { label: `Version ${app.getVersion()}`, enabled: false },
        ],
      },
    ])
  );
}

// Rechtsklick in Eingabefeldern und auf markiertem Text: Ausschneiden, Kopieren, Einfügen
function addContextMenu(contents) {
  contents.on('context-menu', (event, params) => {
    const items = [];
    if (params.isEditable) {
      items.push({ role: 'cut', label: 'Ausschneiden', enabled: params.editFlags.canCut });
      items.push({ role: 'copy', label: 'Kopieren', enabled: params.editFlags.canCopy });
      items.push({ role: 'paste', label: 'Einfügen', enabled: params.editFlags.canPaste });
      items.push({ type: 'separator' }, { role: 'selectAll', label: 'Alles auswählen' });
    } else if (params.selectionText.trim()) {
      items.push({ role: 'copy', label: 'Kopieren' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

// Zurück, Wiedergabe/Pause und Weiter in der Vorschau, die Windows über dem Taskleisten-Symbol zeigt
function setThumbar(playing) {
  if (!win || process.platform !== 'win32') return;
  win.setThumbarButtons([
    { tooltip: 'Vorheriger Titel', icon: thumbIcon('prev'), click: () => player('previous') },
    { tooltip: playing ? 'Pause' : 'Wiedergabe', icon: thumbIcon(playing ? 'pause' : 'play'), click: () => player('toggle') },
    { tooltip: 'Nächster Titel', icon: thumbIcon('next'), click: () => player('next') },
  ]);
}

let refreshTray = () => {};

// Kurzer Hinweis des Betriebssystems: unter Windows die Sprechblase am Symbol neben der Uhr, sonst eine Mitteilung
function announce(title, content) {
  if (process.platform === 'win32') tray?.displayBalloon?.({ title, content, iconType: 'info' });
  else if (Notification.isSupported()) new Notification({ title, body: content, icon: iconFile() }).show();
}

// Verknüpfungen und Startmenü brauchen eine echte Datei, im Programmpaket liegt das Icon nicht erreichbar
function exportIcon(ending) {
  const target = path.join(app.getPath('userData'), path.basename(iconFile(ending)));
  fs.writeFileSync(target, fs.readFileSync(iconFile(ending)));
  return target;
}

// Die eigenen Verknüpfungen unter Windows: Desktop, Startmenü und an die Taskleiste geheftet
function setWindowsIcon(icon) {
  const roaming = app.getPath('appData');
  const folders = [
    app.getPath('desktop'),
    path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(roaming, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
  ];
  const changed = setShortcutIcons({ shell, folders, target: process.execPath, icon });
  // Sonst zeigt Windows oft noch lange das gemerkte alte Bild
  if (changed) execFile('ie4uinit.exe', ['-show'], () => {});
}

// KDE liest geänderte Startmenü-Einträge erst nach dem Neuaufbau seines Verzeichnisses sicher ein
function setLinuxIcon(icon) {
  if (setLauncherIcon({ icon, ownDir: app.getPath('userData') })) execFile('kbuildsycoca6', [], () => {});
}

// Setzt die gewählte Farbe am Fenster und am Symbol neben der Uhr; im installierten Programm auch außen.
// Ohne eigene Wahl bleiben Verknüpfungen und Startmenü, wie sie sind.
function applyIcon() {
  win?.setIcon(nativeImage.createFromPath(iconFile()));
  tray?.setImage(trayImage());
  if (!app.isPackaged || !state.icon) return;
  try {
    if (process.platform === 'win32') setWindowsIcon(exportIcon('.ico'));
    if (process.platform === 'linux') setLinuxIcon(exportIcon('-linux.png'));
  } catch (err) {
    console.warn('Das Icon ließ sich nicht ändern:', err?.message || err);
  }
}

// Updates: Die installierte App holt neue Versionen selbst aus dem öffentlichen Download-Repo und spielt sie
// beim nächsten Beenden ein. state: unavailable | idle | checking | downloading | ready | none | error
// notes: die Neuerungen der neuen Version (server/releaseNotes.js), percent: wie weit der Download ist
const update = { state: 'idle', version: null, error: null, notes: [], percent: null };
const updateRetry = createRetry(() => checkForUpdates());
const checkForUpdates = () => {
  if (app.isPackaged && update.state !== 'downloading' && update.state !== 'ready') autoUpdater.checkForUpdates().catch(() => {});
};
function setupUpdates() {
  if (!app.isPackaged) {
    update.state = 'unavailable';
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => {
    update.state = 'checking';
    update.error = null;
  });
  autoUpdater.on('update-available', (info) => {
    update.state = 'downloading';
    update.version = info.version;
    update.notes = notesFrom(info.releaseNotes);
    update.percent = 0;
  });
  autoUpdater.on('download-progress', (progress) => {
    update.percent = Math.max(0, Math.min(100, Math.round(progress?.percent || 0)));
  });
  autoUpdater.on('update-not-available', () => {
    update.state = 'none';
    updateRetry.succeeded();
  });
  autoUpdater.on('error', (err) => {
    update.state = 'error';
    update.error = updateErrorText(err);
    console.warn('Update:', err?.message || err);
    updateRetry.failed();
  });
  autoUpdater.on('update-downloaded', (info) => {
    update.state = 'ready';
    updateRetry.succeeded();
    update.version = info.version;
    update.percent = 100;
    if (info.releaseNotes) update.notes = notesFrom(info.releaseNotes);
    refreshTray();
    announce(`${NAME} ${info.version} ist bereit`, 'Das Update wird beim nächsten Beenden eingespielt.');
  });
  // Das AppImage trägt die Version oft im Namen; der Autostart muss dann die neue Datei starten
  autoUpdater.on('appimage-filename-updated', (file) => refreshAutostart(file));
  refreshAutostart();
  checkForUpdates();
  setInterval(checkForUpdates, 4 * 60 * 60 * 1000).unref();
}
function installUpdate() {
  if (update.state !== 'ready') return;
  quitting = true;
  saveState();
  // Die neue Version startet als Kind dieser App; sie soll starten wie vom Desktop (server/restart.js)
  if (process.platform === 'linux' && process.env.APPIMAGE) {
    const clean = cleanRestartEnv(process.env);
    for (const key of Object.keys(process.env)) if (!(key in clean)) delete process.env[key];
    Object.assign(process.env, clean);
  }
  autoUpdater.quitAndInstall(true, true);
  // Nicht eingespielt (etwa schreibgeschützt): Die App läuft weiter, Schließen verhält sich wieder wie sonst
  if (update.state === 'error') quitting = false;
}
// Beim Autostart öffnet die App ohne Fenster; das Symbol neben der Uhr holt es hervor
const HIDDEN = '--hidden';
// Der Autostart-Eintrag in der Registry heißt seit jeher wie die alte Kennung; den Namen festhalten, sonst legte
// Windows nach dem Wechsel der Kennung einen zweiten Eintrag an und die App startete doppelt
const LOGIN = { name: 'electron.app.Musikapp', args: [HIDDEN] };
// Unter Windows trägt Electron den Autostart ein, unter Linux eine Datei in ~/.config/autostart (autostart.js).
// Das AppImage läuft aus einem wechselnden Ordner unter /tmp; gestartet werden muss die Datei selbst (APPIMAGE).
const canAutostart = () => app.isPackaged && (process.platform === 'win32' || process.platform === 'linux');
const linuxStart = (command = process.env.APPIMAGE || process.execPath) => linuxAutostart({ command, args: [HIDDEN], name: NAME });
function refreshAutostart(command) {
  if (process.platform !== 'linux' || !process.env.APPIMAGE) return;
  try {
    linuxStart(command).refresh();
  } catch (err) {
    console.warn('Autostart ließ sich nicht anpassen:', err?.message || err);
  }
}
const startsAtLogin = () => (process.platform === 'linux' ? linuxStart().enabled() : app.getLoginItemSettings(LOGIN).openAtLogin);
function setStartsAtLogin(on) {
  if (process.platform !== 'linux') return app.setLoginItemSettings({ ...LOGIN, openAtLogin: on });
  try {
    linuxStart().set(on);
  } catch (err) {
    console.warn('Autostart ließ sich nicht ändern:', err?.message || err);
  }
  return undefined;
}
const AUTOSTART_LABEL = process.platform === 'win32' ? 'Mit Windows starten' : 'Beim Anmelden starten';

// Was sonst nur im Menü des Symbols neben der Uhr steht, zeigt auch das Einstellungsfenster der Oberfläche
const desktop = {
  get: () => ({
    update: { ...update, notes: [...update.notes] },
    version: app.getVersion(),
    background: keepsRunning(),
    autostart: canAutostart() && startsAtLogin(),
    platform: process.platform,
    icon: appIconId(state.icon),
    canAutostart: canAutostart(),
    discord: { enabled: Boolean(state.discord?.enabled), clientId: state.discord?.clientId || '', status: presence.status() },
    remote: { enabled: Boolean(state.remote?.enabled), link: remote.link(), qr: remoteQr },
  }),
  set: (patch) => {
    if (patch.discord && typeof patch.discord === 'object') {
      state.discord = { enabled: Boolean(patch.discord.enabled), clientId: String(patch.discord.clientId || '').trim().slice(0, 30) };
      saveState();
      presence.configure(state.discord);
    }
    // remote: { enabled } schaltet, { renew: true } macht den alten Link ungültig
    if (patch.remote && typeof patch.remote === 'object') {
      const enabled = typeof patch.remote.enabled === 'boolean' ? patch.remote.enabled : Boolean(state.remote?.enabled);
      const token = patch.remote.renew || !state.remote?.token ? crypto.randomBytes(18).toString('base64url') : state.remote.token;
      state.remote = { enabled, token };
      saveState();
      applyRemote().catch(() => {});
    }
    if (typeof patch.icon === 'string') {
      state.icon = appIconId(patch.icon);
      saveState();
      applyIcon();
    }
    if (typeof patch.background === 'boolean') {
      state.background = patch.background;
      saveState();
    }
    if (patch.checkUpdate) checkForUpdates();
    if (patch.installUpdate) installUpdate();
    if (typeof patch.autostart === 'boolean' && canAutostart()) setStartsAtLogin(patch.autostart);
    refreshTray();
  },
  // Was gerade läuft, für den Discord-Status (null: nichts oder pausiert)
  presence: (track) => presence.update(track),
};

function buildTray() {
  tray = new Tray(trayImage());
  tray.setToolTip(NAME);
  tray.on('click', showWindow);
  const menu = () =>
    Menu.buildFromTemplate([
      { label: `${NAME} öffnen`, click: showWindow },
      { type: 'separator' },
      { label: 'Wiedergabe / Pause', click: () => player('toggle') },
      { label: 'Nächster Titel', click: () => player('next') },
      { label: 'Vorheriger Titel', click: () => player('previous') },
      { type: 'separator' },
      {
        label: 'Beim Schließen weiterspielen',
        type: 'checkbox',
        checked: keepsRunning(),
        click: (item) => {
          state.background = item.checked;
          saveState();
          tray.setContextMenu(menu());
        },
      },
      // Nur im installierten Programm: beim Entwickeln würde sich sonst Electron selbst eintragen
      ...(canAutostart()
        ? [
            {
              label: AUTOSTART_LABEL,
              type: 'checkbox',
              checked: startsAtLogin(),
              click: (item) => {
                setStartsAtLogin(item.checked);
                tray.setContextMenu(menu());
              },
            },
          ]
        : []),
      { type: 'separator' },
      ...(update.state === 'ready' ? [{ label: `Neu starten und auf ${update.version} aktualisieren`, click: installUpdate }] : []),
      { label: `Version ${app.getVersion()}`, enabled: false },
      {
        label: 'Beenden',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]);
  refreshTray = () => tray.setContextMenu(menu());
  refreshTray();
}

let unresponsive = false;
// Fehlerseite statt Neuladeschleife: nennt den Grund und den Ort des Protokolls
function showCrashPage(source) {
  const esc = (text) => String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const html = `<!doctype html><meta charset="utf-8"><title>${NAME}</title><body style="background:#000;color:#ddd;font:15px sans-serif;padding:48px;max-width:640px">
<h2>Die Anzeige ist mehrfach abgestürzt</h2><p>Grund: ${esc(source)}. Das Fenster lädt sich nicht mehr von selbst neu. Starte ${NAME} neu.</p>
<p>Das Protokoll liegt in:<br>${esc(crashLog.file)}</p>`;
  win?.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
}

let requestedOpen = false;
async function createWindow() {
  // Spotify spielt nur mit Widevine; der Baustein dafür kommt mit dem Electron von castLabs und lädt sich
  // beim ersten Start selbst nach. Ohne ihn läuft alles außer Spotify.
  // Höchstens drei Sekunden: Ist der Baustein schon da, dauert es 2 ms; ohne Netz soll der Start nicht hängen
  const componentsReady = Promise.race([
    electron.components?.whenReady().catch((err) => console.warn('Widevine fehlt, Spotify bleibt stumm:', err?.message || err)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  process.env.MX_VERSION = app.getVersion(); // User-Agent für MusicBrainz (server/credits.js)
  const started = await startServer({ dataDir: app.getPath('userData'), openExternal: (url) => shell.openExternal(url), desktop, token: sessionToken, playLog: playLog.write });
  const { port } = started;
  flushServer = started.flush;
  serverPort = port;
  const home = `http://127.0.0.1:${port}`;
  loadState();
  presence.configure(state.discord);
  applyRemote().catch(() => {});
  // Dunkle Titelleiste passend zur Oberfläche
  nativeTheme.themeSource = 'dark';
  const mode = launchMode({ hidden: process.argv.includes(HIDDEN), requested: requestedOpen, platform: process.platform, elapsed: process.uptime() });
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    ...state.bounds,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#000000',
    // Windows und Linux: keine eigene Fensterleiste, die Leiste der Oberfläche (web/src/TitleBar.jsx) ist die
    // einzige. Die Fensterknöpfe rechts zeichnet die Oberfläche selbst im Stil der Pfeile links (WindowButtons,
    // Befehle über preload.cjs); die von Electron gezeichneten (titleBarOverlay) ließen sich nur umfärben.
    // Aero Snap, Schatten und Win+Pfeiltasten bleiben unter Windows erhalten.
    ...(process.platform === 'win32' || process.platform === 'linux' ? { titleBarStyle: 'hidden' } : {}),
    autoHideMenuBar: true,
    icon: iconFile(),
    show: mode === 'show',
    // backgroundThrottling: Auch mit verborgenem Fenster (Musik im Hintergrund) muss der Player pünktlich
    // zum nächsten Titel überblenden; sonst bremst Chromium seine Zeitgeber auf einmal pro Minute
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // Der Preload nutzt nur contextBridge und ipcRenderer, das geht auch in der Sandbox
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      backgroundThrottling: false,
      preload: path.join(import.meta.dirname, 'preload.cjs'),
    },
  });
  if (state.maximized) {
    if (mode === 'show') win.maximize();
    else {
      maximizeLater = true;
      win.once(mode === 'tray' ? 'show' : 'focus', () => {
        maximizeLater = false;
        win.maximize();
      });
    }
  }
  if (mode === 'inactive') win.showInactive();
  // Das Token geht an jede Anfrage, die das eigene Fenster an den eigenen Server schickt (auch <img> und
  // <audio>); fremde Rahmen darin (YouTube, Spotify) scheitern schon an Origin und Sec-Fetch-Site im Server
  const own = win.webContents;
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${home}/*`] }, (details, callback) => {
    const headers = { ...details.requestHeaders };
    // Nur das Hauptfenster; Service Worker und fremde Rahmen (webContentsId fehlt) bekommen es nicht
    if (details.webContentsId === own.id) headers['X-MX-Token'] = sessionToken;
    callback({ requestHeaders: headers });
  });
  // Berechtigungen: nur, was die App braucht (server/guard.js)
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(permissionAllowed(permission, details.requestingUrl, home));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) =>
    permissionAllowed(permission, details?.requestingUrl || requestingOrigin, home));
  // Meldungen des Players zu Aussetzern (web/src/player/useTrouble.js) in wiedergabe.log (server/playLog.js), damit
  // man sie später nachlesen kann, auch unter Windows ohne Konsole. Neuere Electron-Versionen geben ein Objekt,
  // ältere einzelne Werte.
  win.webContents.on('console-message', (event, _level, oldMessage) => {
    const message = typeof event?.message === 'string' ? event.message : oldMessage;
    if (typeof message === 'string' && message.startsWith('[Wiedergabe]')) playLog.write(message);
  });
  // Links nach außen (Last.fm, MusicBrainz) öffnet der normale Browser; das Fenster bleibt bei der App
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (sameOrigin(url, home)) return;
    event.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  // Auch Weiterleitungen dürfen das Fenster nicht von der App wegführen; Webviews gibt es nicht
  // (nur im Hauptrahmen: Weiterleitungen in YouTube- und Spotify-Rahmen darin bleiben unberührt)
  win.webContents.on('will-redirect', (details) => {
    if (details.isMainFrame && !sameOrigin(details.url, home)) details.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  // Läuft beim Schließen gerade Musik, verschwindet nur das Fenster: Die App spielt weiter und bleibt über
  // das Symbol im Infobereich erreichbar. Ohne laufende Musik beendet Schließen die App wie gewohnt.
  win.on('close', (event) => {
    saveState();
    if (quitting || !keepsRunning()) return;
    event.preventDefault();
    // Hängt die Anzeige, kommt keine Antwort: nach 3 s beenden, sonst ließe sich das Fenster nie schließen
    answerWithin(player('playing'), 3000, null).then((playing) => {
      if (!win || quitting) return;
      if (!playing) {
        quitting = true;
        app.quit();
        return;
      }
      win.hide();
      if (!state.hinted) {
        state.hinted = true;
        saveState();
        announce(`${NAME} spielt weiter`, 'Über das Symbol neben der Uhr öffnest oder beendest du die App.');
      }
    });
  });
  win.on('closed', () => {
    win = null;
  });
  // Stirbt oder hängt die Anzeige, lädt das Fenster sich neu (die gemerkte Wiedergabe kommt aus dem Speicher der
  // Oberfläche zurück). Höchstens dreimal in fünf Minuten, danach eine Fehlerseite statt Endlosschleife.
  const recover = (source, error) => {
    crashLog.record(source, error);
    if (!win || win.isDestroyed()) return;
    if (reloads.allow()) win.webContents.reload();
    else showCrashPage(source);
  };
  win.webContents.on('render-process-gone', (_event, details) => {
    unresponsive = false;
    if (details.reason === 'clean-exit' || quitting) return;
    recover('Anzeige beendet', new Error(`Die Anzeige wurde beendet (${details.reason}, Code ${details.exitCode}).`));
  });
  win.on('unresponsive', () => {
    // Jeder weitere Klick meldet das Hängen erneut; es zählt einmal
    if (unresponsive) return;
    unresponsive = true;
    crashLog.record('Anzeige reagiert nicht', new Error('Die Anzeige reagiert nicht mehr.'));
    // Warten statt sofort neu laden: Oft löst sich ein langer Auftrag von selbst
    setTimeout(() => {
      if (!win || win.isDestroyed() || !unresponsive) return;
      crashLog.record('Anzeige hängt', new Error('Die Anzeige hat sich nicht erholt.'));
      // Neu laden erreicht eine hängende Anzeige nicht. Ihr Prozess wird beendet, 'render-process-gone' lädt dann neu.
      // Unter Linux wirkt forcefullyCrashRenderer erst nach langer Zeit oder gar nicht (gemessen 22.12.).
      const pid = win.webContents.getOSProcessId();
      if (process.platform === 'linux' && pid > 0) process.kill(pid, 'SIGKILL');
      else win.webContents.forcefullyCrashRenderer();
    }, 15000).unref();
  });
  win.on('responsive', () => {
    unresponsive = false;
  });
  // Eingetragene Fehler des Hauptprozesses erscheinen nach dem Laden unter "Anzeige-Fehler"
  win.webContents.on('did-finish-load', () => {
    if (!crashLog.hasPending() || win.webContents.getURL().startsWith('data:')) return;
    win.webContents.executeJavaScript(injectionScript(crashLog.take())).catch(() => {});
  });
  win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) crashLog.record('Laden fehlgeschlagen', new Error(`${description} (${code})`));
  });
  // Fensterknöpfe der Oberfläche (preload.cjs): Befehle annehmen und melden, ob maximiert oder im Vollbild
  const sendWinState = () => win?.webContents.send('win-state', { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
  for (const event of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(event, sendWinState);
  // Befehle nur von der Seite der App im Hauptrahmen, nicht von einem fremden Rahmen darin
  const fromApp = (event) => event.senderFrame && !event.senderFrame.parent && sameOrigin(event.senderFrame.url, home);
  win.webContents.ipc.on('win', (event, command) => {
    if (!fromApp(event)) return;
    if (command === 'minimize') win.minimize();
    else if (command === 'toggle-maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (command === 'close') win.close();
    else if (command === 'state') sendWinState();
  });
  // Musikordner wählen (Einstellungen → Musikordner auf diesem PC): Der Dialog des Systems liefert den Pfad
  win.webContents.ipc.handle('pick-folder', async (event) => {
    if (!fromApp(event)) return null;
    const result = await dialog.showOpenDialog(win, { title: 'Musikordner wählen', properties: ['openDirectory'] });
    return result.canceled ? null : result.filePaths[0] || null;
  });
  // Die Oberfläche schreibt den laufenden Titel in den Fenstertitel; ohne Wiedergabe steht dort nur der Name
  win.on('page-title-updated', (event, title) => {
    const playing = title !== NAME;
    setThumbar(playing);
    tray?.setToolTip(playing ? title.slice(0, 120) : NAME);
  });
  win.once('ready-to-show', () => setThumbar(false));
  // Die Zurück- und Vor-Tasten der Maus blättern wie im Browser; ausgeführt wird in der Seite (web/src/mouseNav.js)
  win.on('app-command', (event, name) => {
    const direction = mouseCommand(name);
    if (!direction) return;
    event.preventDefault();
    win.webContents.executeJavaScript(`window.mxMouseNav?.(${JSON.stringify(direction)})`).catch(() => undefined);
  });
  addContextMenu(win.webContents);
  buildMenu();
  buildTray();
  await componentsReady;
  if (win && !win.isDestroyed()) win.loadURL(home);
  // Erst nach dem Laden der Oberfläche: Beides liest und schreibt Dateien im Hauptprozess, und in dem läuft auch der
  // Server, auf den das Fenster gerade wartet. Fenster und Tray haben ihr Icon schon beim Anlegen bekommen.
  setTimeout(() => {
    // Nach einem Update legt der Installer die Verknüpfungen neu an: die gewählte Farbe wieder eintragen
    applyIcon();
    setupUpdates();
  }, 3000);
}

// Eine von einem anderen Gerät hergeschickte Wiedergabe (devices.js) startet ohne Klick im Fenster
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Das Fenster spricht nur mit dem eigenen Server auf 127.0.0.1 (HTTP/1.1). Chromium erlaubt dorthin sonst nur 6
// gleichzeitige Verbindungen, zwei davon belegen Dauer-Warteanfragen (Pins, Geräte); beim Start standen dahinter sogar
// Cover aus dem Cache bis zu 1,5 s an. Für den eigenen Server gilt die Grenze nicht (Electron-Schalter).
app.commandLine.appendSwitch('ignore-connections-limit', '127.0.0.1');

// Ein zweiter Start holt das laufende Fenster nach vorn, statt einen zweiten Server zu öffnen
function start() {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes(HIDDEN)) return;
    requestedOpen = true;
    showWindow();
  });
  // Ausstehendes des Servers (SongDNA) vor dem Ende wegschreiben, höchstens 2 s, nur einmal. Das muss in
  // 'before-quit' geschehen: Wird 'will-quit' aufgehalten, beendet ein weiteres app.quit() die App in Electron 44 nicht
  // mehr (nachgestellt 10.12.). So blieb sie nach „Update installieren“ ohne Fenster hängen und hielt die Startsperre.
  let flushed = false;
  app.on('before-quit', (event) => {
    quitting = true;
    if (flushed || !flushServer) return;
    flushed = true;
    event.preventDefault();
    Promise.race([Promise.resolve().then(flushServer).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))]).finally(() => app.quit());
  });
  // Scheitert der Start (etwa an einer beschädigten Einstellungsdatei), sagt die App warum, statt stumm zu bleiben
  app
    .whenReady()
    .then(createWindow)
    .catch((err) => {
      dialog.showErrorBox(`${NAME} konnte nicht starten`, `${err?.message || err}

Die Einstellungen liegen in:
${app.getPath('userData')}`);
      app.exit(1);
    });
  app.on('window-all-closed', () => app.quit());
}
// Nach einem Update (der Updater setzt APPIMAGE_SILENT_INSTALL) hält die alte Version die Sperre noch kurz
const afterUpdate = Boolean(process.env.APPIMAGE_SILENT_INSTALL);
delete process.env.APPIMAGE_SILENT_INSTALL;
if (app.requestSingleInstanceLock()) start();
else if (afterUpdate) waitForLock(() => app.requestSingleInstanceLock()).then((got) => (got ? start() : app.quit()));
else app.quit();
