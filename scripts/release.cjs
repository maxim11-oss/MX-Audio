// Baut die Desktop-Apps und veröffentlicht sie als Release im öffentlichen Download-Repo auf Maxims Gitea
// (maxim/musikapp-releases auf git.mschphotos.com). Von dort holen sich die installierten Apps ihre Updates.
// Danach kommt die Android-App derselben Version dazu (scripts/release-android.cjs).
// Aufruf: npm run release   – vorher die Versionsnummer in package.json erhöhen und zu Gitea pushen.
//
// Unter Windows: Installer hier bauen, die Linux-App kommt aus Gitea Actions (release-linux.cjs).
// Unter Linux: beide hier bauen. Der Windows-Installer braucht dafür die Windows-Electron in
// ~/.local/opt/electron-win und das castLabs-Werkzeug (evs) in ~/.local/opt/evs-venv. Linux und Windows
// getrennt bauen: in einem Lauf scheitert Windows an der Linux-Electron.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');

// again: Befehl, mit dem es nach einem Fehler ohne neuen Bau weitergeht
const run = (command, args, env = {}, again = null) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (result.status === 0) return;
  if (again) console.error(`\nDie Apps sind fertig gebaut, nur das Hochladen fehlt. Weiter ohne neuen Bau:\n  ${again}`);
  process.exit(result.status || 1);
};

// Neuerungen dieser Version für latest.yml (bricht ab, wenn sie in web/src/whatsNew.js fehlen)
run('node', [path.join('scripts', 'release-notes.mjs')]);
run('npm', ['run', 'build']);

if (process.platform === 'win32') {
  run('npx', ['electron-builder', '--win', '--publish', 'never']);
  run('node', [path.join('scripts', 'release-desktop.cjs')], {}, 'node scripts/release-desktop.cjs && npm run release:linux && npm run release:android');
  run('node', [path.join('scripts', 'release-linux.cjs')], {}, 'npm run release:linux && npm run release:android');
} else if (process.platform === 'linux') {
  const electronWin = path.join(os.homedir(), '.local', 'opt', 'electron-win');
  const evs = path.join(os.homedir(), '.local', 'opt', 'evs-venv', 'bin');
  if (!fs.existsSync(electronWin) || !fs.existsSync(evs)) {
    console.error(`Für den Windows-Installer unter Linux fehlen ${electronWin} oder ${evs}.`);
    process.exit(1);
  }
  // Liegt nur das ZIP einer anderen Electron-Version da, packte electron-builder es ungefragt als Programm ein
  const electronVersion = require('../package.json').devDependencies.electron.split('#v')[1];
  const electronZip = path.join(electronWin, `electron-v${electronVersion}-win32-x64.zip`);
  if (!fs.existsSync(electronZip)) {
    console.error(`Für den Windows-Installer fehlt ${electronZip} (github.com/castlabs/electron-releases, v${electronVersion}).`);
    process.exit(1);
  }
  run('npx', ['electron-builder', '--win', '--publish', 'never', `-c.electronDist=${electronWin}`], { PATH: `${evs}${path.delimiter}${process.env.PATH}` });
  run('npx', ['electron-builder', '--linux', '--publish', 'never']);
  run('node', [path.join('scripts', 'release-desktop.cjs')], {}, 'node scripts/release-desktop.cjs && npm run release:android');
} else {
  console.error('npm run release läuft unter Windows oder Linux.');
  process.exit(1);
}

run('node', [path.join('scripts', 'release-android.cjs')], {}, 'npm run release:android');
