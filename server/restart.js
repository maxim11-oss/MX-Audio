// Neustart nach einem Update unter Linux (AppImage).
//
// electron-updater startet die neue Version als Kind der alten und gibt ihr deren ganze Umgebung mit. Darin stehen
// Pfade in das Paket der alten Version, das beim Update gelöscht wird (AppRun setzt APPDIR und hängt PATH,
// LD_LIBRARY_PATH, XDG_DATA_DIRS und GSETTINGS_SCHEMA_DIR davor), und was Electron selbst geändert hat
// (XDG_CURRENT_DESKTOP, das Original steht in ORIGINAL_XDG_CURRENT_DESKTOP). Am 10.12. stürzte die so gestartete
// 0.10.1 nach einer Sekunde ab (SIGTRAP), vom Desktop gestartet lief sie. cleanRestartEnv macht daraus wieder die
// Umgebung eines normalen Starts. Der Absturz selbst kam von CHROME_DESKTOP, das Electron beim Start setzt: Erbt es
// ein neu gestartetes Electron 44, stirbt dessen Zygote sofort (nachgestellt 22.12., 18 von 18 Starts, ohne 0 von 6).
// APPIMAGE bleibt: Der Updater liest daraus, welche Datei er ersetzt.
const LISTS = ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR'];

export function cleanRestartEnv(env) {
  const out = { ...env };
  const appDir = env.APPDIR;
  if (appDir) {
    const inside = (value) => value === appDir || value.startsWith(`${appDir}/`);
    for (const key of LISTS) {
      if (out[key] === undefined) continue;
      // „./share/“ setzt AppRun relativ vor XDG_DATA_DIRS; es gehört nie zu einem normalen Start
      const kept = out[key].split(':').filter((part) => part && !inside(part) && part !== './share/');
      if (kept.length) out[key] = [...new Set(kept)].join(':');
      else delete out[key];
    }
    for (const [key, value] of Object.entries(out)) if (!LISTS.includes(key) && typeof value === 'string' && value.includes(appDir)) delete out[key];
    delete out.APPDIR;
  }
  if ('ORIGINAL_XDG_CURRENT_DESKTOP' in out) {
    const original = out.ORIGINAL_XDG_CURRENT_DESKTOP;
    if (original && original !== 'undefined') out.XDG_CURRENT_DESKTOP = original;
    else delete out.XDG_CURRENT_DESKTOP;
    delete out.ORIGINAL_XDG_CURRENT_DESKTOP;
  }
  delete out.CHROME_DESKTOP;
  return out;
}

// Die neue Version startet, während die alte noch Ausstehendes speichert und die Startsperre hält. Sie wartet dann
// kurz darauf, statt sich sofort zu beenden (sonst wäre nach dem Update gar keine App mehr offen).
export async function waitForLock(tryLock, { timeoutMs = 10000, stepMs = 250, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  for (let waited = 0; ; waited += stepMs) {
    if (tryLock()) return true;
    if (waited >= timeoutMs) return false;
    await wait(stepMs);
  }
}
