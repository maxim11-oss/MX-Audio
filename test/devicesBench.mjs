// Prüfstand für MX Connect ohne Browser (test/devicesFlow.test.js): Jedes Gerät bekommt eine eigene Fassung von
// web/src/devices.js mit eigenem window, Speicher und Player. Dazwischen steht der echte Dienst-Teil (social/devices.js).
// Netz und Dienst lassen sich je Gerät stören: gear.goOffline(), gear.lag, gear.sleep(), gear.stall(), bench.restart(). gear.skew stellt seine Uhr vor.
import { registerHooks } from 'node:module';
import { createDevices } from '../social/devices.js';

const gears = (globalThis.__mxGears = []);
const STUBS = {
  './api.js': (n) => `const g = globalThis.__mxGears[${n}]; export const api = g.api; export const isNative = g.native; export const friendly = (err, text) => err?.message || text;`,
  './toast.js': (n) => `export const notice = (text) => globalThis.__mxGears[${n}].notices.push(text);`,
  './tablet.js': () => 'export const isTablet = () => false;',
  './startGate.js': () => 'export const afterFirstScreen = async () => {};',
  './player/storage.js': (n) => `const s = globalThis.__mxGears[${n}].storage; export const storedText = (k) => s.get(k) ?? null; export const storeText = (k, v) => (s.set(k, v), true); export const forget = (k) => s.delete(k);`,
};
registerHooks({
  resolve(name, context, next) {
    const n = /devices\.js\?gear=(\d+)/.exec(context.parentURL || '')?.[1];
    return n && STUBS[name] ? { url: `data:text/javascript,${encodeURIComponent(STUBS[name](n))}#${n}`, shortCircuit: true } : next(name, context);
  },
  load(url, context, next) {
    const n = /devices\.js\?gear=(\d+)/.exec(url)?.[1];
    const loaded = next(url, context);
    return n ? { ...loaded, source: `const { window, document, navigator, Date } = globalThis.__mxGears[${n}];${loaded.source}` } : loaded;
  },
});

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Wartet, bis test() stimmt; wirft nach ms
export async function until(test, what, ms = 5000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Zeitüberschreitung: ${what}`);
    await sleep(10);
  }
}
const fail = (status, message) => Object.assign(new Error(message), { status });
export const song = (id, name = id) => ({ id, name, artist: 'Band', mainArtist: 'Band', album: 'Album', imageId: null, durationMs: 200_000 });

export function createBench() {
  const bench = {
    service: createDevices(),
    gears: [],
    // Der Dienst startet neu: Er kennt niemanden mehr, wartende Anfragen reißen ab. down: so lange ist er weg
    restart(down = 0) {
      bench.service = createDevices();
      bench.down = down > 0;
      if (down) setTimeout(() => (bench.down = false), down);
      bench.gears.forEach((gear) => gear.cut());
    },
    names: (self = null) => bench.service.list('u', self).map((device) => device.name),
    stop: () => bench.gears.forEach((gear) => (gear.stop(), gear.cut())),
  };
  bench.gear = async (name, { native = false, spotify = false, skew = 0 } = {}) => {
    const n = gears.length;
    const win = new EventTarget();
    const waits = new Set();
    const p = { queue: [], index: 0, playing: false, base: 0, at: Date.now(), volume: 1, blocked: false };
    const changed = () => win.dispatchEvent(new Event('app:player-state'));
    const position = () => p.base + (p.playing ? (Date.now() - p.at) / 1000 : 0);
    const set = (patch) => {
      Object.assign(p, { base: position(), at: Date.now() }, patch);
      changed();
    };
    const ran = [];
    win.musikapp = {
      playing: () => p.playing,
      toggle: () => (ran.push('toggle'), set({ playing: !p.playing })),
      next: () => (ran.push('next'), set({ index: p.index + 1, base: 0 })),
      previous: () => set({ base: 0 }),
      command: (what, arg) => {
        ran.push(what);
        if (what === 'setVolume') set({ volume: arg });
      },
      pauseHere: () => p.playing && set({ playing: false }),
      snapshot: () => (p.queue.length && !spotify ? { queue: p.queue, index: p.index, position: position(), playing: p.playing } : null),
      load: (data) => {
        ran.push('load');
        set({ queue: data.queue, index: data.index, base: data.position, playing: data.playing && !p.blocked });
        return true;
      },
      state: () => ({ track: p.queue[p.index] ? { ...p.queue[p.index] } : null, playing: p.playing, position: position(), duration: 200, volume: p.volume, shuffle: false, repeat: 'off', upcoming: p.queue.slice(p.index + 1), origin: null }),
    };
    const gear = (gears[n] = {
      name, native, window: win, notices: [], ran, player: p, calls: [], lag: 0, offline: false, skew, awake: Promise.resolve(),
      Date: class extends Date {
        static now = () => Date.now() + gear.skew;
      },
      storage: new Map([['musikapp.deviceName', name]]),
      document: Object.assign(new EventTarget(), { hidden: false }),
      navigator: { userAgent: '', onLine: true },
      play: (queue, index = 0) => set({ queue, index, base: 0, playing: true }),
      pause: () => set({ playing: false }),
      // Eingeschlafen (Deckel zu): Antworten bleiben liegen. Der Rückgabewert weckt es, für seine Uhr sind dann ms vergangen
      sleep() {
        let wake;
        gear.awake = new Promise((resolve) => (wake = resolve));
        return (ms) => {
          gear.skew += ms;
          wake();
        };
      },
      cut: () => [...waits].forEach((cut) => cut()),
      goOffline(on) {
        gear.offline = on;
        if (on) gear.cut();
        else win.dispatchEvent(new Event('online'));
      },
      // Die Verbindung stirbt still (Funkwechsel): Offene und neue Anfragen bekommen nie eine Antwort, auch nicht, wenn
      // das Netz wieder da ist; erst danach begonnene gehen durch
      stalled: false,
      line: 0,
      stall(on) {
        gear.stalled = on;
        gear.line += 1;
      },
      // Wie api.js: Ohne timeout wartet am Handy niemand auf das Ende
      api(path, options = {}) {
        const line = gear.line;
        const dead = gear.stalled;
        const answer = gear.ask(path, options).then((data) => (dead || line !== gear.line ? new Promise(() => {}) : data));
        if (!options.timeout) return answer;
        let timer;
        const late = new Promise((_, reject) => (timer = setTimeout(() => reject(fail(0, 'Der Server braucht zu lange für eine Antwort.')), options.timeout)));
        return Promise.race([answer, late]).finally(() => clearTimeout(timer));
      },
      async ask(path, { method = 'GET', body } = {}) {
        if (gear.stalled) return new Promise(() => {});
        const url = new URL(path, 'http://x');
        const [, , , id, action] = url.pathname.split('/');
        gear.calls.push(`${method} ${id ? `${id === gear.id ? 'ich' : 'andere'}${action ? `/${action}` : ''}` : 'liste'}${body?.name && action ? ` ${body.name}` : ''}`);
        const reach = () => {
          if (gear.offline) throw fail(0, 'Keine Verbindung zum Netzwerk.');
          if (bench.down) throw fail(502, 'Der Vergleichsdienst antwortet nicht.');
        };
        reach();
        await sleep(gear.lag);
        reach();
        const sent = body && JSON.parse(JSON.stringify(body));
        const { service } = bench;
        let answer = { ok: true };
        if (!id) answer = { devices: service.list('u', url.searchParams.get('self')) };
        else if (method === 'PUT') {
          if (!service.report('u', id, sent)) throw fail(409, 'Zu viele Geräte für dieses Konto.');
        } else if (action === 'cmd') {
          const done = service.push('u', id, sent);
          if (done === null) throw fail(400, 'Ungültige Anfrage.');
          if (!done) throw fail(404, 'Dieses Gerät ist nicht mehr erreichbar.');
        } else {
          let stop = () => {};
          const commands = await new Promise((resolve, reject) => {
            const cut = () => {
              waits.delete(cut);
              stop();
              reject(fail(502, 'Der Vergleichsdienst antwortet nicht.'));
            };
            waits.add(cut);
            service.wait('u', id, (fn) => (stop = fn), Number(url.searchParams.get('ack'))).then((list) => (waits.delete(cut), resolve(list)));
          });
          if (!commands) throw fail(404, 'Dieses Gerät ist nicht gemeldet.');
          answer = { commands };
        }
        await sleep(gear.lag);
        await gear.awake;
        return JSON.parse(JSON.stringify(answer));
      },
    });
    const m = await import(`../web/src/devices.js?gear=${n}`);
    Object.assign(gear, { m, id: m.deviceId });
    gear.stop = m.startDevices();
    bench.gears.push(gear);
    await until(() => gear.calls.some((call) => call.startsWith('GET ich/wait')), `${name} wartet auf Befehle`, 8000);
    return gear;
  };
  return bench;
}
