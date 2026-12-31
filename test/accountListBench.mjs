// Prüfstand für die Listen am Konto (Angeheftetes, Bibliothek) ohne Browser: Jedes Gerät bekommt eine eigene Fassung von
// web/src/pins.js und library.js mit eigenem window, document und Speicher. Dazwischen steht ein nachgebauter Dienst, der
// je Konto die Liste samt Zeitstempel hält wie social/. Die Zeit läuft nur, wenn der Test sie weiterstellt (wait).
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers/promises';

const gears = (globalThis.__konto = []);
const STUBS = {
  'api.js': (n) => `const g = globalThis.__konto[${n}]; export const api = (path, options) => g.api(path, options); export const jf = (path) => g.api('/jf/' + path);`,
  'startGate.js': () => 'export const afterFirstScreenIn = (ms, fn) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); };',
};
const gearOf = (url) => /\?konto=(\d+)/.exec(url || '')?.[1];
registerHooks({
  resolve(name, context, next) {
    const n = gearOf(context.parentURL);
    if (!n || !name.startsWith('.')) return next(name, context);
    const stub = STUBS[name.split('/').at(-1)];
    if (stub) return { url: `data:text/javascript,${encodeURIComponent(stub(n))}#${n}`, shortCircuit: true };
    const found = next(name, context);
    return { ...found, url: `${found.url.split('?')[0]}?konto=${n}` };
  },
  load(url, context, next) {
    const n = gearOf(url);
    const loaded = next(url, context);
    return n ? { ...loaded, source: `const { window, document, localStorage } = globalThis.__konto[${n}];${loaded.source}` } : loaded;
  },
});

// Alles Angestoßene zu Ende laufen lassen, ohne dass Zeit vergeht
export const settle = async () => {
  for (let i = 0; i < 30; i++) await setImmediate();
};

export function createBench(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  let stamp = 1000;
  const accounts = {};
  const bench = {
    // known: Der Dienst ist eingerichtet; live: er kennt die Warteanfrage; folders: er speichert Ordner
    known: true, live: true, folders: true,
    playlists: [], // was Jellyfin an eigenen Playlists nennt (Erstfüllung der Bibliothek)
    inbox: [], // vom Server angelegte Playlists, die noch keiner abgeholt hat
    // Stand eines Kontos am Dienst: { pins, pinsAt, library, libraryAt }; pins und library sind null, solange es keine gibt
    account: (user = 'u1') => (accounts[user] ||= { pins: null, pinsAt: 0, library: null, libraryAt: 0 }),
    async wait(ms) {
      // In Schritten, damit Antworten zwischen zwei Zeitgebern ankommen
      for (let left = ms; left > 0; left -= 100) {
        t.mock.timers.tick(Math.min(100, left));
        await settle();
      }
    },
  };
  const waiting = new Set();
  const put = (user, name, list) => {
    const account = bench.account(user);
    account[name] = JSON.parse(JSON.stringify(list));
    account[`${name}At`] = ++stamp;
    for (const check of [...waiting]) check();
    return account[`${name}At`];
  };
  // Ein anderes Gerät desselben Kontos hat die Liste geändert
  bench.elsewhere = (name, list, user = 'u1') => put(user, name, list);

  async function start(gear) {
    const n = gears.length;
    const storage = gear.storage;
    const run = {
      window: new EventTarget(),
      document: Object.assign(new EventTarget(), { visibilityState: 'visible', hidden: false }),
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => run === gear.run && storage.set(key, String(value)),
        removeItem: (key) => run === gear.run && storage.delete(key),
      },
      async api(path, { method = 'GET', body } = {}) {
        // Ausgeschaltet: Diese Fassung der App gibt es nicht mehr, ihre Anfragen kommen nie zurück
        if (run !== gear.run) return new Promise(() => {});
        const url = new URL(path, 'http://x');
        const sent = body && JSON.parse(JSON.stringify(body));
        const call = `${method} ${url.pathname}`;
        gear.calls.push(call);
        // gate: hält eine Anfrage fest, bis der Test sie freigibt
        if (gear.gate?.call === call) await gear.gate.promise;
        if (path === '/jf/Items') return { Items: bench.playlists.map((id) => ({ Id: id, DateCreated: '2026-01-01T00:00:00Z' })) };
        if (url.pathname === '/music/library-inbox') return { ids: bench.inbox.splice(0) };
        if (url.pathname === '/music/social/shares') return { incoming: [] };
        // offline: gar kein Netz; broken: nur diese Anfragen scheitern, etwa 'PUT /pins'
        if (gear.offline || gear.broken === call) throw new Error('Keine Verbindung');
        if (!bench.known) return { available: false };
        const user = gear.user;
        const account = bench.account(user);
        if (url.pathname === '/pins/wait') {
          if (!bench.live) return { available: false };
          const changed = () => Number(url.searchParams.get('pins')) !== account.pinsAt || Number(url.searchParams.get('library')) !== account.libraryAt;
          return new Promise((resolve) => {
            const check = (over) => {
              if (!over && !changed()) return;
              waiting.delete(check);
              clearTimeout(timer);
              resolve({ available: true, changed: changed() });
            };
            const timer = setTimeout(() => check(true), 25000);
            waiting.add(check);
            check();
          });
        }
        const name = url.pathname.slice(1);
        const answer = { available: true, user, ...(name === 'library' && bench.folders && { folders: true }) };
        if (method === 'PUT') return { ...answer, updatedAt: put(user, name, sent[name === 'pins' ? 'pins' : 'items']) };
        return { ...answer, [name]: structuredClone(account[name]), updatedAt: account[`${name}At`] };
      },
    };
    gears.push(run);
    gear.run = run;
    gear.window = run.window;
    gear.pins = await import(`../web/src/pins.js?konto=${n}`);
    gear.library = await import(`../web/src/library.js?konto=${n}`);
    return gear;
  }

  // Ein Gerät mit eigenem Speicher. storage: was schon darin liegt
  bench.gear = (user = 'u1', storage = {}) => {
    const gear = {
      user, offline: false, broken: null, gate: null, calls: [], storage: new Map(Object.entries(storage)),
      // App beenden und neu starten: Der Speicher bleibt, laufende Anfragen sind verloren
      restart: () => start(gear),
      // Beide Listen einmal abgleichen
      sync: async () => {
        gear.pins.syncPins();
        gear.library.syncLibrary();
        await settle();
      },
      // Hält die Anfrage call fest; der Rückgabewert lässt sie durch
      hold(call) {
        const { promise, resolve } = Promise.withResolvers();
        gear.gate = { call, promise };
        return () => {
          gear.gate = null;
          resolve();
        };
      },
      // Wie oft die Anfrage seit dem letzten calls = [] hinausging
      count: (call) => gear.calls.filter((entry) => entry === call).length,
      // Die App geht nach hinten oder kommt nach vorn; dabei meldet Android focus und visibilitychange
      show(visible) {
        run().document.visibilityState = visible ? 'visible' : 'hidden';
        run().document.hidden = !visible;
        run().document.dispatchEvent(new Event('visibilitychange'));
        if (visible) run().window.dispatchEvent(new Event('focus'));
      },
      pinIds: () => gear.pins.readPins().map((entry) => entry.id),
      libraryIds: () => gear.library.readLibrary().map((entry) => entry.id),
    };
    const run = () => gear.run;
    return start(gear);
  };
  return bench;
}
