// Welcher offene Dialog liegt oben? Android-Zurück schloss den letzten in DOM-Reihenfolge. Mit Portalen ist das nicht
// unbedingt der zuletzt geöffnete (Audit 15.12., Punkt 8). Reihenfolge: Der Fokus steckt im obersten modalen Dialog
// (die darunter sind inert), sonst die höchste Öffnungsnummer (markOpened), sonst der letzte im DOM.
let opened = 0;
export function markOpened(dialog) {
  if (dialog?.dataset) dialog.dataset.opened = String(++opened);
}

export function topDialog(open, active) {
  const list = [...(open || [])];
  if (!list.length) return null;
  const holder = active?.closest?.('dialog[open]');
  if (holder && list.includes(holder)) return holder;
  let best = list[list.length - 1];
  let stamp = -1;
  for (const dialog of list) {
    const n = Number(dialog.dataset?.opened);
    if (Number.isFinite(n) && n > stamp) {
      stamp = n;
      best = dialog;
    }
  }
  return best;
}
