// Hinweise nacheinander: Es gibt nur eine Stelle dafür (toast.js), ein zweiter verdrängte den ersten. Ist die App nicht zu
// sehen, warten sie, bis wake() kommt.
// Ein Hinweis: { text, open, shown? }; shown() läuft, sobald er steht
export function createNotices({ visible, show, ms, later = setTimeout }) {
  const waiting = [];
  let busy = false;
  function next() {
    if (busy || !waiting.length || !visible()) return;
    const one = waiting.shift();
    busy = true;
    show(one);
    one.shown?.();
    later(() => {
      busy = false;
      next();
    }, ms + 500);
  }
  return {
    add(one) {
      waiting.push(one);
      next();
    },
    wake: next,
  };
}
