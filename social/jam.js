// Jam (wie bei Spotify): gemeinsam hören. Ein Konto startet eine Jam, Freunde treten bei. Alle dürfen Titel wünschen;
// der Gastgeber nimmt sie in seine Warteschlange (taken) und meldet, was er gerade spielt (now). Die Gäste hören auf
// ihrem eigenen Gerät synchron mit (web/src/jam.js). Alles steht nur im Arbeitsspeicher: Nach einem Neustart des
// Dienstes öffnet die App des Gastgebers die Jam unter derselben Kennung wieder (reopen), die Gäste treten neu bei.
import crypto from 'node:crypto';
import { fail, notFound } from './store.js';

const MAX_MEMBERS = 12;
const MAX_QUEUE = 50;
// Meldet sich der Gastgeber so lange nicht (weder now noch wait), ist die Jam vorbei
const HOST_GONE = 3 * 60_000;
// Ein Gast, der so lange nicht mehr wartet, gilt als gegangen
const GUEST_GONE = 3 * 60_000;
const TRACK_ID = /^[0-9a-f]{32}$/;
const JAM_ID = /^[0-9a-f]{16}$/;
const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/;
// So lange bleibt gemerkt, dass der Gastgeber eine Jam selbst beendet hat (dann öffnet sie kein anderes Gerät wieder)
const ENDED_KEPT = 10 * 60_000;
// Ab so viel Abstand zur erwarteten Stelle gilt eine Meldung als Sprung (ms)
const JUMP = 750;

const text = (value, max = 200) => String(value ?? '').slice(0, max);

function cleanTrack(track) {
  if (!track || typeof track !== 'object' || typeof track.id !== 'string' || !TRACK_ID.test(track.id)) return null;
  return {
    id: track.id,
    name: text(track.name, 200),
    artist: text(track.artist, 200),
    imageId: typeof track.imageId === 'string' && TRACK_ID.test(track.imageId) ? track.imageId : null,
    durationMs: Number.isFinite(track.durationMs) ? Math.max(0, Math.min(track.durationMs, 6 * 60 * 60_000)) : 0,
  };
}

function cleanNow(now, at) {
  if (!now || typeof now !== 'object') return null;
  const track = cleanTrack(now.track);
  if (!track) return null;
  // next: der folgende Titel des Gastgebers, damit die Gäste ohne Lücke weiterspielen
  return { track, next: cleanTrack(now.next), positionMs: Number.isFinite(now.positionMs) ? Math.max(0, Math.min(now.positionMs, track.durationMs || 6 * 60 * 60_000)) : 0, playing: now.playing === true, at };
}

// Lohnt es, die Gäste zu wecken? Anderer Titel, Pause/Weiter oder ein Sprung neben die erwartete Stelle
export function nowChanged(old, next) {
  if (!old && !next) return false;
  if (!old || !next || old.track.id !== next.track.id || old.playing !== next.playing) return true;
  if ((old.next?.id || null) !== (next.next?.id || null)) return true;
  const expected = old.positionMs + (old.playing ? next.at - old.at : 0);
  return Math.abs(expected - next.positionMs) > JUMP;
}

