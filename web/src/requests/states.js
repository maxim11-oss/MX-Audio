// Was die Oberfläche zu einer eigenen Anfrage sagt (Einträge von /requests/mine, Stand aus social/requestState.js). Ohne Netz.
import { albumKey, plain, sameArtist } from '../../../social/requestState.js';

// Kurzes Wort für den Stand. Ohne bekannten Fortschritt steht keine Zahl da
export function stateLabel(entry) {
  if (entry.state === 'loading') return Number.isFinite(entry.progress) ? `Lädt, ${Math.round(entry.progress * 100)} %` : 'Lädt';
  return { importing: 'Wird einsortiert', here: 'Da', problem: 'Problem' }[entry.state] || 'Angefragt';
}

// Die eigene Anfrage zu einem Album, erst über die Kennung, sonst über Künstler und Name
export function requestFor(list, { id, artist, title }) {
  const byId = id && (list || []).find((entry) => entry.id === id);
  if (byId || !title) return byId || null;
  const own = (list || []).filter((entry) => entry.kind !== 'artist' && sameArtist(entry.artist, artist));
  return own.find((entry) => plain(entry.title) === plain(title)) || own.find((entry) => albumKey(entry.title) === albumKey(title)) || null;
}

// Angekommen, aber noch nicht gemeldet
export const arrived = (list) => (list || []).filter((entry) => entry.state === 'here' && !entry.seen && entry.itemId);

// Der Hinweis dazu: { text, view } ; view null: mehrere, dann führt er zu den Anfragen
export function arrivalNotice(entries) {
  if (!entries.length) return null;
  if (entries.length > 1) return { text: `${entries.length} Anfragen von dir sind jetzt da.`, view: null };
  const [entry] = entries;
  const text = entry.kind === 'artist' ? `Neue Musik von ${entry.title} ist jetzt da.` : `„${entry.title}“${entry.artist ? ` von ${entry.artist}` : ''} ist jetzt da.`;
  return { text, view: viewOf(entry) };
}
export const viewOf = (entry) => ({ type: 'album', id: entry.itemId, name: entry.kind === 'artist' ? '' : entry.title });
