// Zufall und Reihenfolge beim Umziehen der Wiedergabe auf ein anderes Gerät (player/useRemote.js)
import { castWindow } from './devicesClaim.js';

// Was mit umzieht: der Ausschnitt der Warteschlange, ob Zufall an ist, und bei Zufall die Reihenfolge ohne ihn: order
// nennt die Stellen der Warteschlange in dieser Reihenfolge. So lässt sich Zufall am anderen Gerät wieder ausschalten.
export function castState({ queue, index, shuffle, order }, limit, map) {
  const part = castWindow(queue, index, limit, (t) => {
    const track = map(t);
    return track && { track, qid: t.qid };
  });
  if (!part) return null;
  const place = new Map(shuffle ? order.map((t, n) => [t.qid, n]) : []);
  const rank = (entry) => place.get(entry.qid) ?? Infinity;
  return {
    queue: part.queue.map((entry) => entry.track),
    index: part.index,
    shuffle,
    // Was in der alten Reihenfolge fehlt, bleibt am Ende in der jetzigen
    ...(shuffle && { order: part.queue.map((_, n) => n).sort((a, b) => rank(part.queue[a]) - rank(part.queue[b]) || a - b) }),
  };
}

// Gegenstück beim Empfänger: die Reihe ohne Zufall; ohne brauchbare Angabe die Reihe selbst
export const plainOrder = (list, order) => (Array.isArray(order) && order.length === list.length && order.every((n) => list[n]) ? order.map((n) => list[n]) : list);
