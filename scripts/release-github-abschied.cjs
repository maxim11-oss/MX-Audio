// Abschied von GitHub: Kopiert das fertige Release dieser Version von Gitea ins alte Download-Repo auf GitHub
// (maxim11-oss/musikapp-releases), Desktop-Release v<Version> und Vorabversion „android".
// Wozu: Apps bis 0.10.6 fragen nur GitHub nach Updates. Holen sie sich diese Version, kennen sie ab dann die
// Gitea-Adressen. Nur einmal nötig, für die erste Version mit den Gitea-Adressen; danach nicht mehr aufrufen.
// Läuft über die gh-Anmeldung dieses Rechners. Aufruf nach npm run release: npm run release:github-abschied
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOST, TARGET } = require('./gitea.cjs');
const { version } = require('../package.json');

const GITHUB = 'maxim11-oss/musikapp-releases';
const TAG = `v${version}`;
const DESKTOP = [`MX-Audio-Setup-${version}.exe`, `MX-Audio-Setup-${version}.exe.blockmap`, `MX-Audio-${version}.AppImage`, 'latest.yml', 'latest-linux.yml'];
const ANDROID = ['Musikapp.apk', 'android.json'];

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

// Aus dem öffentlichen Download-Repo auf Gitea, also genau das, was dort veröffentlicht ist
async function download(dir, tag, name) {
  const res = await fetch(`${HOST}/${TARGET}/releases/download/${tag}/${encodeURIComponent(name)}`);
  if (!res.ok) throw new Error(`${name} aus ${tag} gibt es auf Gitea nicht (${res.status}). Zuerst npm run release.`);
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-abschied-'));
  try {
    const desktop = [];
    for (const name of DESKTOP) desktop.push(await download(dir, TAG, name));
    const android = [];
    for (const name of ANDROID) android.push(await download(dir, 'android', name));
    const info = JSON.parse(fs.readFileSync(android[1], 'utf8'));
    if (info.version !== version) throw new Error(`android.json auf Gitea meldet ${info.version}, nicht ${version}.`);

    // Desktop: als Entwurf mit allen Dateien, dann freischalten (die Update-Dateien sind in derselben Liste,
    // ein Entwurf ist für die Apps aber unsichtbar)
    gh('release', 'create', TAG, '-R', GITHUB, '--draft', '--title', `MX Audio ${version}`, '--notes', `Diese Version holt ihre Updates künftig von ${HOST}/${TARGET}.`, ...desktop);
    gh('release', 'edit', TAG, '-R', GITHUB, '--draft=false', '--latest');
    // Android: erst die APK, zuletzt android.json
    gh('release', 'upload', 'android', '-R', GITHUB, '--clobber', android[0]);
    gh('release', 'upload', 'android', '-R', GITHUB, '--clobber', android[1]);
    gh('release', 'edit', 'android', '-R', GITHUB, '--title', `Android-App ${version}`);
    console.log(`MX Audio ${version} liegt jetzt auch auf GitHub (${GITHUB}). Die alten Apps holen sie sich von dort.`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`Abschied auf GitHub nicht veröffentlicht: ${err.message}`);
  process.exit(1);
});
