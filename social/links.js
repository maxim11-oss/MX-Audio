import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ID, fail, norm, notFound } from './store.js';
import { cleanText } from './limits.js';
import { publicAddress } from './linkAddress.js';
import { cleanJpeg } from './jpeg.js';

// Öffentliche Links zu Songs, Alben und Playlists für Leute ohne Konto. Beim Anlegen entsteht ein fester Auszug (Titel,
// Künstler, Cover) in links.json und links/<Kennung>.jpg. Die öffentliche Seite (linkPage.js) liest nur diesen Auszug
// und fragt Jellyfin nie. Was später in Jellyfin geändert wird, ist erst nach erneutem Teilen öffentlich.
//
// Eintrag: { owner, source, address, createdAt, type, title, artist, year, tint, cover, tracks: [[Titel, Künstler, ms]], more }
// owner und source (Kennung in Jellyfin) verlassen den Dienst nie. Ohne tägliche Kopie (copies: false): Ein
// zurückgezogener Link darf nicht aus einem Backup wiederkommen.

const TYPES = { track: 'Audio', album: 'MusicAlbum', playlist: 'Playlist' };
const TOKEN = /^[A-Za-z0-9_-]{22}$/; // 128 Bit Zufall
const CREATE = ['Link teilen', 30, 3_600_000];
const MAX_LINKS = 200; // je Konto
export const MAX_TRACKS = 300; // je Link
const MAX_COVER = 1_000_000;
const COVER = new URLSearchParams({ maxWidth: '640', maxHeight: '640', quality: '80', format: 'Jpg' });

// toWellFormed: Beim Kürzen kann ein Emoji zerschnitten werden, daran scheitert encodeURIComponent
const text = (value, max = 200) => cleanText(value ?? '').slice(0, max).toWellFormed();
const artistOf = (item) => text((item.Artists?.length ? item.Artists : [item.AlbumArtist || '']).slice(0, 6).join(', '));
const trackOf = (item) => [text(item.Name), artistOf(item), Math.max(0, Math.round(Number(item.RunTimeTicks) / 1e4) || 0)];

// Mittlere Farbe des Covers aus dem BlurHash, den Jellyfin mitliefert (Zeichen 3 bis 6), so dunkel, dass weiße Schrift
// darauf lesbar bleibt
const BASE83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
export function tintOf(hash) {
  if (typeof hash !== 'string' || hash.length < 6) return null;
  const digits = [...hash.slice(2, 6)].map((char) => BASE83.indexOf(char));
  if (digits.includes(-1)) return null;
  const value = digits.reduce((sum, digit) => sum * 83 + digit, 0);
  const rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const scale = Math.min(1, 96 / Math.max(...rgb, 1));
  return `#${rgb.map((part) => Math.round(part * scale).toString(16).padStart(2, '0')).join('')}`;
}

