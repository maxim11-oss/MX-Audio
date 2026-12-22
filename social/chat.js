import { ID, fail, notFound, pairKey } from './store.js';
import { LIMITS, MAX_TEXT, cleanText } from './limits.js';
import { cleanRecap } from './recap.js';

// Chat zwischen bestätigten Freunden: Text, geteilte Songs und Playlists. Klartext, keine automatische Löschung;
// ein Thread verschwindet nur, wenn die Freundschaft endet oder jemand blockiert.

const bad = () => fail(400, 'Ungültige Anfrage.');
export const PAGE = 50;
// So viele Geräte eines Kontos dürfen gleichzeitig auf Nachrichten warten; darüber kommt das älteste leer zurück
const WAITERS_PER_USER = 8;
// Kennung, die neuere Apps jeder Nachricht mitgeben: Kam beim ersten Versuch nur die Antwort nicht an, legt der zweite
// Versuch keine zweite Nachricht an. Gesucht wird in den letzten SAME_WITHIN Nachrichten.
const CID = /^[0-9a-zA-Z-]{8,40}$/;
const SAME_WITHIN = 100;
// Reaktionen wie bei Spotify Messages: ein Zeichen je Person und Nachricht. Sie werden wie alles andere nur angehängt
// ({type:'reaction', target, emoji}, leeres emoji nimmt sie zurück), die App legt sie auf die Nachricht. Ältere Apps
// kennen sie nicht und bekommen sie nur mit ?reactions=1 zu sehen.
export const REACTIONS = ['❤️', '🔥', '😂', '😮', '😢', '👍'];

// Nur die kompakten JPEG-Karten der App zulassen. Bilddaten bleiben außerhalb des Chatverlaufs.
function cardImage(value) {
  if (typeof value !== 'string' || value.length > 180_000 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(value)) throw bad();
  const data = Buffer.from(value, 'base64');
  if (data.length < 20 || data.readUInt16BE(0) !== 0xffd8 || data.readUInt16BE(data.length - 2) !== 0xffd9) throw bad();
  let frame = false;
  for (let i = 2; i + 9 < data.length && data[i] === 255;) {
    const marker = data[i + 1];
    const size = data.readUInt16BE(i + 2);
    if (size < 2 || i + 2 + size >= data.length) throw bad();
    if (marker === 0xc0 || marker === 0xc2) {
      if (frame || size < 11 || data.readUInt16BE(i + 5) !== 960 || data.readUInt16BE(i + 7) !== 540) throw bad();
      frame = true;
    }
    if (marker === 0xda && frame) return data;
    i += 2 + size;
  }
  throw bad();
}

