// Logik hinter "Zu Playlist hinzufügen" (AddToPlaylist.jsx), ohne Oberfläche und ohne Netz: Was ist ausgewählt, was
// ist die Differenz zum Ist-Zustand, wie wird sie gespeichert, was sagt die Meldung. Alles Netzwerk kommt über
// "io" herein, damit sich die Differenzlogik mit node --test prüfen lässt (test/playlistMembership.test.js).
//
// Begriffe
//   Ziel (target):   { id, kind: 'favorites' | 'playlist' | 'new', name, have, createdId? }
//                    have: Map Titel-Id -> Eintragskennungen (bei Playlists die PlaylistItemIds, bei Favoriten die
//                    Titel-Id selbst); null, solange noch nicht bekannt.
//   Zustand (state): 'all' (alle Titel drin), 'some' (nur einige), 'none' (keiner)
//   Wahl (choice):   'on', 'off' oder 'partial'. Ohne Antippen gilt die Wahl, die dem Zustand entspricht.

export const FAVORITES = 'favorites';
export const JELLYFIN_ID = /^[0-9a-f]{32}$/;
// Der eingebaute Server nimmt höchstens 500 Titel je Anfrage; kleinere Päckchen halten auch die Adressen kurz
export const ADD_CHUNK = 200;
export const REMOVE_CHUNK = 100;

