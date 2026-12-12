// Legt die Linux-App (AppImage und latest-linux.yml) zum vorhandenen Release derselben Version ins
// Download-Repo auf Gitea. Unter Linux wird dafür hier gebaut, sonst kommt sie aus Gitea Actions (linux.yml).
// Installierte Linux-Apps holen sich ihre Updates darüber.
// Aufruf: läuft unter Windows am Ende von npm run release mit (unter Linux legt release-desktop.cjs die
// Linux-App gleich dazu); allein, etwa zum Nachreichen: npm run release:linux
const { execFileSync, execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { SOURCE, TARGET, api, findRelease, putAsset } = require('./gitea.cjs');
const { version } = require('../package.json');

const root = path.join(__dirname, '..');
const TAG = `v${version}`;
const APP = `MX-Audio-${version}.AppImage`;
const INFO = 'latest-linux.yml';

// Die einzige Datei aus dem ZIP eines Artifacts
function unzipSingle(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('Das Artifact ist kein gültiges ZIP.');
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const size = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + size);
  return method === 0 ? data : zlib.inflateRawSync(data);
}

// Wartet, bis Gitea Actions die Datei zu diesem Stand gebaut hat
async function fromActions(name, commit) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await api(`/repos/${SOURCE}/actions/artifacts?name=${encodeURIComponent(name)}`);
    const found = (list?.artifacts || []).find((artifact) => !artifact.expired && artifact.workflow_run?.head_sha === commit);
    if (found) return unzipSingle(await api(`/repos/${SOURCE}/actions/artifacts/${found.id}/zip`, { raw: true }));
    if (attempt === 0) console.log(`Warte auf ${name} von Gitea Actions (Stand ${commit.slice(0, 7)}) …`);
    await new Promise((resolve) => setTimeout(resolve, 30 * 1000));
  }
  throw new Error(`Gitea Actions hat ${name} nicht gebaut. Unter Actions → „Linux-App" nachsehen, dann: npm run release:linux`);
}

async function build() {
  if (process.platform === 'linux') {
    if (!fs.existsSync(path.join(root, 'dist', APP))) execSync('npm run dist:linux', { cwd: root, stdio: 'inherit' });
    return [fs.readFileSync(path.join(root, 'dist', APP)), fs.readFileSync(path.join(root, 'dist', INFO))];
  }
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return [await fromActions(`Musikapp-${version}-linux-appimage`, commit), await fromActions(`Musikapp-${version}-linux-info`, commit)];
}

async function main() {
  // Nur zu einem vorhandenen Release: Ein neues ohne Windows-Installer brächte die Windows-Updates durcheinander
  const release = await findRelease(TARGET, TAG);
  if (!release) throw new Error(`Im Download-Repo gibt es kein Release ${TAG}. Zuerst: npm run release`);

  const [app, info] = await build();
  const sha512 = crypto.createHash('sha512').update(app).digest('base64');
  if (!info.toString().includes(`path: ${APP}`) || !info.toString().includes(sha512)) throw new Error(`${INFO} passt nicht zu ${APP}.`);

  // Erst das AppImage, zuletzt die Update-Datei: Eine App, die zwischendurch fragt, findet nie eine Version ohne Datei
  await putAsset(TARGET, release, APP, app);
  await putAsset(TARGET, release, INFO, info, 'text/yaml');
  console.log(`Linux-App ${version} liegt im Download-Repo (${TARGET}, Release ${TAG}).`);
}

main().catch((err) => {
  console.error(`Linux-App nicht veröffentlicht: ${err.message}`);
  process.exit(1);
});
