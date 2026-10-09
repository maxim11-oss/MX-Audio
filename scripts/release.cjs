// Baut den Installer und veröffentlicht ihn als Release im öffentlichen Download-Repo
// (maxim11-oss/musikapp-releases). Von dort holen sich die installierten Apps ihre Updates.
// Aufruf: npm run release   – vorher die Versionsnummer in package.json erhöhen.
//
// Der GitHub-Zugang kommt aus der Anmeldung, die Git auf diesem Rechner schon gespeichert hat;
// er wird nur an den Build weitergereicht und nirgends ausgegeben oder abgelegt.
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');

function githubToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  const answer = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    encoding: 'utf8',
  });
  const token = /^password=(.+)$/m.exec(answer)?.[1];
  if (!token) throw new Error('Kein gespeicherter GitHub-Zugang gefunden. Einmal mit Git bei GitHub anmelden oder GH_TOKEN setzen.');
  return token;
}

const run = (command, args, env = {}) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (result.status !== 0) process.exit(result.status || 1);
};

run('npm', ['run', 'build']);
run('npx', ['electron-builder', '--win', '--publish', 'always'], { GH_TOKEN: githubToken() });
