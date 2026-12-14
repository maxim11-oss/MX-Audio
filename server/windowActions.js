// Ein langsamer Start soll einem inzwischen laufenden Spiel nicht den Fokus nehmen.
export function launchMode({ hidden, requested, platform, elapsed }) {
  if (requested) return 'show';
  if (hidden) return 'tray';
  return platform === 'win32' && elapsed > 1.5 ? 'inactive' : 'show';
}

// Manche Maustreiber liefern denselben Befehl zweimal. Ein Richtungswechsel zählt sofort.
export function mouseNavigation(history, clock = () => performance.now()) {
  let previousDirection;
  let previousAt = -Infinity;
  return (event, command) => {
    if (command !== 'browser-backward' && command !== 'browser-forward') return;
    event.preventDefault();
    const now = clock();
    if (command === previousDirection && now - previousAt < 100) return;
    previousAt = now;
    previousDirection = command;
    if (command === 'browser-backward' && history.canGoBack()) history.goBack();
    if (command === 'browser-forward' && history.canGoForward()) history.goForward();
  };
}
