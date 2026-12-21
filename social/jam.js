// Jam (wie bei Spotify): gemeinsam hören. Ein Konto startet eine Jam, Freunde treten bei. Alle dürfen Titel wünschen;
// der Gastgeber nimmt sie in seine Warteschlange (taken) und meldet, was er gerade spielt (now). Die Gäste hören auf
// ihrem eigenen Gerät synchron mit (web/src/jam.js). Alles steht nur im Arbeitsspeicher: Nach einem Neustart des
// Dienstes ist die Jam vorbei, die Apps zeigen das und hören normal weiter.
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

// Lohnt es, die Gäste zu wecken? Anderer Titel, Pause/Weiter oder ein Sprung (mehr als 3 s neben der erwarteten Stelle)
export function nowChanged(old, next) {
  if (!old && !next) return false;
  if (!old || !next || old.track.id !== next.track.id || old.playing !== next.playing) return true;
  if ((old.next?.id || null) !== (next.next?.id || null)) return true;
  const expected = old.positionMs + (old.playing ? next.at - old.at : 0);
  return Math.abs(expected - next.positionMs) > 3000;
}

// friends: { isFriends(a, b) } aus friends.js; holdMs: so lange wartet eine Anfrage auf Neues
export function createJam({ friends, holdMs = 25_000, now = Date.now } = {}) {
  const jams = new Map(); // id → Jam
  const memberOf = new Map(); // Konto → Jam-Kennung (als Gastgeber oder Gast)

  const person = (me) => ({ id: me.id, name: text(me.name, 80) });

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
      host: jam.host,
      isHost: jam.host.id === me.id,
      self: me.id,
      members: [...jam.members.values()].map(({ id, name }) => ({ id, name })),
      queue: jam.queue.map(({ key, track, by }) => ({ key, track, by })),
      now: jam.now,
      version: jam.version,
      ended: Boolean(jam.ended),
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
      .map((other) => ({ id: other.id, host: other.host, members: other.members.size, now: other.now ? { track: other.now.track, playing: other.now.playing } : null }));
    return { jam: jam ? view(jam, me) : null, open };
  }

  function leaveCurrent(me) {
    const jam = mineOf(me);
    if (!jam) return;
    if (jam.host.id === me.id) end(jam);
    else {
      jam.members.delete(me.id);
      memberOf.delete(me.id);
      bump(jam);
    }
  }

  function start(me) {
    const current = mineOf(me);
    if (current?.host.id === me.id) {
      touch(current, me);
      return { jam: view(current, me) };
    }
    leaveCurrent(me);
    const t = now();
    const jam = { id: crypto.randomBytes(8).toString('hex'), host: person(me), members: new Map(), queue: [], now: null, version: 1, hostSeen: t, waiters: new Set(), ended: false };
    jams.set(jam.id, jam);
    memberOf.set(me.id, jam.id);
    return { jam: view(jam, me) };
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
    const jam = own(me, id);
    if (jam.host.id !== me.id) throw fail(403, 'Nur der Gastgeber meldet die Wiedergabe.');
    let changed = false;
    if (Array.isArray(body?.taken) && body.taken.length) {
      const taken = new Set(body.taken.filter((key) => typeof key === 'string').slice(0, MAX_QUEUE));
      const before = jam.queue.length;
      jam.queue = jam.queue.filter((entry) => !taken.has(entry.key));
      changed = jam.queue.length !== before;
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
    if (jam.ended) return { jam: null, ended: true };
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
