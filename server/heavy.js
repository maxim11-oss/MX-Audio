// Schwere Vollabfragen an Jellyfin (die ganze Bibliothek, 15–20 s Rechenzeit dort) laufen nacheinander, nie zwei
// zugleich: Solange eine läuft, antwortet Jellyfin auf alles andere (Cover, Listen, Streams) 1–3 s langsamer.
// Eine Arbeit, die sich aufhängt, hält die Schlange höchstens so lange auf.
const HOLD = 2 * 60 * 1000;
const startedAt = Date.now();

// Millisekunden seit dem Start dieses Prozesses (die Oberfläche feuert in den ersten Sekunden ~25 Anfragen)
export const sinceStart = () => Date.now() - startedAt;

export function createHeavy(hold = HOLD) {
  let tail = Promise.resolve();
  return function heavy(job) {
    const run = tail.then(job);
    tail = Promise.race([run.catch(() => {}), new Promise((resolve) => setTimeout(resolve, hold).unref?.())]);
    return run;
  };
}

// Eine Schlange für den ganzen Server (index.js reicht sie an die Arbeiten weiter)
export const heavy = createHeavy();
