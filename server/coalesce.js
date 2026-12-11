// Gleiche Anfragen, die gleichzeitig laufen, teilen sich eine Anfrage an Jellyfin (die Oberfläche fragt beim Start
// dieselben Listen mehrfach). Das Ergebnis wird nicht über das Ende der Anfrage hinaus gemerkt.
// join(key, start) liefert { result, shared, leave }:
//   result  Promise mit dem Ergebnis von start(signal)
//   shared  () => true, sobald außer dem ersten noch jemand dazugekommen ist (dann gehört das Ergebnis nicht einem allein)
//   leave   der Aufrufer braucht das Ergebnis nicht mehr (Verbindung weg); erst wenn alle gegangen sind, bricht
//           die Anfrage an Jellyfin ab, vorher läuft sie für die anderen weiter
export function createCoalescer() {
  const running = new Map();
  function join(key, start) {
    let entry = running.get(key);
    if (!entry) {
      const controller = new AbortController();
      entry = { users: 0, joined: 0, controller, promise: null };
      const self = entry;
      // Aus der Liste, bevor jemand das Ergebnis bekommt: wer danach fragt, startet neu
      self.promise = Promise.resolve()
        .then(() => start(controller.signal))
        .finally(() => {
          self.done = true;
          if (running.get(key) === self) running.delete(key);
        });
      // Ein Ergebnis, das niemand mehr abholt (alle weg), darf nicht als unbehandelt gelten
      self.promise.catch(() => {});
      running.set(key, entry);
    }
    const mine = entry;
    mine.users++;
    mine.joined++;
    let left = false;
    return {
      result: mine.promise,
      shared: () => mine.joined > 1,
      leave() {
        if (left) return;
        left = true;
        if (--mine.users > 0) return;
        if (running.get(key) === mine) running.delete(key);
        if (!mine.done) mine.controller.abort();
      },
    };
  }
  return { join, size: () => running.size };
}