// friends: { isFriends(a, b), nameNow(wer schaut, Kennung, Ersatz) } aus friends.js; holdMs: so lange wartet eine Anfrage auf Neues
export function createJam({ friends, holdMs = 25_000, now = Date.now } = {}) {
  const jams = new Map(); // id → Jam
  const memberOf = new Map(); // Konto → Jam-Kennung (als Gastgeber oder Gast)
  const endedByHost = new Map(); // Jam-Kennung → Zeitpunkt

  const deviceOf = (body) => (typeof body?.device === 'string' && DEVICE_ID.test(body.device) ? body.device : null);
  const person = (me) => ({ id: me.id, name: text(me.name, 80) });
  // Freunde stehen mit ihrem Anzeigenamen da, andere Gäste mit dem Kontonamen
  const seenBy = (me, { id, name }) => ({ id, name: friends.nameNow?.(me.id, id, name) ?? name });

  function bump(jam) {
    jam.version += 1;
    const waiting = [...jam.waiters];
    jam.waiters.clear();
    waiting.forEach((finish) => finish());
  }

  function end(jam) {
    jam.ended = true;
    jams.delete(jam.id);
    for (const id of [jam.host.id, ...jam.members.keys()]) if (memberOf.get(id) === jam.id) memberOf.delete(id);
    bump(jam);
  }

  // Verwaiste Jams und gegangene Gäste aufräumen
  function sweep() {
    const t = now();
    for (const [id, at] of endedByHost) if (t - at > ENDED_KEPT) endedByHost.delete(id);
    for (const jam of [...jams.values()]) {
      if (t - jam.hostSeen > HOST_GONE) {
        end(jam);
        continue;
      }
      let changed = false;
      for (const [id, guest] of jam.members) {
        if (t - guest.seen > GUEST_GONE) {
          jam.members.delete(id);
          if (memberOf.get(id) === jam.id) memberOf.delete(id);
          changed = true;
        }
      }
      if (changed) bump(jam);
    }
  }

  function view(jam, me) {
    return {
      id: jam.id,
      host: seenBy(me, jam.host),
      isHost: jam.host.id === me.id,
      self: me.id,
      members: [...jam.members.values()].map((guest) => seenBy(me, guest)),
      queue: jam.queue.map(({ key, track, by }) => ({ key, track, by: seenBy(me, by) })),
      now: jam.now,
      version: jam.version,
      ended: Boolean(jam.ended),
      // Das Gerät des Gastgebers, das die Wiedergabe meldet (null: noch keins). Nur für seine eigenen Geräte
      ...(jam.host.id === me.id && { device: jam.device }),
      // Dieser Dienst öffnet eine verlorene Jam unter derselben Kennung wieder
      resumable: true,
      // Uhr des Dienstes: Die Apps rechnen damit die Stelle aus now.at aus, auch wenn ihre eigene Uhr abweicht
      serverTime: now(),
    };
  }

  function mineOf(me) {
    sweep();
    const id = memberOf.get(me.id);
    return id ? jams.get(id) || null : null;
  }

  function touch(jam, me) {
    if (jam.host.id === me.id) jam.hostSeen = now();
    else if (jam.members.has(me.id)) jam.members.get(me.id).seen = now();
  }

  function own(me, id) {
    if (typeof id !== 'string' || !JAM_ID.test(id)) throw notFound();
    const jam = mineOf(me);
    if (!jam || jam.id !== id) throw notFound();
    touch(jam, me);
    return jam;
  }

  // Eigene Jam und die offenen Jams der Freunde (zum Beitreten)
  function overview(me) {
    const jam = mineOf(me);
    const open = [...jams.values()]
      .filter((other) => other !== jam && friends.isFriends(me.id, other.host.id))
      .map((other) => ({ id: other.id, host: seenBy(me, other.host), members: other.members.size, now: other.now ? { track: other.now.track, playing: other.now.playing } : null }));
    return { jam: jam ? view(jam, me) : null, open };
  }

  function leaveCurrent(me) {
    const jam = mineOf(me);
    if (!jam) return;
    if (jam.host.id === me.id) {
      endedByHost.set(jam.id, now());
      end(jam);
    } else {
      jam.members.delete(me.id);
      memberOf.delete(me.id);
      bump(jam);
    }
  }

  function open(me, id, version) {
    const jam = { id, host: person(me), device: null, members: new Map(), queue: [], now: null, version, hostSeen: now(), waiters: new Set(), ended: false };
    jams.set(jam.id, jam);
    memberOf.set(me.id, jam.id);
    return jam;
  }

  function start(me) {
    const current = mineOf(me);
    if (current?.host.id === me.id) {
      touch(current, me);
      return { jam: view(current, me) };
    }
    leaveCurrent(me);
    return { jam: view(open(me, crypto.randomBytes(8).toString('hex'), 1), me) };
  }

  // Der Dienst kennt die Jam nicht mehr (Neustart, Gastgeber lange offline): Der Gastgeber öffnet sie unter derselben
  // Kennung wieder, damit die Gäste zurückfinden. Nicht, wenn er sie selbst beendet hat oder inzwischen woanders dabei ist.
  // Die Version zählt ab der Uhrzeit weiter, damit sie über jeder früheren liegt.
  function reopen(me, id) {
    if (typeof id !== 'string' || !JAM_ID.test(id)) throw notFound();
    const current = mineOf(me);
    if (current?.id === id) return own(me, id);
    if (current || jams.has(id) || endedByHost.has(id)) throw notFound();
    return open(me, id, now());
  }

  function join(me, id) {
    sweep();
    if (typeof id !== 'string' || !JAM_ID.test(id)) throw notFound();
    const jam = jams.get(id);
    // Nur Freunde des Gastgebers sehen und betreten seine Jam
    if (!jam || !friends.isFriends(me.id, jam.host.id)) throw notFound();
    if (memberOf.get(me.id) === jam.id) {
      touch(jam, me);
      return { jam: view(jam, me) };
    }
    if (jam.members.size >= MAX_MEMBERS) throw fail(409, 'Diese Jam ist voll.');
    leaveCurrent(me);
    jam.members.set(me.id, { ...person(me), seen: now() });
    memberOf.set(me.id, jam.id);
    bump(jam);
    return { jam: view(jam, me) };
  }

  function leave(me) {
    leaveCurrent(me);
    return { jam: null };
  }

  // Einen Titel wünschen (Gastgeber und Gäste)
  function add(me, id, body) {
    const jam = own(me, id);
    const track = cleanTrack(body?.track);
    if (!track) throw fail(400, 'Ungültiger Titel.');
    if (jam.queue.length >= MAX_QUEUE) throw fail(409, 'Die Jam-Warteschlange ist voll.');
    jam.queue.push({ key: crypto.randomBytes(6).toString('hex'), track, by: person(me) });
    bump(jam);
    return { jam: view(jam, me) };
  }

  // Der Gastgeber meldet, was läuft, und welche Wünsche er in seine Warteschlange übernommen hat
  function report(me, id, body) {
    const jam = body?.resume === true ? reopen(me, id) : own(me, id);
    if (jam.host.id !== me.id) throw fail(403, 'Nur der Gastgeber meldet die Wiedergabe.');
    // Mehrere Geräte des Gastgebers (MX Connect): Es zählt nur das, das zuletzt zu spielen begann (claim). Apps ohne
    // Gerätekennung melden wie bisher.
    const device = deviceOf(body);
    if (device && jam.device && device !== jam.device && body.claim !== true) return { jam: view(jam, me) };
    let changed = false;
    if (device && device !== jam.device) {
      jam.device = device;
      changed = true;
    }
    if (Array.isArray(body?.taken) && body.taken.length) {
      const taken = new Set(body.taken.filter((key) => typeof key === 'string').slice(0, MAX_QUEUE));
      const before = jam.queue.length;
      jam.queue = jam.queue.filter((entry) => !taken.has(entry.key));
      changed ||= jam.queue.length !== before;
    }
    if (body && 'now' in body) {
      const next = cleanNow(body.now, now());
      const old = jam.now;
      jam.now = next;
      changed ||= nowChanged(old, next);
    }
    if (changed) bump(jam);
    return { jam: view(jam, me) };
  }

  // Long-Poll: sofort zurück, wenn version veraltet ist, sonst bei der nächsten Änderung oder nach holdMs
  async function wait(me, id, known, cancelled) {
    const jam = own(me, id);
    const version = Number(known);
    if (version !== jam.version) return { jam: view(jam, me) };
    await new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        jam.waiters.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, holdMs);
      jam.waiters.add(finish);
      cancelled(finish);
    });
    // Beim Warten beendet, verlassen oder entfernt (Freundschaft vorbei): den Stand gibt es dann nicht mehr
    if (jam.ended || memberOf.get(me.id) !== jam.id) return { jam: null, ended: true };
    touch(jam, me);
    return { jam: view(jam, me) };
  }

  // Freundschaft beendet: wer nicht mehr befreundet ist, fliegt aus der Jam des anderen
  function unfriended(a, b) {
    for (const [guest, host] of [
      [a, b],
      [b, a],
    ]) {
      const id = memberOf.get(guest);
      const jam = id && jams.get(id);
      if (jam && jam.host.id === host) {
        jam.members.delete(guest);
        memberOf.delete(guest);
        bump(jam);
      }
    }
  }

  return { overview, start, join, leave, add, report, wait, unfriended, sweep };
}
