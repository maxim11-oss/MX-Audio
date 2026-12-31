import { useSyncExternalStore } from 'react';
import { store, stored, storedText, storeText } from './player/storage.js';
import { serial } from './serial.js';
import { afterFirstScreenIn } from './startGate.js';

// Eine Liste, die im Gerät liegt und mit dem Jellyfin-Konto abgeglichen wird (Angeheftetes in pins.js, Bibliothek in
// library.js). Der Vergleichsdienst am Server hält je Konto eine Liste samt Zeitstempel (Serverzeit).
//
// Regel: Eine eigene Änderung, die noch nicht oben ist (dirty), ersetzt die Liste am Server als Ganzes, deshalb setzt sich
// auch eine Löschung durch. Sonst gilt der neuere Stand vom Server. Vereinigt wird nur beim allerersten Abgleich eines
// Geräts, damit dort nichts verloren geht. Gibt es den Dienst nicht, bleibt alles auf diesem Gerät.
//
//   key          Schlüssel der Liste im Speicher; daneben key.sync { user, at, dirty, … }: Konto, zuletzt übernommener Stand,
//                eigene Änderung noch offen, und key.seeded: '1', sobald die Erstfüllung erledigt ist
//   load()       { available, user, list, updatedAt } vom Dienst; list null: Das Konto hat noch keine
//   save(list)   lädt hoch, liefert { available, user, updatedAt }
//   clean(list)  wirft Ungültiges heraus
//   seed()       optional: Einträge für die Erstfüllung; wirft, wenn sie gerade nicht zu holen sind (dann im nächsten Lauf)
const GAP_MS = 500; // zwischen einem Abgleich und dem nächsten, der schon wartet
const EDIT_MS = 800; // nach einer eigenen Änderung, damit mehrere zusammen hochgehen

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Die Liste des Servers, danach die Einträge, die nur dieses Gerät kennt
export function merge(remote, local) {
  const known = new Set(remote.map((e) => e.id));
  return [...remote, ...local.filter((e) => !known.has(e.id))];
}

export function createAccountList({ key, load, save, clean, seed }) {
  // Gelesen wird der Speicher (ein zweites Fenster kann ihn geändert haben), zerlegt nur ein neuer Text. Nimmt der Speicher
  // nichts an, gilt die Liste bis zum Neuladen.
  let text;
  let list = [];
  const listeners = new Set();
  function read() {
    const now = storedText(key);
    if (now !== text) {
      text = now;
      const value = stored(key, null);
      list = Array.isArray(value) ? clean(value) : [];
    }
    return list;
  }
  read();
  function put(next) {
    store(key, next);
    text = storedText(key);
    list = next;
    listeners.forEach((listener) => listener(next));
  }
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const state = () => stored(`${key}.sync`, null) || {};
  const note = (patch) => store(`${key}.sync`, { ...state(), ...patch });
  const seeded = () => !seed || storedText(`${key}.seeded`) === '1';
  const markSeeded = () => seed && storeText(`${key}.seeded`, '1');

  // Eine Änderung des Nutzers: merken, dass sie noch zum Konto muss
  let edited = () => {};
  function write(next) {
    note({ dirty: true });
    put(next);
    edited();
  }

  async function push(user) {
    const sent = read();
    const answer = await save(sent);
    if (!answer?.available) return;
    // Hat sich die Liste währenddessen weiter geändert, bleibt die Änderung offen und der nächste Lauf holt sie nach
    const dirty = !same(read(), sent);
    note({ user: answer.user || user, at: answer.updatedAt, dirty });
    if (dirty) sync();
  }

  async function run() {
    const remote = await load();
    if (!remote?.available) {
      if (seeded()) return;
      const extra = await seed();
      put(merge(read(), extra));
      markSeeded();
      return;
    }
    const { user, updatedAt: at } = remote;
    const before = state().user;
    if (before !== user) {
      // Ein anderes Konto als zuletzt: Die Liste auf dem Gerät gehört nicht hierher. Ganz ohne Konto ist es der erste
      // Abgleich dieses Geräts: Server und Gerät zusammenführen.
      const fill = seed && !remote.list && (before || !seeded()) ? await seed() : [];
      const mine = before ? fill : merge(read(), fill);
      const next = remote.list ? merge(remote.list, before ? [] : mine) : mine;
      const done = remote.list ? same(next, remote.list) : !next.length;
      // Beim ersten Abgleich gilt das Konto erst nach dem Hochladen als bekannt: Scheitert es, wird noch einmal vereinigt,
      // statt einen inzwischen neueren Stand vom Server zu ersetzen
      if (done || before) note({ user, at, dirty: !done });
      if (!same(next, read())) put(next);
      markSeeded();
      if (!done) await push(user);
      return;
    }
    const local = read();
    if (state().dirty || (!remote.list && local.length)) {
      await push(user);
    } else if (remote.list && at > (state().at || 0)) {
      note({ at, dirty: false });
      if (!same(remote.list, local)) put(remote.list);
    }
  }
  // Fehler (kein Netz, Dienst weg) bleiben still, der nächste Lauf versucht es wieder
  const sync = serial(() => run().catch(() => {}), GAP_MS);

  return {
    read,
    write,
    subscribe,
    use: () => useSyncExternalStore(subscribe, () => list),
    sync,
    state,
    note,
    seeded,
    // Stand des Servers, den dieses Gerät zuletzt übernommen hat
    at: () => Number(state().at) || 0,
    // Erster Abgleich ms nach dem ersten Bildschirm, danach kurz nach jeder eigenen Änderung. Liefert die Absage.
    start(ms, syncNow = sync) {
      let timer = null;
      edited = () => {
        clearTimeout(timer);
        timer = setTimeout(syncNow, EDIT_MS);
      };
      const stopFirst = afterFirstScreenIn(ms, syncNow);
      return () => {
        edited = () => {};
        clearTimeout(timer);
        stopFirst();
      };
    },
  };
}
