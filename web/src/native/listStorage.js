// Speicher der Titelliste (server/versions.js) am Handy: Cache Storage, denn localStorage ist für 3 bis 4 MB zu klein.
// Geschrieben wird im Leerlauf, und nur der neueste Stand.
import { idleLater } from '../saveLater.js';

const CACHE = 'mx-list-v1';
const KEY = 'https://cache.mx-audio.local/versions.json';

export function listStorage() {
  // Gibt es Cache Storage nicht, gilt die Liste wie ohne Speicher nur bis zum Beenden
  if (typeof caches === 'undefined') return undefined;
  let turn = 0; // zählt jedes save und drop: Nur der letzte Auftrag gilt
  let queue = Promise.resolve();
  const next = (job) => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };
  return {
    load: async () => (await (await caches.open(CACHE)).match(KEY))?.json() ?? null,
    async save(data) {
      const mine = ++turn;
      await new Promise((resolve) => idleLater(resolve));
      return next(async () => {
        if (mine === turn) await (await caches.open(CACHE)).put(KEY, new Response(JSON.stringify(data)));
      });
    },
    // Wartet nur auf einen Schreibvorgang, der schon läuft, und löscht danach
    drop() {
      turn++;
      return next(() => caches.delete(CACHE));
    },
  };
}
