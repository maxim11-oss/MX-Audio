// Reihenfolge ohne Zufall (orderRef in player/useQueue.js), damit Zufall-Aus sie wiederherstellen kann.
// „Als Nächstes“ gehört dort direkt hinter den laufenden Titel, nicht ans Ende (Audit 15.12., Punkt 5: Schaltete man
// Zufall aus, landete der gewählte Titel ganz hinten). Steht der laufende Titel nicht in der Reihenfolge, ans Ende.
export function orderWithNext(order, current, tracks) {
  const at = current ? order.indexOf(current) : -1;
  if (at === -1) return [...order, ...tracks];
  return [...order.slice(0, at + 1), ...tracks, ...order.slice(at + 1)];
}
