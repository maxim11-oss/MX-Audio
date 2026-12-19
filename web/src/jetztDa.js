// „Jetzt da“: Titel, die beim Import in der Bibliothek fehlten (Wunschliste je Playlist, /import/lists/{id}) und
// inzwischen hochgeladen wurden, kommen in ihre Playlist. Hier steht nur die Logik, ohne Netz und ohne Oberfläche:
// PlaylistDetail („Fehlende suchen“) und der Hintergrundabgleich (jetztDaStart.js) nutzen dasselbe.
import { matcher } from './importLib.js';

// Jellyfin nimmt die Ids in der Adresse entgegen: in Portionen bleibt sie kurz genug
export const PORTION = 200;
// Höchstens so oft gleicht die App von selbst ab
export const INTERVAL = 6 * 60 * 60 * 1000;
// So viele Playlists schaut ein Lauf höchstens an
export const MAX_LISTS = 40;

// Welche Einträge sind jetzt da? Nur exakte Treffer, und nur, wenn der Titel nicht schon in der Playlist liegt.
// wanted:  [{ title, artist, album, id }] (id null, solange der Titel fehlt)
// present: Menge der Titel-Ids, die schon in der Playlist liegen
// find:    matcher(Bibliothek)
// Ergebnis: { items: neue Wunschliste, ids: neu hinzukommende Titel-Ids (jede einmal) }
export function arrivals(wanted, present, find) {
  const items = wanted.map((entry) => {
    const hit = entry.id ? null : find(entry);
    return hit?.exact && !present.has(hit.track.id) ? { ...entry, id: hit.track.id } : entry;
  });
  const ids = [...new Set(items.filter((entry, i) => entry.id && !wanted[i].id).map((entry) => entry.id))];
  return { items, ids };
}

// Ergänzt die Titel in der Playlist und schreibt die Wunschliste zurück. api(pfad, { method, body }) wie in api.js.
// Ohne neue Titel passiert nichts. Liefert die Zahl der ergänzten Titel.
export async function addArrived(api, id, { items, ids }) {
  if (!ids.length) return 0;
  for (let i = 0; i < ids.length; i += PORTION) await api(`/music/playlists/${id}/items`, { method: 'POST', body: { ids: ids.slice(i, i + PORTION) } });
  await api(`/import/lists/${id}`, { method: 'PUT', body: { items } });
  return ids.length;
}

// Der eine Hinweis nach einem Lauf. results: [{ id, name, count }]; ohne Treffer null.
export function summary(results) {
  const hit = (results || []).filter((entry) => entry.count > 0);
  if (!hit.length) return null;
  if (hit.length === 1) {
    const { name, count } = hit[0];
    return count === 1 ? `1 Titel aus ${name} ist jetzt da.` : `${count} Titel aus ${name} sind jetzt da.`;
  }
  const total = hit.reduce((sum, entry) => sum + entry.count, 0);
  return `${total} Titel aus ${hit.length} Playlists sind jetzt da.`;
}

// Die Playlist, die der Hinweis beim Antippen öffnet: die mit den meisten neuen Titeln (bei Gleichstand die erste)
export function target(results) {
  return (results || []).filter((entry) => entry.count > 0).reduce((best, entry) => (!best || entry.count > best.count ? entry : best), null);
}

// Ist ein neuer Lauf fällig? last: Zeitpunkt des letzten gelungenen Laufs (0: noch nie)
export function due(last, now, interval = INTERVAL) {
  return !(Number.isFinite(last) && last > 0 && now >= last && now - last < interval);
}

// Ein Lauf über die Playlists. Alles Netz kommt über deps; was scheitert, wird still übergangen.
//   lists():          [{ id, name }] Playlists des Kontos (Jellyfin)
//   wanted(id):       { items, canEdit } wie /import/lists/{id}
//   library():        Titel der Bibliothek [{ id, title, artist, album }]; wird nur geholt, wenn etwas fehlt
//   present(id):      Menge der Titel-Ids in der Playlist
//   api:              wie api.js (POST Titel, PUT Wunschliste)
//   stop():           true, sobald der Lauf enden soll (App im Hintergrund, kein Netz)
// Ergebnis: { results: [{ id, name, count }], complete } ; complete: false, wenn etwas scheiterte (nächstes Mal neu)
export async function run(deps) {
  const results = [];
  let complete = true;
  let find = null;
  let lists;
  try {
    lists = (await deps.lists()).slice(0, MAX_LISTS);
  } catch {
    return { results, complete: false };
  }
  for (const list of lists) {
    if (deps.stop?.()) return { results, complete: false };
    try {
      const answer = await deps.wanted(list.id);
      // Nur Playlists, die das Konto ändern darf, und nur solange noch Titel fehlen
      if (!answer || answer.canEdit === false || !(answer.items || []).some((entry) => !entry.id)) continue;
      if (!find) {
        try {
          find = matcher(await deps.library());
        } catch {
          // Ohne Bibliothek bringt jede weitere Playlist dasselbe Ergebnis: später noch einmal
          return { results, complete: false };
        }
      }
      const probe = arrivals(answer.items, new Set(), find);
      if (!probe.ids.length) continue;
      const found = arrivals(answer.items, await deps.present(list.id), find);
      const count = await addArrived(deps.api, list.id, found);
      if (count) results.push({ id: list.id, name: list.name, count });
    } catch {
      complete = false;
    }
    await deps.pause?.();
  }
  return { results, complete };
}
