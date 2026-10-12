// Bis Version 0.4.0 hießen die gespeicherten Einstellungen noch nach dem Ultimate Hub (hub.theme, hub.volume …).
// Beim ersten Start danach ziehen sie unter den neuen Namen um; diese Datei muss vor allen anderen laden.
try {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith('hub.')) continue;
    const next = `musikapp.${key.slice(4)}`;
    if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key));
    localStorage.removeItem(key);
  }
} catch {
  // Ohne Speicher gibt es nichts umzuziehen
}
