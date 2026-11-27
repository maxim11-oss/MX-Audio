import fs from 'node:fs';
import path from 'node:path';
import { ID, fail, norm, notFound } from './store.js';
import { replacesStored } from './wishlistRule.js';

// Wunschlisten importierter Playlists: alle Titel in ihrer Reihenfolge, auch die, die in der Bibliothek fehlen.
// Jellyfin kann fehlende Titel nicht in einer Playlist führen, deshalb liegen sie hier, je Playlist einmal. So sieht
// sie jedes Gerät des Eigentümers und jeder, mit dem die Playlist geteilt ist. Wer was darf, sagt Jellyfin:
//   GET /Playlists/{id}/Items  gelingt nur, wenn das Konto die Playlist sehen darf
//   GET /Playlists/{id}/Users  gelingt nur dem Eigentümer und Bearbeitern; nur sie dürfen die Liste schreiben

const MAX_ENTRIES = 5000;
export const MAX_WISHLIST_BODY = 2_000_000;

const text = (value) => String(value ?? '').slice(0, 300);
function clean(items) {
  if (!Array.isArray(items) || items.length > MAX_ENTRIES) return null;
  return items.map((entry) => ({ title: text(entry?.title), artist: text(entry?.artist), album: text(entry?.album), id: ID.test(entry?.id) ? entry.id : null }));
}

export function createWishlists({ dir, jf }) {
  const file = path.join(dir, 'wishlists.json');
  let lists = {};
  try {
    lists = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`${file} ist beschädigt: ${err.message}`);
  }
  function save() {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(lists), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }

  async function allowed(me, route) {
    const res = await jf.user(me.token, route);
    if (res.status >= 500) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
    await res.arrayBuffer();
    return res.ok;
  }

  // Wirft 404, wenn das Konto die Playlist nicht sehen darf
  async function access(me, id) {
    if (!ID.test(id) || !(await allowed(me, `/Playlists/${id}/Items?${new URLSearchParams({ userId: norm(me.id), limit: '1' })}`))) throw notFound();
    return { canEdit: await allowed(me, `/Playlists/${id}/Users`) };
  }

  const answer = (id, canEdit) => ({ at: lists[id]?.at ?? 0, items: lists[id]?.items ?? [], canEdit });

  async function read(me, id) {
    const { canEdit } = await access(me, id);
    return answer(id, canEdit);
  }

  // Antwortet immer mit dem Stand, der danach gilt; das Gerät übernimmt ihn
  async function write(me, id, body) {
    const { canEdit } = await access(me, id);
    if (!canEdit) throw fail(403, 'Diese Playlist darfst du nicht ändern.');
    const items = clean(body?.items);
    const at = Number(body?.at);
    if (!items || !Number.isFinite(at) || at <= 0) throw fail(400, 'Ungültige Anfrage.');
    // Ein Zeitpunkt aus der Zukunft (falsch gehende Uhr) sperrte sonst alle späteren Stände
    const incoming = { at: Math.min(Math.floor(at), Date.now()), items };
    if (replacesStored(lists[id] ?? null, incoming)) {
      lists[id] = incoming;
      save();
    }
    return answer(id, canEdit);
  }

  return { read, write };
}
