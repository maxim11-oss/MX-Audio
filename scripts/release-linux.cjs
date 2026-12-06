// Legt die Linux-App (AppImage und latest-linux.yml) zum vorhandenen Release derselben Version ins
// Download-Repo. Unter Linux wird dafür hier gebaut, sonst kommt sie aus GitHub Actions (linux.yml).
// Installierte Linux-Apps holen sich ihre Updates darüber.
// Aufruf: läuft am Ende von npm run release mit; allein: npm run release:linux
const { execFileSync, execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const githubToken = require('./github-token.cjs');
const { version } = require('../package.json');

const root = path.join(__dirname, '..');
const SOURCE = 'maxim11-oss/MX-Audio';
const TARGET = 'maxim11-oss/musikapp-releases';
const TAG = `v${version}`;
const APP = `MX-Audio-${version}.AppImage`;
const INFO = 'latest-linux.yml';

const token = githubToken();
async function github(url, { method = 'GET', body, type, raw = false } = {}) {
  const res = await fetch(url.startsWith('https://') ? url : `https://api.github.com${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      ...(type ? { 'Content-Type': type } : {}),
    },
    body,
  });
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`GitHub meldet Fehler ${res.status} bei ${method} ${url}: ${(await res.text()).slice(0, 200)}`);
  if (raw) return Buffer.from(await res.arrayBuffer());
  return res.status === 204 ? null : res.json();
}

// Die einzige Datei aus dem ZIP, das GitHub für ein Artifact liefert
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

// Wartet, bis GitHub Actions die Datei zu diesem Stand gebaut hat
async function fromActions(name, commit) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await github(`/repos/${SOURCE}/actions/artifacts?name=${encodeURIComponent(name)}&per_page=50`);
    const found = (list?.artifacts || []).find((artifact) => !artifact.expired && artifact.workflow_run?.head_sha === commit);
    if (found) return unzipSingle(await github(found.archive_download_url, { raw: true }));
    if (attempt === 0) console.log(`Warte auf ${name} von GitHub Actions (Stand ${commit.slice(0, 7)}) …`);
    await new Promise((resolve) => setTimeout(resolve, 30 * 1000));
  }
  throw new Error(`GitHub hat ${name} nicht gebaut. Unter Actions → „Linux-App" nachsehen, dann: npm run release:linux`);
}

async function build() {
  if (process.platform === 'linux') {
    execSync('npm run dist:linux', { cwd: root, stdio: 'inherit' });
    return [fs.readFileSync(path.join(root, 'dist', APP)), fs.readFileSync(path.join(root, 'dist', INFO))];
  }
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return [await fromActions(`Musikapp-${version}-linux-appimage`, commit), await fromActions(`Musikapp-${version}-linux-info`, commit)];
}

async function main() {
  // Nur zu einem vorhandenen Release: Ein neues ohne Windows-Installer brächte die Windows-Updates durcheinander
  const release = await github(`/repos/${TARGET}/releases/tags/${TAG}`);
  if (!release) throw new Error(`Im Download-Repo gibt es kein Release ${TAG}. Zuerst unter Windows: npm run release`);

  const [app, info] = await build();
  const sha512 = crypto.createHash('sha512').update(app).digest('base64');
  if (!info.toString().includes(`path: ${APP}`) || !info.toString().includes(sha512)) throw new Error(`${INFO} passt nicht zu ${APP}.`);

  // Erst das AppImage, zuletzt die Update-Datei: Eine App, die zwischendurch fragt, findet nie eine Version ohne Datei
  for (const [name, data, type] of [
    [APP, app, 'application/octet-stream'],
    [INFO, info, 'text/yaml'],
  ]) {
    for (const asset of release.assets || []) {
      if (asset.name === name) await github(`/repos/${TARGET}/releases/assets/${asset.id}`, { method: 'DELETE' });
    }
    await github(`https://uploads.github.com/repos/${TARGET}/releases/${release.id}/assets?name=${name}`, { method: 'POST', body: data, type });
  }
  console.log(`Linux-App ${version} liegt im Download-Repo (${TARGET}, Release ${TAG}).`);
}

main().catch((err) => {
  console.error(`Linux-App nicht veröffentlicht: ${err.message}`);
  process.exit(1);
});
