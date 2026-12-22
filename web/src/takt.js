// Ein Takt, der nur weckt, wenn etwas fällig ist: Statt alle paar hundert Millisekunden nachzusehen, ob es schon so weit
// ist, wird bis zum nächsten Termin geschlafen. Jeder Zeitgeber weckt am Handy den Prozessor, auch wenn er nichts tut.
//   nextIn()  Millisekunden bis zum nächsten Termin, null oder Infinity: keiner (bis plan() wieder gerufen wird)
//   tick()    erledigt, was fällig ist
// plan() nach jeder Änderung rufen, die einen Termin verschiebt (Ansicht offen, Dienst gefunden, App sichtbar).
// MIN_MS schützt vor einem Kreislauf, falls tick() etwas Fälliges liegen lässt.
export const MIN_MS = 250;

export function createTakt({ nextIn, tick, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  let stopped = false;
  function plan() {
    clearTimer(timer);
    timer = null;
    if (stopped) return;
    const wait = nextIn();
    if (wait === null || wait === Infinity) return;
    timer = setTimer(() => {
      timer = null;
      if (stopped) return;
      try {
        tick();
      } finally {
        plan();
      }
    }, Math.max(MIN_MS, wait));
  }
  return {
    plan,
    stop() {
      stopped = true;
      clearTimer(timer);
      timer = null;
    },
  };
}

// Eine Pause, die sich vorzeitig beenden lässt: wake() weckt den Wartenden sofort
export function createPause() {
  let done = null;
  return {
    wait: (ms) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => done?.(), ms);
        done = () => {
          clearTimeout(timer);
          done = null;
          resolve();
        };
      }),
    wake: () => done?.(),
  };
}