export function createChat({ store, directory, friends, enforce, lookupTrack, holdMs = 25_000 }) {
  const { social } = store;
  const waiters = new Map(); // Konto → Set({ key, finish }), je offenem Chat eines Geräts einer
  const drop = (id, entry) => {
    const mine = waiters.get(id);
    if (mine?.delete(entry) && !mine.size) waiters.delete(id);
  };
  const wake = (id, key) => {
    for (const entry of [...(waiters.get(id) || [])]) if (entry.key === key) entry.finish();
  };

  function view(m) {
    const base = { id: m.id, from: m.from, at: m.at, type: m.type };
    if (m.type === 'text') return { ...base, text: m.text, ...(m.wrapped && { wrapped: true }), ...(m.recap && { recap: true }) };
    if (m.type === 'track') return { ...base, trackId: m.trackId, track: m.track };
    if (m.type === 'reaction') return { ...base, target: m.target, emoji: m.emoji };
    // Eine Playlist-Freigabe kann inzwischen zurückgezogen sein
    const share = store.shares.shares[m.shareId];
    const live = share && !share.revokePending;
    return { ...base, shareId: m.shareId, playlist: live ? { id: share.playlistId, name: share.name, active: true } : { name: m.name, active: false } };
  }

  // Eine Seite des Verlaufs (aufsteigend); siehe store.readPage. last ist die Nummer der neuesten Nachricht.
  const page = (key, cursor, reactions = false) => {
    const { messages, hasMore } = store.readPage(key, { ...cursor, limit: PAGE });
    const shown = reactions ? messages : messages.filter((m) => m.type !== 'reaction');
    return { messages: shown.map(view), last: social.threads[key]?.last || 0, hasMore };
  };

  // Fehlt die Angabe, ist sie undefined; Unbrauchbares (Text, negativ, Dezimalzahl) ist ein 400
  const cursor = (value) => {
    if (value === null || value === undefined || value === '') return undefined;
    if (!/^[0-9]{1,15}$/.test(String(value))) throw bad();
    return Number(value);
  };

  async function messages(me, fid, after, before, reactions = false) {
    await friends.requireFriend(me.id, fid);
    const a = cursor(after);
    const b = cursor(before);
    if (a !== undefined && b !== undefined) throw bad();
    return page(pairKey(me.id, fid), { after: a, before: b }, reactions);
  }

  async function wrapped(me, fid, rawId) {
    await friends.requireFriend(me.id, fid);
    const key = pairKey(me.id, fid);
    const id = cursor(rawId);
    const image = store.readWrapped(key, id);
    // Ältere Apps lesen nur image; neuere spielen mit recap den ganzen Rückblick ab
    const recap = store.readRecap(key, id);
    return { image, ...(recap && { recap }) };
  }

  async function post(me, fid, body, withImage = false) {
    await friends.requireFriend(me.id, fid);
    let payload;
    let image;
    let recap = null;
    if (withImage) {
      image = cardImage(body.image);
      // Optional der ganze Rückblick zur Karte; unbrauchbar ist ein 400, nicht still nur die Karte
      if (body.recap !== undefined) {
        recap = cleanRecap(body.recap);
        if (!recap || JSON.stringify(recap).length > 32_000) throw bad();
      }
      if (typeof (body.text ?? '') !== 'string') throw bad();
      const text = cleanText(body.text ?? '', { multiline: true });
      if ([...text].length > MAX_TEXT) throw bad();
      payload = { type: 'text', text: text || 'MX Audio · Rückblick', wrapped: true, ...(recap && { recap: true }) };
    } else if (body.type === 'text') {
      if (typeof body.text !== 'string') throw bad();
      const text = cleanText(body.text, { multiline: true });
      if (!text) throw bad();
      if ([...text].length > MAX_TEXT) throw fail(400, `Eine Nachricht darf höchstens ${MAX_TEXT} Zeichen haben.`);
      payload = { type: 'text', text };
    } else if (body.type === 'track') {
      if (typeof body.trackId !== 'string' || !ID.test(body.trackId)) throw bad();
      enforce(me.id, LIMITS.messages);
      const track = await lookupTrack(me, body.trackId);
      if (!track) throw fail(400, 'Dieser Titel wurde nicht gefunden.');
      payload = { type: 'track', trackId: track.id, track: { name: track.name, artist: track.artist, albumId: track.albumId } };
    } else if (body.type === 'reaction') {
      const key = pairKey(me.id, fid);
      if (!Number.isSafeInteger(body.target) || body.target < 1 || body.target > (social.threads[key]?.last || 0)) throw bad();
      if (body.emoji !== '' && !REACTIONS.includes(body.emoji)) throw bad();
      payload = { type: 'reaction', target: body.target, emoji: body.emoji };
    } else if (body.type === 'playlist') {
      const share = typeof body.shareId === 'string' ? store.shares.shares[body.shareId] : null;
      // Nur eine eigene, noch gültige Freigabe an genau diesen Freund
      if (!share || share.owner !== me.id || share.friend !== fid || share.revokePending) throw notFound();
      payload = { type: 'playlist', shareId: share.id, name: share.name };
    } else throw bad();
    // Beim Nachschlagen kann die Freundschaft geendet haben
    if (!friends.isFriends(me.id, fid)) throw notFound();

    const key = pairKey(me.id, fid);
    const cid = typeof body.cid === 'string' && CID.test(body.cid) ? body.cid : null;
    const twin = cid && store.readPage(key, { limit: SAME_WITHIN }).messages.find((m) => m.cid === cid && m.from === me.id);
    if (twin) return view(twin);
    if (withImage || body.type !== 'track') enforce(me.id, LIMITS.messages);
    const message = { from: me.id, at: Date.now(), ...payload, ...(cid && { cid }) };
    message.id = store.appendMessage(key, message, image, recap);
    const t = store.thread(key);
    // Eine Reaktion ändert weder die Vorschau in der Liste noch die Zahl ungelesener Nachrichten
    if (payload.type !== 'reaction') {
      Object.assign(t, { lastAt: message.at, lastFrom: me.id, lastType: payload.type, lastPreview: payload.type === 'text' ? payload.text.slice(0, 80) : payload.type === 'track' ? payload.track.name : payload.name });
      t.unread[fid] = (t.unread[fid] || 0) + 1;
    }
    store.saveSocial();
    wake(fid, key);
    return view(message);
  }

  function read(me, fid) {
    const t = social.threads[pairKey(me.id, fid)];
    if (t?.unread?.[me.id]) {
      t.unread[me.id] = 0;
      store.saveSocial();
    }
    return { ok: true };
  }

  async function readFor(me, fid) {
    await friends.requireFriend(me.id, fid);
    return read(me, fid);
  }

  // Alle Threads mit Nachrichten zu bestätigten Freunden, neueste zuerst
  async function threads(me) {
    const all = await directory.all();
    return friends
      .friendIds(me.id)
      .map((id) => ({ id, t: social.threads[pairKey(me.id, id)] }))
      .filter(({ t }) => t?.last > 0 && t.lastAt)
      .map(({ id, t }) => ({
        friendId: id,
        name: all.get(id)?.name || 'Unbekannt',
        last: { id: t.last, from: t.lastFrom, at: t.lastAt, type: t.lastType, preview: t.lastPreview },
        unread: t.unread?.[me.id] || 0,
      }))
      .sort((a, b) => b.last.at - a.last.at);
  }

  function unread(me) {
    const byFriend = {};
    let total = 0;
    for (const id of friends.friendIds(me.id)) {
      const n = social.threads[pairKey(me.id, id)]?.unread?.[me.id] || 0;
      if (n > 0) {
        byFriend[id] = n;
        total += n;
      }
    }
    return { total, byFriend };
  }

  // Long-Poll: kommt sofort zurück, wenn es Neues gibt, sonst nach holdMs leer. Handy und PC warten nebeneinander:
  // Als je Konto nur einer warten durfte, warfen sich zwei Geräte mit offenem Chat ständig gegenseitig hinaus (bis zu
  // 80 Anfragen in der Minute).
  async function wait(me, fid, after, cancelled, reactions = false) {
    await friends.requireFriend(me.id, fid);
    const key = pairKey(me.id, fid);
    const since = cursor(after) ?? (social.threads[key]?.last || 0);
    const now = page(key, { after: since }, reactions);
    if (now.messages.length) return now;
    const others = waiters.get(me.id);
    if (others?.size >= WAITERS_PER_USER) others.values().next().value.finish();
    return new Promise((resolve) => {
      const entry = {
        key,
        finish: () => {
          clearTimeout(timer);
          drop(me.id, entry);
          resolve(page(key, { after: since }, reactions));
        },
      };
      const timer = setTimeout(entry.finish, holdMs);
      if (!waiters.has(me.id)) waiters.set(me.id, new Set());
      waiters.get(me.id).add(entry);
      cancelled(() => {
        clearTimeout(timer);
        drop(me.id, entry);
      });
    });
  }

  // Die Freundschaft ist zu Ende: Thread samt Datei weg, Wartende kommen leer zurück
  function deleteThread(a, b) {
    const key = pairKey(a, b);
    store.deleteThread(key);
    store.saveSocial();
    for (const id of [a, b]) wake(id, key);
  }

  return { messages, wrapped, post, read: readFor, threads, unread, wait, deleteThread };
}
