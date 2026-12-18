// Zurück- und Vor-Taste der Maus in der Desktop-App (Maxim 18.12.: „geht 2 Tabs zurück“).
// Ein Druck kam auf zwei Wegen an: als Fensterbefehl (app-command in main.js) und als Maustaste in der Seite, die
// Chromium selbst als Zurück ausführen kann. Manche Treiber schicken dazu denselben Befehl doppelt. Jetzt läuft alles
// hier durch: Die Seite unterdrückt Chromiums eigenes Blättern, main.js reicht seinen Befehl nur weiter, und derselbe
// Befehl innerhalb von gap Millisekunden zählt einmal. Ein Richtungswechsel zählt sofort.
export function createMouseNav({ back, forward, clock = () => performance.now(), gap = 350 }) {
  let last = null;
  let at = -Infinity;
  return (direction) => {
    if (direction !== 'back' && direction !== 'forward') return false;
    const now = clock();
    if (direction === last && now - at < gap) return false;
    last = direction;
    at = now;
    (direction === 'back' ? back : forward)();
    return true;
  };
}

// Maustasten 3 (zurück) und 4 (vor) in der Seite
export const mouseDirection = (button) => (button === 3 ? 'back' : button === 4 ? 'forward' : null);

export function installMouseNav(target = window) {
  const go = createMouseNav({ back: () => target.history.back(), forward: () => target.history.forward() });
  const swallow = (e) => {
    const direction = mouseDirection(e.button);
    if (!direction) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'mouseup') go(direction);
  };
  for (const type of ['mousedown', 'mouseup', 'auxclick']) target.addEventListener(type, swallow, true);
  // main.js ruft das beim Fensterbefehl auf
  target.mxMouseNav = go;
  return go;
}
