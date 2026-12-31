import fs from 'node:fs';

// Gemerkte Suchergebnisse in einer JSON-Datei: { Schlüssel: { at, [field]: Ergebnis } }, das älteste zuerst. Gelesen wird
// die Datei erst bei der ersten Suche, gespeichert gebündelt nach 2 s; mehr als limit Einträge bleiben nicht.
// keep(Ergebnis): so viele Millisekunden gilt es
export function createMemo(file, { field, limit, keep, now = Date.now }) {
  let known = null;
  let timer = null;
  const running = new Map();

  function entries() {
    if (known) return known;
    try {
      known = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))));
    } catch {
      // Noch nichts gesucht
      known = new Map();
    }
    return known;
  }
  function save() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const key of [...known.keys()].slice(0, Math.max(0, known.size - limit))) known.delete(key);
      try {
        fs.writeFileSync(file, JSON.stringify(Object.fromEntries(known)));
      } catch {
        // Dann wird nach dem nächsten Start neu gesucht
      }
    }, 2000);
    timer.unref?.();
  }

  const old = (key) => entries().get(key)?.[field];
  return {
    // Das letzte Ergebnis, auch ein abgelaufenes
    old,
    // Das gemerkte Ergebnis oder das von load(); wer dasselbe sucht, solange load läuft, wartet mit
    get(key, load) {
      const have = old(key);
      if (have && now() - entries().get(key).at < keep(have)) return Promise.resolve(have);
      if (running.has(key)) return running.get(key);
      const job = load()
        .then((found) => {
          known.delete(key);
          known.set(key, { at: now(), [field]: found });
          save();
          return found;
        })
        .finally(() => running.delete(key));
      running.set(key, job);
      return job;
    },
  };
}
