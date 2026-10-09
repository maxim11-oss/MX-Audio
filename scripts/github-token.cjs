// Der GitHub-Zugang kommt aus der Anmeldung, die Git auf diesem Rechner schon gespeichert hat (oder aus
// GH_TOKEN); er wird nur an GitHub weitergereicht und nirgends ausgegeben oder abgelegt.
const { execFileSync } = require('child_process');

module.exports = function githubToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  const answer = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    encoding: 'utf8',
  });
  const token = /^password=(.+)$/m.exec(answer)?.[1];
  if (!token) throw new Error('Kein gespeicherter GitHub-Zugang gefunden. Einmal mit Git bei GitHub anmelden oder GH_TOKEN setzen.');
  return token;
};
