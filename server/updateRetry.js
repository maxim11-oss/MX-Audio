// Updates am PC: verständliche Meldung statt der englischen von electron-updater und ein früherer neuer Versuch.
// Die Oberfläche setzt „Die Suche hat nicht geklappt: “ davor (Settings.jsx).
export function updateErrorText(err) {
  const text = `${err?.code || ''} ${err?.message || err || ''}`;
  const status = Number(err?.statusCode) || Number(/HttpError: (\d{3})/.exec(text)?.[1]) || 0;
  if (/ENOSPC/.test(text)) return 'Auf dem Laufwerk ist kein Platz mehr.';
  if (/EACCES|EPERM|EROFS/.test(text)) return 'Die App darf ihre Programmdatei nicht ersetzen.';
  if (/checksum mismatch|ERR_CHECKSUM/i.test(text)) return 'Der Download kam beschädigt an.';
  if (status === 401 || status === 403) return 'Der Update-Server lehnt die Anfrage gerade ab.';
  if (status === 404 || /ERR_UPDATER_(CHANNEL_FILE|LATEST_VERSION)_NOT_FOUND/.test(text)) return 'Auf dem Update-Server liegt gerade keine Version bereit.';
  if (status) return `Der Update-Server hat ein Problem (Fehler ${status}).`;
  if (/ERR_CERT|certificate/i.test(text)) return 'Die Verbindung zum Update-Server ist nicht sicher.';
  if (/net::ERR_|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|EPIPE|timed? ?out|socket hang up|aborted/i.test(text)) return 'Keine Verbindung zum Update-Server.';
  return text.trim().split('\n')[0].slice(0, 200) || 'Unbekannter Fehler';
}

// Nach einem Fehler nach 5, 15 und 60 Minuten neu versuchen; danach gilt wieder die Prüfung alle vier Stunden
const DELAYS = [5, 15, 60].map((minutes) => minutes * 60 * 1000);
export function createRetry(run, { delays = DELAYS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let failures = 0;
  let timer = null;
  return {
    // Der Updater meldet denselben Fehler manchmal doppelt: Solange ein Versuch aussteht, zählt nur der erste
    failed() {
      if (timer || failures >= delays.length) return;
      timer = setTimer(() => {
        timer = null;
        run();
      }, delays[failures++]);
      timer?.unref?.();
    },
    succeeded() {
      failures = 0;
      clearTimer(timer);
      timer = null;
    },
  };
}
