// Welche Ziele die Navigationstasten (Pfeile, Pos1, Ende, Bild auf/ab) selbst brauchen. Dort darf der globale
// Tastenhandler (useKeyboard.js) sie nicht abfangen, sonst bewegt sich der Regler nicht und der Titel spult.
const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

const OWNERS = [
  'input[type="range"]',
  'input[type="radio"]',
  'input:not([type="checkbox"], [type="button"], [type="submit"])',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="separator"]',
  '[role="listbox"]',
  '[role="option"]',
  '[role="menu"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="tablist"]',
  '[role="radiogroup"]',
].join(', ');

export const isNavKey = (key) => NAV_KEYS.has(key);

// true: Das Ziel (oder ein Vorfahre wie Reiterleiste, Radiogruppe, Menü) bedient diese Taste selbst
export function ownsNavKey(target, key) {
  if (!NAV_KEYS.has(key)) return false;
  return Boolean(target?.closest?.(OWNERS));
}