// Titel aus der Oberfläche -> Jellyfin-Kennungen. Spotify-Titel (und alles ohne Jellyfin-Kennung) kennt Jellyfin
// nicht: Sie zählen als übersprungen. Doppelte Titel zählen einmal.
export function splitTracks(tracks) {
  const ids = [];
  const seen = new Set();
  let skipped = 0;
  for (const track of Array.isArray(tracks) ? tracks : []) {
    const id = track && !track.spotify && typeof track.id === 'string' ? track.id : '';
    if (!JELLYFIN_ID.test(id)) {
      skipped += 1;
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return { ids, skipped };
}

// Suche: Groß- und Kleinschreibung und Akzente zählen nicht, jedes Wort muss irgendwo vorkommen
export const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('de');
export function matches(name, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(name);
  return words.every((word) => hay.includes(word));
}

export function stateOf(have, ids) {
  if (!have || !ids.length) return 'none';
  let hits = 0;
  for (const id of ids) if (have.has(id)) hits += 1;
  return hits === 0 ? 'none' : hits === ids.length ? 'all' : 'some';
}

export const defaultChoice = (state) => ({ all: 'on', some: 'partial' })[state] || 'off';

// Antippen: an <-> aus; ein gemischter Zustand geht erst auf "an" (alle hinein), dann "aus", dann wieder zurück
export function nextChoice(state, current) {
  if (current === 'on') return 'off';
  if (current === 'off') return state === 'some' ? 'partial' : 'on';
  return 'on';
}

// Auswahl (Map Ziel-Id -> Wahl) fortschreiben; entspricht die Wahl dem Ausgangszustand, steht sie gar nicht darin
export function choose(selection, id, state, value) {
  const next = new Map(selection);
  if (value === defaultChoice(state)) next.delete(id);
  else next.set(id, value);
  return next;
}

// Eintragszeilen einer Playlist ([{ item, entry }]) -> Map Titel-Id -> Eintragskennungen, nur für die gesuchten Titel
export function haveFromRows(rows, ids) {
  const wanted = new Set(ids);
  const have = new Map();
  for (const row of rows || []) {
    if (!wanted.has(row.item)) continue;
    if (!have.has(row.item)) have.set(row.item, []);
    if (row.entry) have.get(row.item).push(row.entry);
  }
  return have;
}

// Was Fertig ändern würde, für die Anzeige (die Zahlen stimmen mit dem Stand beim Laden; gespeichert wird frisch)
export function planChanges(ids, targets, selection) {
  const plan = [];
  for (const target of targets) {
    // Noch nicht geprüft (Stand fehlt): Angetippt heißt "hinein"; beim Speichern wird frisch gelesen (fresh), damit
    // nichts doppelt landet
    if (!target.have) {
      if (selection.get(target.id) === 'on' && ids.length) plan.push({ target, choice: 'on', add: [...ids], remove: [], fresh: true });
      continue;
    }
    const choice = selection.get(target.id) ?? defaultChoice(stateOf(target.have, ids));
    if (choice === 'partial') continue;
    if (choice === 'on') {
      const add = ids.filter((id) => !target.have.has(id));
      if (add.length) plan.push({ target, choice, add, remove: [] });
    } else {
      const remove = ids.flatMap((id) => target.have.get(id) || []);
      // Titel nach eigenem Speichern: bekannt, aber die Eintragskennung fehlt noch -> beim Speichern frisch lesen
      const loose = target.kind === 'playlist' && ids.some((id) => target.have.has(id) && !(target.have.get(id) || []).length);
      if (remove.length || loose) plan.push({ target, choice, add: [], remove, ...(loose ? { fresh: true } : {}) });
    }
  }
  return plan;
}

// Mehrere Titel als Päckchen
export function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const MESSAGE = (err) => (err && typeof err.message === 'string' && err.message ? err.message : 'Das hat nicht geklappt.');

// Ein Ziel speichern. Standard: Vorher werden die Einträge frisch gelesen (Was inzwischen schon drin ist, wird nicht
// doppelt angelegt, beim Entfernen verschwinden alle Vorkommen, die jetzt in der Playlist stehen).
// trusted: Es zählt der Stand beim Öffnen des Dialogs (entry.add / entry.remove aus planChanges), ohne erneutes Lesen:
// spart je Playlist eine Anfrage. Nur neue Playlists mit gemerkter Kennung (Wiederholung) und Einträge mit fresh (planChanges: Stand beim
// Öffnen noch unbekannt oder unvollständig) lesen weiterhin frisch.
// Gibt immer ein Ergebnis zurück: { id, name, kind, status: 'ok' | 'noop' | 'failed', added, removed, createdId? , error? }
async function applyOne(entry, ids, io, trusted = false) {
  const { target, choice } = entry;
  const result = { id: target.id, name: target.name, kind: target.kind, status: 'ok', added: 0, removed: 0 };
  try {
    if (target.kind === 'favorites') {
      let todo;
      if (trusted && !entry.fresh) todo = (choice === 'on' ? entry.add : entry.remove) || [];
      else {
        const now = await io.favoriteState(ids);
        // Entfernen trifft jede Version mit Herz (favoriteState liefert sie als Map Titel-Id -> Ids mit Herz)
        todo = choice === 'on' ? ids.filter((id) => !now.has(id)) : [...new Set(ids.flatMap((id) => now.get?.(id) ?? (now.has(id) ? [id] : [])))];
      }
      if (!todo.length) return { ...result, status: 'noop' };
      const failed = [];
      result.changedIds = [];
      result.failedIds = [];
      await mapLimit(todo, 6, async (id) => {
        try {
          await io.setFavorite(id, choice === 'on');
          result[choice === 'on' ? 'added' : 'removed'] += 1;
          result.changedIds.push(id);
        } catch (err) {
          failed.push(err);
          result.failedIds.push(id);
        }
      });
      if (failed.length) {
        const part = todo.length - failed.length;
        return { ...result, status: 'failed', error: part ? `${failed.length} von ${todo.length} Titeln hat nicht geklappt. ${MESSAGE(failed[0])}` : MESSAGE(failed[0]) };
      }
      return result;
    }

    let playlistId = target.kind === 'new' ? target.createdId : target.id;
    const known = trusted && target.kind !== 'new' && !entry.fresh;
    if (choice === 'on') {
      let todo = ids;
      if (known) {
        todo = entry.add || [];
        if (!todo.length) return { ...result, status: 'noop' };
      } else if (playlistId) {
        const have = haveFromRows(await io.entries(playlistId), ids);
        todo = ids.filter((id) => !have.has(id));
        if (!todo.length) return { ...result, status: 'noop' };
      }
      // Päckchen nacheinander: Jellyfin hängt sie in der Reihenfolge an, die Reihenfolge der Titel bleibt erhalten
      const parts = chunks(todo, ADD_CHUNK);
      for (const part of parts) {
        if (!playlistId) {
          // Eine neue Playlist entsteht gleich mit dem ersten Päckchen
          const made = await io.create(target.name, part);
          playlistId = made.id;
          result.createdId = made.id;
          result.name = made.name || target.name;
        } else {
          await io.add(playlistId, part);
        }
        result.added += part.length;
      }
      return result;
    }

    // aus
    if (!playlistId) return { ...result, status: 'noop' };
    let entries;
    if (known) entries = entry.remove || [];
    else {
      const have = haveFromRows(await io.entries(playlistId), ids);
      entries = ids.flatMap((id) => have.get(id) || []);
    }
    if (!entries.length) return { ...result, status: 'noop' };
    for (const part of chunks(entries, REMOVE_CHUNK)) {
      await io.remove(playlistId, part);
      result.removed += part.length;
    }
    return result;
  } catch (err) {
    return { ...result, status: 'failed', error: MESSAGE(err) };
  }
}

// Höchstens "limit" Aufgaben gleichzeitig
export async function mapLimit(list, limit, work) {
  let next = 0;
  const run = async () => {
    while (next < list.length) {
      const at = next++;
      await work(list[at], at);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, run));
}

// Mehrere Ziele gleichzeitig (limit), die Ergebnisse stehen in der Reihenfolge des Plans.
// options.trusted: Stand beim Öffnen verwenden statt frisch zu lesen (siehe applyOne)
export async function applyChanges(plan, ids, io, { trusted = false, limit = 4 } = {}) {
  const results = new Array(plan.length);
  await mapLimit(plan, limit, async (entry, at) => {
    results[at] = await applyOne(entry, ids, io, trusted);
  });
  return results;
}

// Vorläufiges Ergebnis aus dem Plan, für die sofortige Bestätigung vor dem Speichern: wie summarize(…).saved nach Erfolg
export function expectedResults(plan) {
  return plan.map(({ target, add, remove }) => ({ id: target.id, name: target.name, kind: target.kind, status: 'ok', added: add.length, removed: remove.length }));
}

const quote = (name) => `„${name}“`;
function names(list) {
  if (list.length === 1) return quote(list[0].name);
  if (list.length === 2) return `${quote(list[0].name)} und ${quote(list[1].name)}`;
  return `${list.length} Playlists`;
}

// Meldung nach dem Speichern: { saved, failed: [{ name, error }], ok }
// saved: was geklappt hat ("Zu „A“ hinzugefügt, aus „B“ entfernt"), auch bei Teilerfolg
export function summarize(results) {
  const added = results.filter((r) => r.status !== 'failed' && r.added > 0);
  const removed = results.filter((r) => r.status !== 'failed' && r.removed > 0);
  const already = results.filter((r) => r.status === 'noop');
  // partial: Vor dem Fehler war schon etwas angekommen (Päckchen, einzelne Titel); der nächste Versuch ergänzt nur den Rest
  const failed = results.filter((r) => r.status === 'failed').map((r) => ({ id: r.id, name: r.name, error: r.error, partial: Boolean(r.added || r.removed) }));
  const parts = [];
  if (added.length) parts.push(`Zu ${names(added)} hinzugefügt`);
  if (removed.length) parts.push(`${parts.length ? 'aus' : 'Aus'} ${names(removed)} entfernt`);
  // Beim Entfernen heißt "schon" nicht viel: nur melden, wenn nichts anderes zu sagen ist
  const stayed = already.filter((r) => r.kind !== 'new');
  if (!parts.length && !failed.length && stayed.length) parts.push(stayed.length === 1 ? `Schon in ${quote(stayed[0].name)}` : `Schon in ${stayed.length} Playlists`);
  return { saved: parts.join(', '), failed, ok: failed.length === 0 };
}

// Text für den Fehlerkasten im Dialog
export function failureText(summary) {
  const { saved, failed } = summary;
  const bad = failed.map((f) => `${quote(f.name)}: ${f.error}${f.partial ? ' (teilweise gespeichert)' : ''}`).join(' ');
  return `${saved ? `Gespeichert: ${saved}. ` : ''}Nicht gespeichert: ${bad}`;
}

// Playlists in der Reihenfolge "zuletzt geändert": erst die zuletzt in der App benutzten (recentIds), dann nach
// Datum der letzten Änderung, dann nach Name
const stamp = (list) => Date.parse(list.DateLastMediaAdded || list.DateCreated || '') || 0;
export function orderPlaylists(playlists, recentIds = []) {
  const rank = new Map(recentIds.map((id, i) => [id, i]));
  return [...playlists].sort((a, b) => {
    const ra = rank.has(a.Id) ? rank.get(a.Id) : Infinity;
    const rb = rank.has(b.Id) ? rank.get(b.Id) : Infinity;
    if (ra !== rb) return ra - rb;
    return stamp(b) - stamp(a) || String(a.Name).localeCompare(String(b.Name), 'de');
  });
}

// Nur Playlists, die dieses Konto bearbeiten darf: Freigaben von Freunden sind nur lesbar (social/shares.js)
export function editable(playlists, readOnlyIds) {
  const blocked = new Set(readOnlyIds);
  return playlists.filter((list) => !blocked.has(list.Id));
}

// Abschnitte: "Gespeichert in" (Favoriten und Playlists mit dem Titel, nach Stand beim Öffnen) und "Zuletzt
// geändert" (alle übrigen, auch die noch ungeprüften). rows: [{ id, name, search, initial, ... }]
export function sections(rows, query) {
  const shown = query.trim() ? rows.filter((row) => matches(row.search || row.name, query)) : rows;
  const saved = shown.filter((row) => row.initial === 'all' || row.initial === 'some');
  const rest = shown.filter((row) => !(row.initial === 'all' || row.initial === 'some'));
  return { saved, rest };
}

export const songsText = (n) => `${n} Titel`;

// Platz für das Popover am PC. rect: Rechteck des Ankers (oder null), view: { width, height } des Fensters.
// Das Popover liegt unter dem Anker, sonst darüber, sonst in der Fensterhöhe zentriert; es bleibt immer im Fenster.
// Ergebnis: { left, width, maxHeight } plus top (unter dem Anker) oder bottom (darüber, wächst nach oben).
export function placePopover(rect, view, { width = 340, height = 540, margin = 8, gap = 4, least = 320 } = {}) {
  const w = Math.max(0, Math.min(width, view.width - 2 * margin));
  const cap = Math.max(0, Math.min(height, view.height - 2 * margin));
  const middle = () => ({ left: Math.round((view.width - w) / 2), top: Math.max(margin, Math.round((view.height - cap) / 2)), width: w, maxHeight: cap });
  if (!rect) return middle();
  const below = view.height - rect.bottom - gap - margin;
  const above = rect.top - gap - margin;
  const enough = Math.min(height, 420);
  const down = below >= enough ? true : above >= enough ? false : below >= above;
  const room = down ? below : above;
  if (room < least) return middle();
  const left = Math.max(margin, Math.min(Math.round(rect.left + rect.width / 2 - w / 2), view.width - w - margin));
  const base = { left, width: w, maxHeight: Math.min(cap, room) };
  return down ? { ...base, top: Math.round(rect.bottom + gap) } : { ...base, bottom: Math.round(view.height - rect.top + gap) };
}
