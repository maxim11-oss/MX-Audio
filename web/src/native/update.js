// Updates der Android-App: GitHub legt jede neue Version im Download-Repo unter der Vorabversion „android"
// ab, zusammen mit android.json ({ version, code }). Die App vergleicht code mit ihrer eigenen
// Versionsnummer (versionCode) und lädt bei Bedarf die neue APK (android/.../AppUpdatePlugin.java).
import { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';

const BASE = 'https://github.com/maxim11-oss/musikapp-releases/releases/download/android';
const AppUpdate = registerPlugin('AppUpdate');

// { current: { version, code }, latest: { version, code } | null, available }
export async function checkForUpdate() {
  const info = await App.getInfo();
  const current = { version: info.version, code: Number(info.build) || 0 };
  let latest = null;
  try {
    const res = await fetch(`${BASE}/android.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.version === 'string' && Number.isFinite(data?.code)) latest = { version: data.version, code: data.code };
    }
  } catch {
    // Ohne Netz oder ohne Veröffentlichung gibt es eben kein Update
  }
  return { current, latest, available: Boolean(latest && latest.code > current.code) };
}

// Lädt die neue Version; onFinished(ok) meldet, ob der Download geklappt hat (danach fragt Android selbst)
export async function installUpdate(latest, onFinished) {
  const handle = await AppUpdate.addListener('finished', ({ ok }) => {
    handle.remove();
    onFinished?.(ok);
  });
  try {
    await AppUpdate.install({ url: `${BASE}/Musikapp.apk`, version: `Version ${latest.version}` });
  } catch (err) {
    handle.remove();
    throw err;
  }
}
