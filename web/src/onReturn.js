// Die App oder das Fenster kommt nach vorn: ruft fn einmal, auch wenn focus und visibilitychange beide kommen.
// focus allein zählt mit, denn am PC ändert ein Fensterwechsel die Sichtbarkeit nicht. Liefert die Absage.
const TOGETHER_MS = 1000;

export function onReturn(fn) {
  let last = -Infinity;
  const back = () => {
    // Wer zwischendurch weg war, kommt auch nach kurzer Zeit wirklich zurück
    if (document.visibilityState !== 'visible') last = -Infinity;
    else if (Date.now() - last >= TOGETHER_MS) {
      last = Date.now();
      fn();
    }
  };
  window.addEventListener('focus', back);
  document.addEventListener('visibilitychange', back);
  return () => {
    window.removeEventListener('focus', back);
    document.removeEventListener('visibilitychange', back);
  };
}
