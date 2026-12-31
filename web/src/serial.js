// Nie zwei Läufe zugleich: Wer während eines Laufs ruft, bekommt den laufenden, und danach folgt genau ein weiterer (gap ms
// später). Fehler von run gehen an den Aufrufer.
export function serial(run, gap = 0) {
  let running = null;
  let again = false;
  return function start(...args) {
    if (running) {
      again = true;
      return running;
    }
    running = run(...args).finally(() => {
      running = null;
      if (!again) return;
      again = false;
      if (gap) setTimeout(start, gap);
      else start();
    });
    return running;
  };
}
