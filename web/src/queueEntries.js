// Einträge der Warteschlange mit eigener Kennung (qid) und die Änderungen an Reihe und Stelle (Audit 15.12., Punkt 5).
// Vorher wurden Einträge über das Titelobjekt erkannt: Stand derselbe Titel zweimal in der Reihe (etwa „Als Nächstes“
// auf einen schon eingereihten Titel), verwechselten Zufall-Aus und „Rückgängig“ nach dem Leeren die beiden. Jetzt
// bekommt jeder Eintrag beim Einreihen eine Kopie mit eigener qid; das Titelobjekt selbst bleibt unverändert.
// Reihe und Stelle ändern sich immer zusammen in einem Schritt (state = { queue, index }), damit eine Stelle nie zu
// einer älteren Reihe passt.

let counter = 0;
const nextQid = () => `q${Date.now().toString(36)}${(counter++).toString(36)}`;

// Immer neue Einträge, auch wenn der Titel schon in der Reihe steht
export const fresh = (tracks) => tracks.map((t) => ({ ...t, qid: nextQid() }));

// Eine Reihe von außen (gespeicherter Stand, anderes Gerät, ältere Aufrufer): Einträge ohne qid oder mit einer qid,
// die in dieser Reihe schon vorkam, bekommen eine neue. Eindeutige Einträge bleiben dasselbe Objekt.
export function withIds(list) {
  const seen = new Set();
  let changed = false;
  const out = list.map((t) => {
    if (t && t.qid && !seen.has(t.qid)) {
      seen.add(t.qid);
      return t;
    }
    changed = true;
    const copy = { ...t, qid: nextQid() };
    seen.add(copy.qid);
    return copy;
  });
  return changed ? out : list;
}

const clampIndex = (index, length) => (length ? Math.max(-1, Math.min(index, length - 1)) : -1);
const atLeastStart = (index) => (index === -1 ? 0 : index);

// Ans Ende
export function appendEntries(state, entries) {
  if (!entries.length) return state;
  return { queue: [...state.queue, ...entries], index: atLeastStart(state.index) };
}

// An eine Stelle einfügen (Als Nächstes: index + 1, Jam: hinter frühere Wünsche); die Stelle des laufenden bleibt
export function insertEntries(state, at, entries) {
  if (!entries.length) return state;
  const where = Math.max(0, Math.min(at, state.queue.length));
  const queue = [...state.queue.slice(0, where), ...entries, ...state.queue.slice(where)];
  const index = state.index === -1 ? 0 : where <= state.index ? state.index + entries.length : state.index;
  return { queue, index };
}

// Entfernen; der laufende Titel bleibt
export function removeEntry(state, at) {
  if (at === state.index || at < 0 || at >= state.queue.length) return state;
  const queue = state.queue.filter((_, n) => n !== at);
  return { queue, index: at < state.index ? state.index - 1 : state.index };
}

// Verschieben; der laufende Titel bleibt, wo er ist (die Stelle zeigt weiter auf ihn)
export function moveEntry(state, from, to) {
  const { queue, index } = state;
  if (from === to || from === index || from < 0 || to < 0 || from >= queue.length) return state;
  const next = [...queue];
  const [moved] = next.splice(from, 1);
  next.splice(Math.min(to, next.length), 0, moved);
  const current = queue[index];
  return { queue: next, index: current ? next.indexOf(current) : index };
}

// Kommende Titel weg, der laufende und die Vergangenheit bleiben
export const dropUpcoming = (state) => (state.index + 1 >= state.queue.length ? state : { queue: state.queue.slice(0, state.index + 1), index: state.index });

// „Rückgängig“ nach dem Leeren: die Einträge hinter den Eintrag `afterQid` zurück, außer denen, die schon wieder da sind
export function restoreAfter(state, afterQid, entries) {
  const at = state.queue.findIndex((t) => t.qid === afterQid);
  if (at === -1) return state;
  const have = new Set(state.queue.map((t) => t.qid));
  const back = entries.filter((t) => !have.has(t.qid));
  return back.length ? insertEntries(state, at + 1, back) : state;
}

// Zufall an: der laufende zuerst, der Rest gemischt
export function shuffleOn(state, shuffled) {
  const current = state.queue[state.index];
  if (!current) return state;
  return { queue: [current, ...shuffled(state.queue.filter((_, i) => i !== state.index))], index: 0 };
}

// Zufall aus: die Reihenfolge ohne Zufall (order) für alle Einträge, die noch da sind, danach die übrigen in ihrer
// jetzigen Reihenfolge. Die Stelle zeigt weiter auf denselben Eintrag, auch wenn der Titel mehrmals vorkommt.
export function shuffleOff(state, order) {
  const current = state.queue[state.index];
  if (!current) return state;
  const byQid = new Map(state.queue.map((t) => [t.qid, t]));
  const used = new Set();
  const restored = [];
  for (const t of order) {
    if (byQid.has(t.qid) && !used.has(t.qid)) {
      used.add(t.qid);
      restored.push(byQid.get(t.qid));
    }
  }
  for (const t of state.queue) if (!used.has(t.qid)) restored.push(t);
  return { queue: restored, index: Math.max(0, restored.findIndex((t) => t.qid === current.qid)) };
}

// „Als Nächstes“ in der Reihenfolge ohne Zufall: direkt hinter den laufenden Eintrag, sonst ans Ende
export function orderWithNext(order, current, entries) {
  const at = current ? order.findIndex((t) => t.qid === current.qid) : -1;
  if (at === -1) return [...order, ...entries];
  return [...order.slice(0, at + 1), ...entries, ...order.slice(at + 1)];
}

// Weiter auf einen anderen Eintrag mit demselben Titel (derselbe Titel zweimal in der Reihe): Die Id bleibt gleich, trotzdem
// beginnt er von vorn. Kam eine ganz neue Reihe (prev steht nicht mehr drin), entscheidet, wer sie gesetzt hat.
export const sameTrackAgain = (prev, track, queue) =>
  Boolean(prev && track) && prev.id === track.id && prev.qid !== track.qid && queue.some((t) => t.qid === prev.qid);

export const startState = (queue, index) => {
  const list = withIds(queue || []);
  return { queue: list, index: clampIndex(index, list.length) };
};
