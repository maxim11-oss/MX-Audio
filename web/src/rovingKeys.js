// Pfeiltasten für Reiter (role="tab") und Auswahlgruppen (role="radio") nach WAI-ARIA:
// ←/↑ und →/↓ springen zum vorigen/nächsten Eintrag (rundum), Pos1/Ende zum ersten/letzten.
// Der Eintrag wird fokussiert und gleich ausgewählt (click), wie bei nativen Radiogruppen.
// Nutzung: <div role="tablist" onKeyDown={rovingKeys}> … <button role="tab" tabIndex={on ? 0 : -1}>
// Nur der gewählte Eintrag hat tabIndex 0, so landet Tab einmal in der Gruppe statt auf jedem Eintrag.
const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function rovingKeys(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const step = STEP[e.key];
  if (!step && e.key !== 'Home' && e.key !== 'End') return;
  const items = [...e.currentTarget.querySelectorAll('[role="tab"], [role="radio"]')]
    .filter((el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true');
  const at = items.indexOf(document.activeElement);
  if (at < 0 || !items.length) return;
  e.preventDefault();
  e.stopPropagation();
  const next = e.key === 'Home' ? items[0]
    : e.key === 'End' ? items[items.length - 1]
    : items[(at + step + items.length) % items.length];
  next.focus();
  if (next !== items[at]) next.click();
}
