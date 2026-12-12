// Legt die Desktop-Dateien aus dist/ als Release v<Version> ins Download-Repo auf Gitea: Windows-Installer
// (mit .blockmap und latest.yml) und, wenn gebaut, die Linux-App (AppImage und latest-linux.yml).
// Das Release entsteht als Entwurf und wird erst freigeschaltet, wenn alle Dateien da sind: Die Apps fragen
// .../releases/download/latest/latest.yml ab, und Entwürfe zählen dort nicht. So findet keine App eine neue
// Version ohne Datei.
// Aufruf: läuft in npm run release mit; allein: node scripts/release-desktop.cjs
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { TARGET, HOST, api, findRelease, putAsset } = require('./gitea.cjs');
const { version } = require('../package.json');

const dist = path.join(__dirname, '..', 'dist');
const TAG = `v${version}`;
const WIN = `MX-Audio-Setup-${version}.exe`;
const LINUX = `MX-Audio-${version}.AppImage`;

const read = (name) => (fs.existsSync(path.join(dist, name)) ? fs.readFileSync(path.join(dist, name)) : null);

// Die Update-Datei muss genau diese Datei mit genau dieser Prüfsumme nennen, sonst lehnt die App das Update ab
function checkInfo(infoName, appName, app) {
  const info = read(infoName);
  if (!info) throw new Error(`${infoName} fehlt in dist/.`);
  const sha512 = crypto.createHash('sha512').update(app).digest('base64');
  if (!info.toString().includes(`path: ${appName}`) || !info.toString().includes(sha512)) throw new Error(`${infoName} passt nicht zu ${appName}.`);
  return info;
}

async function main() {
  const exe = read(WIN);
  // Ein Release ohne Windows-Installer fänden die Windows-Apps als neueste Version ohne Datei
  if (!exe) throw new Error(`${WIN} fehlt in dist/. Zuerst den Windows-Installer bauen.`);
  const blockmap = read(`${WIN}.blockmap`);
  if (!blockmap) throw new Error(`${WIN}.blockmap fehlt in dist/.`);
  const files = [
    [WIN, exe],
    [`${WIN}.blockmap`, blockmap],
  ];
  const appImage = read(LINUX);
  if (appImage) files.push([LINUX, appImage]);
  // Die Update-Dateien zuletzt
  files.push(['latest.yml', checkInfo('latest.yml', WIN, exe), 'text/yaml']);
  if (appImage) files.push(['latest-linux.yml', checkInfo('latest-linux.yml', LINUX, appImage), 'text/yaml']);

  let release = await findRelease(TARGET, TAG);
  if (release && !release.draft) throw new Error(`Release ${TAG} ist schon veröffentlicht. Nur die Linux-App nachreichen: npm run release:linux`);
  release ??= await api(`/repos/${TARGET}/releases`, {
    method: 'POST',
    body: { tag_name: TAG, target_commitish: 'main', name: `MX Audio ${version}`, draft: true, prerelease: false, body: '' },
  });
  for (const [name, data, type] of files) {
    console.log(`Lade ${name} hoch (${(data.length / 1e6).toFixed(1)} MB) …`);
    await putAsset(TARGET, release, name, data, type);
  }
  await api(`/repos/${TARGET}/releases/${release.id}`, { method: 'PATCH', body: { draft: false } });
  console.log(`MX Audio ${version} liegt im Download-Repo: ${HOST}/${TARGET}/releases/tag/${TAG}`);
  if (!appImage) console.log('Ohne Linux-App veröffentlicht. Nachreichen: npm run release:linux');
}

main().catch((err) => {
  console.error(`Desktop-Apps nicht veröffentlicht: ${err.message}`);
  process.exit(1);
});