// publicUrl: die Jellyfin-Adresse von außen (PUBLIC_URL). Ohne sie zählt die Adresse, mit der die App angemeldet ist.
export function createLinks({ store, jf, enforce, prefix, publicUrl = '', log = console }) {
  const { data, save } = store.open('links', { copies: false });
  const dir = path.join(store.dir, 'links');
  const coverFile = (id) => path.join(dir, `${id}.jpg`);
  const fixedAddress = publicAddress(publicUrl);
  if (publicUrl && !fixedAddress) log.error('PUBLIC_URL ist keine öffentliche Adresse und wird übergangen.');

  // Cover ohne Eintrag (Absturz beim Anlegen, misslungenes Löschen) beim Start wegräumen
  fs.mkdirSync(dir, { recursive: true });
  for (const file of fs.readdirSync(dir)) if (!Object.hasOwn(data, file.replace(/\.jpg$/, ''))) fs.rmSync(path.join(dir, file), { force: true });

  const find = (id) => (TOKEN.test(id) && Object.hasOwn(data, id) ? data[id] : null);
  const mine = (me) => Object.entries(data).filter(([, entry]) => entry.owner === me.id);
  const view = ([id, entry]) => ({ id, type: entry.type, title: entry.title, artist: entry.artist, count: entry.tracks.length + entry.more, createdAt: entry.createdAt, url: urlOf(id, entry) });
  const urlOf = (id, entry) => `${fixedAddress || entry.address}${prefix}/l/${id}`;

  // Alles wird mit dem Zugang des Kontos gefragt: Was es nicht sehen darf, gibt Jellyfin nicht heraus
  async function ask(me, pathname, params) {
    const res = await jf.user(me.token, `${pathname}?${new URLSearchParams({ userId: me.id, ...params })}`);
    if (res.status >= 500) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
    return res.ok ? await res.json() : null;
  }

  async function snapshot(me, type, source) {
    const item = (await ask(me, '/Items', { ids: source }))?.Items?.find((entry) => norm(entry.Id) === source);
    if (!item || item.Type !== TYPES[type]) throw notFound();
    let list = { Items: [] };
    if (type === 'album') list = await ask(me, '/Items', { parentId: source, includeItemTypes: 'Audio', recursive: 'true', sortBy: 'ParentIndexNumber,IndexNumber,SortName', limit: String(MAX_TRACKS) });
    if (type === 'playlist') list = await ask(me, `/Playlists/${source}/Items`, { limit: String(MAX_TRACKS) });
    if (!list) throw notFound();
    const items = (list.Items || []).filter((entry) => entry.Type === 'Audio').slice(0, MAX_TRACKS);
    if (type !== 'track' && !items.length) throw fail(400, 'Hier sind noch keine Titel, die man teilen könnte.');

    // Cover: das eigene Bild, sonst das des Albums (bei Playlists des ersten Titels mit Bild)
    const own = (one) => one.ImageTags?.Primary && [one.Id, one.ImageTags.Primary, one];
    const album = (one) => one.AlbumPrimaryImageTag && [one.AlbumId, one.AlbumPrimaryImageTag, one];
    const from = (type === 'track' ? [album(item), own(item)] : [own(item), ...items.map(album)]).find(Boolean);
    const image = from && (await loadCover(me, from[0]));
    const entry = {
      type,
      title: text(item.Name) || 'Ohne Titel',
      artist: type === 'playlist' ? '' : type === 'album' ? text(item.AlbumArtist || item.Artists?.[0]) : artistOf(item),
      year: type !== 'playlist' && Number.isInteger(item.ProductionYear) ? item.ProductionYear : null,
      tint: image ? tintOf(from[2].ImageBlurHashes?.Primary?.[from[1]]) : null,
      cover: image && { hash: crypto.createHash('sha256').update(image.data).digest('hex'), width: image.width, height: image.height },
      tracks: items.map(trackOf),
      more: Math.max(0, (Number(list.TotalRecordCount) || 0) - MAX_TRACKS),
    };
    return { entry, image };
  }

  // Ein fehlendes oder unbrauchbares Bild verhindert das Teilen nicht
  async function loadCover(me, id) {
    if (!ID.test(norm(id))) return null;
    const res = await jf.user(me.token, `/Items/${norm(id)}/Images/Primary?${COVER}`);
    if (!res.ok || !res.body) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_COVER) return null;
      chunks.push(chunk);
    }
    return cleanJpeg(Buffer.concat(chunks));
  }

  // body: { type, id, address }. Derselbe Inhalt noch einmal geteilt liefert den vorhandenen Link.
  async function create(me, body) {
    const source = norm(body.id);
    if (!Object.hasOwn(TYPES, body.type) || !ID.test(source)) throw fail(400, 'Ungültige Anfrage.');
    const address = fixedAddress || publicAddress(body.address);
    if (!address) throw fail(409, 'Dein Server ist hier nur über seine Adresse im Heimnetz bekannt. Ein Link darauf würde bei anderen nicht funktionieren. Melde dich mit der Adresse an, die auch von unterwegs geht.');
    enforce(me.id, CREATE);
    const { entry, image } = await snapshot(me, body.type, source);
    const same = mine(me).find(([, old]) => old.source === source && old.address === address && Object.keys(entry).every((key) => JSON.stringify(old[key]) === JSON.stringify(entry[key])));
    if (same) return { link: view(same), created: false };
    if (mine(me).length >= MAX_LINKS) throw fail(409, `Du hast schon ${MAX_LINKS} Links. Zieh zuerst alte zurück.`);

    const id = crypto.randomBytes(16).toString('base64url');
    try {
      if (image) fs.writeFileSync(coverFile(id), image.data, { mode: 0o600 });
      data[id] = { owner: me.id, source, address, createdAt: Date.now(), ...entry };
      save();
    } catch (err) {
      delete data[id];
      fs.rmSync(coverFile(id), { force: true });
      throw err;
    }
    return { link: view([id, data[id]]), created: true };
  }

  // Nur der Ersteller. Fremde, unbekannte und schon zurückgezogene Links antworten gleich.
  function remove(me, id) {
    const entry = find(id);
    if (entry?.owner !== me.id) throw notFound();
    delete data[id];
    try {
      save();
    } catch (err) {
      // Auf der Platte steht er noch und käme nach einem Neustart wieder: dann ehrlich scheitern
      data[id] = entry;
      throw err;
    }
    try {
      fs.rmSync(coverFile(id), { force: true });
    } catch (err) {
      log.error(`Cover eines zurückgezogenen Links ließ sich nicht löschen: ${err.message}`);
    }
    return { ok: true };
  }

  return {
    create,
    remove,
    list: (me) => ({ links: mine(me).map(view).sort((a, b) => b.createdAt - a.createdAt) }),
    // Für die öffentliche Seite: nur was dort stehen darf
    read(id) {
      const entry = find(id);
      if (!entry) return null;
      const { type, title, artist, year, tint, cover, tracks, more } = entry;
      return { type, title, artist, year, tint, cover: cover && { width: cover.width, height: cover.height }, tracks, more, url: urlOf(id, entry) };
    },
    readCover(id) {
      if (!find(id)?.cover) return null;
      try {
        return fs.readFileSync(coverFile(id));
      } catch {
        return null;
      }
    },
  };
}
