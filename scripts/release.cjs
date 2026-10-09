// Baut den Installer und veröffentlicht ihn als Release im öffentlichen Download-Repo
// (maxim11-oss/musikapp-releases). Von dort holen sich die installierten Apps ihre Updates. Danach kommt
// die Android-App derselben Version dazu (scripts/release-android.cjs).
// Aufruf: npm run release   – vorher die Versionsnummer in package.json erhöhen und auf GitHub bringen.
const { spawnSync } = require('child_process');
const path = require('path');
const githubToken = require('./github-token.cjs');

const root = path.join(__dirname, '..');

const run = (command, args, env = {}) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (result.status !== 0) process.exit(result.status || 1);
};

run('npm', ['run', 'build']);
run('npx', ['electron-builder', '--win', '--publish', 'always'], { GH_TOKEN: githubToken() });
run('node', [path.join('scripts', 'release-android.cjs')]);
