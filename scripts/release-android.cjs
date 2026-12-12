// Legt die Android-App ins Download-Repo auf Gitea (maxim/musikapp-releases, Vorabversion „android"): die APK,
// die Gitea Actions für diese Version gebaut hat, und android.json mit Version und versionCode. Die
// installierten Apps fragen android.json ab und bieten das Update an (web/src/native/update.js).
// Als Vorabversion stört sie die Updates der Desktop-Apps nicht.
// Aufruf: läuft am Ende von npm run release mit; allein: npm run release:android
const { execFileSync } = require('child_process');
const { SOURCE, TARGET, api, findRelease, putAsset, getAsset } = require('./gitea.cjs');
const { version } = require('../package.json');

const TAG = 'android';
const [major, minor, patch] = version.split('.').map(Number);
const code = major * 10000 + minor * 100 + patch; // wie in android/app/build.gradle

// Gitea Actions legt die signierte APK als Datei der internen Vorabversion "android-build" im Code-Repo ab
// (Musikapp-<Version>-<Stand>.apk, .github/workflows/android.yml). Wartet darauf, bricht aber sofort ab,
// wenn der Bau zu diesem Stand gescheitert ist.
async function findApk() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const name = `Musikapp-${version}-${commit.slice(0, 7)}.apk`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const release = await findRelease(SOURCE, 'android-build');
    const asset = (release?.assets || []).find((item) => item.name === name);
    if (asset) return getAsset(asset);
    // Läufe zu diesem Stand; ältere Gitea-Versionen kennen die Abfrage nicht, dann wird nur gewartet
    const runs = await api(`/repos/${SOURCE}/actions/runs?head_sha=${commit}&limit=20`).catch(() => null);
    // path sieht so aus: "android.yml@refs/heads/main"
    const run = (runs?.workflow_runs || []).find((item) => item.path?.split('@')[0].endsWith('android.yml'));
    if (run?.status === 'completed' && run.conclusion !== 'success') {
      throw new Error(`Der Bau „Android-App“ zu ${commit.slice(0, 7)} ist gescheitert (${run.conclusion}). Unter Actions nachsehen: ${run.html_url}`);
    }
    if (attempt === 0) console.log(`Warte auf die Android-App ${version} von Gitea Actions (Stand ${commit.slice(0, 7)}) …`);
    await new Promise((resolve) => setTimeout(resolve, 20 * 1000));
  }
  throw new Error(`Gitea Actions hat die Android-App zu Version ${version} (Stand ${commit.slice(0, 7)}) nicht rechtzeitig gebaut. Ist der Stand auf Gitea gepusht?`);
}

async function main() {
  const apk = await findApk();
  if (apk.readUInt32LE(0) !== 0x04034b50) throw new Error('Die geladene Datei ist keine APK.');

  let release = await findRelease(TARGET, TAG);
  release ??= await api(`/repos/${TARGET}/releases`, {
    method: 'POST',
    body: {
      tag_name: TAG,
      target_commitish: 'main',
      name: `Android-App ${version}`,
      prerelease: true,
      body: 'MX Audio fürs Handy. Musikapp.apk aufs Handy laden und öffnen; danach holt sich die App neue Versionen selbst.',
    },
  });
  // Erst die APK, zuletzt android.json: Eine App, die zwischendurch fragt, findet nie eine neue Version ohne Datei
  await putAsset(TARGET, release, 'Musikapp.apk', apk, 'application/vnd.android.package-archive');
  await putAsset(TARGET, release, 'android.json', Buffer.from(JSON.stringify({ version, code })), 'application/json');
  await api(`/repos/${TARGET}/releases/${release.id}`, { method: 'PATCH', body: { name: `Android-App ${version}` } });
  console.log(`Android-App ${version} liegt im Download-Repo (${TARGET}, Vorabversion „${TAG}“).`);
}

main().catch((err) => {
  console.error(`Android-App nicht veröffentlicht: ${err.message}`);
  process.exit(1);
});
