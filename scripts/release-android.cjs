// Legt die Android-App ins Download-Repo (maxim11-oss/musikapp-releases, Vorabversion „android"): die APK,
// die GitHub Actions für diese Version gebaut hat, und android.json mit Version und versionCode. Die
// installierten Apps fragen android.json ab und bieten das Update an (web/src/native/update.js).
// Als Vorabversion stört sie die Updates des Windows-Programms nicht.
// Aufruf: läuft am Ende von npm run release mit; allein: npm run release:android
const { execFileSync } = require('child_process');
const zlib = require('zlib');
const githubToken = require('./github-token.cjs');
const { version } = require('../package.json');

const SOURCE = 'maxim11-oss/MX-Audio';
const TARGET = 'maxim11-oss/musikapp-releases';
const TAG = 'android';
const [major, minor, patch] = version.split('.').map(Number);
const code = major * 10000 + minor * 100 + patch; // wie in android/app/build.gradle

const token = githubToken();
async function github(url, { method = 'GET', body, type, raw = false } = {}) {
  const res = await fetch(url.startsWith('https://') ? url : `https://api.github.com${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      // Auch das ZIP eines Artifacts verlangt diesen Accept-Wert; GitHub leitet dann zur Datei weiter
      Accept: 'application/vnd.github+json',
      ...(type ? { 'Content-Type': type } : body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body,
  });
  if (res.status === 404) return null;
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

// Wartet, bis GitHub Actions die App zu diesem Stand gebaut hat (ein Bau dauert gut drei Minuten)
async function findArtifact() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const name = `Musikapp-${version}-android`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await github(`/repos/${SOURCE}/actions/artifacts?name=${encodeURIComponent(name)}&per_page=50`);
    const found = (list?.artifacts || []).find((artifact) => !artifact.expired && artifact.workflow_run?.head_sha === commit);
    if (found) return found;
    if (attempt === 0) console.log(`Warte auf die Android-App ${version} von GitHub Actions (Stand ${commit.slice(0, 7)}) …`);
    await new Promise((resolve) => setTimeout(resolve, 30 * 1000));
  }
  throw new Error(
    `GitHub hat die Android-App zu Version ${version} (Stand ${commit.slice(0, 7)}) nicht gebaut. ` +
      'Ist der Stand auf GitHub? Unter Actions → „Android-App" nachsehen, dann: npm run release:android'
  );
}

// Seit dem 29.11.2026 legt GitHub Actions die signierte APK als Datei der internen Vorabversion "android-build"
// im Code-Repo ab (Musikapp-<Version>-<Stand>.apk); der Speicher für Artifacts war voll. Wartet darauf, bricht aber
// sofort ab, wenn der Bau zu diesem Stand gescheitert ist. Ältere Stände ohne diese Datei: über das Artifact.
async function findApk() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const name = `Musikapp-${version}-${commit.slice(0, 7)}.apk`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const release = await github(`/repos/${SOURCE}/releases/tags/android-build`);
    const asset = (release?.assets || []).find((item) => item.name === name);
    if (asset) {
      const res = await fetch(asset.url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/octet-stream' } });
      if (!res.ok) throw new Error(`GitHub meldet Fehler ${res.status} beim Laden von ${name}`);
      return Buffer.from(await res.arrayBuffer());
    }
    const runs = await github(`/repos/${SOURCE}/actions/runs?head_sha=${commit}&per_page=20`);
    const run = (runs?.workflow_runs || []).find((item) => item.name === 'Android-App');
    if (run?.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error(`Der Bau „Android-App“ zu ${commit.slice(0, 7)} ist gescheitert (${run.conclusion}). Unter Actions nachsehen: ${run.html_url}`);
      // Grün, aber ohne interne Datei: ein älterer Ablauf, der nur das Artifact kannte
      const artifact = await findArtifact();
      return unzipSingle(await github(artifact.archive_download_url, { raw: true }));
    }
    if (attempt === 0) console.log(`Warte auf die Android-App ${version} von GitHub Actions (Stand ${commit.slice(0, 7)}) …`);
    await new Promise((resolve) => setTimeout(resolve, 20 * 1000));
  }
  throw new Error(`GitHub hat die Android-App zu Version ${version} (Stand ${commit.slice(0, 7)}) nicht rechtzeitig gebaut.`);
}

async function main() {
  const apk = await findApk();
  if (apk.readUInt32LE(0) !== 0x04034b50) throw new Error('Im Artifact steckt keine APK.');

  let release = await github(`/repos/${TARGET}/releases/tags/${TAG}`);
  if (!release) {
    release = await github(`/repos/${TARGET}/releases`, {
      method: 'POST',
      body: {
        tag_name: TAG,
        name: `Android-App ${version}`,
        prerelease: true,
        body: 'MX Audio fürs Handy. Musikapp.apk aufs Handy laden und öffnen; danach holt sich die App neue Versionen selbst.',
      },
    });
  }
  const files = [
    ['Musikapp.apk', apk, 'application/vnd.android.package-archive'],
    ['android.json', Buffer.from(JSON.stringify({ version, code })), 'application/json'],
  ];
  // Erst die APK, zuletzt android.json: Eine App, die zwischendurch fragt, findet nie eine neue Version ohne Datei
  for (const [name, data, type] of files) {
    for (const asset of release.assets || []) {
      if (asset.name === name) await github(`/repos/${TARGET}/releases/assets/${asset.id}`, { method: 'DELETE' });
    }
    await github(`https://uploads.github.com/repos/${TARGET}/releases/${release.id}/assets?name=${name}`, { method: 'POST', body: data, type });
  }
  await github(`/repos/${TARGET}/releases/${release.id}`, { method: 'PATCH', body: { name: `Android-App ${version}` } });
  console.log(`Android-App ${version} liegt im Download-Repo (${TARGET}, Vorabversion „${TAG}“).`);
}

main().catch((err) => {
  console.error(`Android-App nicht veröffentlicht: ${err.message}`);
  process.exit(1);
});
