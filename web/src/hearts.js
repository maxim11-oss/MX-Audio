// Herz (Favoriten), von Grund auf neu (18.12.2026, Maxims „Like-Button geht immer noch nicht, mach den Code neu“).
// Ohne React, damit es sich direkt testen lässt; useFavorites.js hängt es nur an die Oberfläche.
//
// Zwei Quellen:
//   list  die Favoriten von Jellyfin (alle Versionen, Abfrage in offline.js)
//   mine  was dieses Gerät gesetzt hat: Id → { on, item, seq, savedAt } (savedAt null: Antwort steht noch aus)
// Ein Eintrag in mine gilt, bis Jellyfin ihn bestätigt. Widerspricht eine Liste, die erst nach dem Speichern
// abgefragt wurde, hat Jellyfin das Wort (anderes Gerät); eine Liste, die schon vorher unterwegs war, zählt nicht.
// Vorher wurde bei jedem Neuladen alles Gemerkte verworfen; kam die Liste noch ohne den neuen Titel, sprang das
// Herz zurück auf grau, obwohl es gespeichert war.
// Gespeichert wird der Reihe nach (Klick-Reihenfolge), damit „an, aus“ schnell hintereinander nicht vertauscht ankommt.
// Derselbe Song auf Single und Album (sameSong.js): Hat eine Version ein Herz, ist der Song gespeichert; Entfernen
// trifft jede Version, Setzen genau den gedrückten Titel.
import { versionIndex } from './sameSong.js';

const JELLYFIN_ID = /^[0-9a-f]{32}$/;

// onLike(id): jemand hat gerade ein Herz gesetzt (nicht: eine Liste kam an)
export function createHearts({ save, load, onLike, now = Date.now, grace = 5000 }) {
  let list = null; // Jellyfin-Einträge mit Herz, null = noch nicht geladen
  let complete = false; // Liste vollständig (nicht mehr Favoriten als geladen)
  let index = versionIndex(null);
  const mine = new Map();
  const listeners = new Set();
  let seq = 0;
  let chain = Promise.resolve();
  let loading = null;
  let version = 0;

  function rebuild() {
    const base = (list || []).filter((it) => mine.get(it.Id ?? it.id)?.on !== false);
    const have = new Set(base.map((it) => it.Id ?? it.id));
    const extra = [...mine.values()].filter((m) => m.on && m.item && !have.has(m.item.id)).map((m) => m.item);
    index = versionIndex([...base, ...extra], { known: list !== null && complete });
  }
  function emit() {
    rebuild();
    version++;
    for (const fn of listeners) fn();
  }

  function state(item) {
    const outside = item.spotify || item.local;
    const m = mine.get(item.id);
    const own = m ? m.on : outside || !index.known ? Boolean(item.favorite) : index.has(item.id);
    const others = outside ? [] : index.others(item);
    return { own, others, shown: own || others.length > 0 };
  }

  async function refresh() {
    const started = now();
    const data = await load();
    list = data?.Items || [];
    complete = !(data?.TotalRecordCount > list.length);
    const onServer = new Set(list.map((it) => it.Id ?? it.id));
    for (const [id, m] of mine) {
      // Spotify-Titel stehen nicht in der Jellyfin-Liste, ungespeicherte warten auf ihre Antwort
      if (!JELLYFIN_ID.test(id) || m.savedAt === null || !complete) continue;
      const agrees = onServer.has(id) === m.on;
      if (agrees || m.savedAt + grace <= started) mine.delete(id);
    }
    emit();
  }
  // Mehrere Aufrufe kurz hintereinander teilen sich eine Abfrage; wer während einer laufenden fragt, bekommt danach
  // eine frische (die laufende kann den neuesten Stand noch nicht kennen)
  let again = false;
  function reload() {
    if (loading) {
      again = true;
      return loading;
    }
    loading = refresh()
      .catch(() => {})
      .finally(() => {
        loading = null;
        if (again) {
          again = false;
          reload();
        }
      });
    return loading;
  }

  // wanted: fest setzen statt umschalten. Liefert { ok, wanted, failed, error }.
  function toggle(item, wanted) {
    const s = state(item);
    const on = wanted ?? !s.shown;
    const ids = on ? [item.id] : [item.id, ...s.others];
    const mark = ++seq;
    const before = new Map(ids.map((id) => [id, mine.get(id)]));
    for (const id of ids) mine.set(id, { on, item: id === item.id ? item : mine.get(id)?.item, seq: mark, savedAt: null });
    if (on) onLike?.(item.id);
    emit();
    const job = chain.then(async () => {
      const results = await Promise.allSettled(ids.map((id) => save(id, on, item)));
      const failed = ids.filter((_, i) => results[i].status === 'rejected');
      for (const id of ids) {
        const m = mine.get(id);
        if (m?.seq !== mark) continue; // inzwischen wieder gedrückt: der neuere Druck zählt
        if (failed.includes(id)) {
          if (before.get(id)) mine.set(id, before.get(id));
          else mine.delete(id);
        } else m.savedAt = now();
      }
      emit();
      const error = failed.length ? results.find((r) => r.status === 'rejected').reason : null;
      return { ok: !failed.length, wanted: on, failed, saved: ids.length - failed.length, error };
    });
    chain = job.catch(() => {});
    return job;
  }

  // Nur den Stand setzen, ohne Anfrage (wer das aufruft, hat schon gespeichert)
  function mark(ids, on) {
    const at = now();
    for (const id of Array.isArray(ids) ? ids : [ids]) mine.set(id, { on, item: mine.get(id)?.item, seq: ++seq, savedAt: at });
    emit();
  }

  return {
    state,
    isFavorite: (item) => Boolean(item) && state(item).shown,
    toggle,
    mark,
    reload,
    loaded: () => list !== null,
    version: () => version,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
