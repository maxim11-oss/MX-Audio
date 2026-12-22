// Postausgang des Chats: Ein geschriebener Text steht sofort im Verlauf und geht im Hintergrund raus, einer nach dem
// anderen, damit die Reihenfolge stimmt. Scheitert einer, warten er und alle danach auf „Erneut senden“. Der Ausgang
// lebt außerhalb der Ansicht: Wer den Chat verlässt, während noch etwas unterwegs ist, verliert nichts.
// key trennt Konto und Freund. Eintrag: { key, text, at, after, state: 'sending' | 'failed', error }
//   after  Nummer der letzten bekannten Nachricht beim Abschicken (alles danach kann die eigene Nachricht sein)

export function createOutbox(send, now = Date.now) {
  const boxes = new Map(); // key → [Eintrag]
  const running = new Set();
  const listeners = new Set();
  const NONE = [];
  let turn = 0;
  const put = (key, list) => {
    if (list.length) boxes.set(key, list);
    else boxes.delete(key);
    listeners.forEach((fn) => fn());
  };
  const get = (key) => boxes.get(key) || NONE;

  async function run(key, friendId) {
    if (running.has(key)) return;
    running.add(key);
    let entry;
    while ((entry = get(key).find((e) => e.state === 'sending'))) {
      const { id } = entry;
      try {
        const sent = await send(friendId, entry.text);
        // Diese Nummer ist vergeben: Ein zweiter, gleicher Text dahinter darf sie nicht für seine eigene halten
        const number = Number(sent?.id) || 0;
        put(key, get(key).filter((e) => e.id !== id).map((e) => (number > e.after ? { ...e, after: number } : e)));
      } catch (error) {
        put(key, get(key).map((e) => (e.state === 'sending' ? { ...e, state: 'failed', error } : e)));
      }
    }
    running.delete(key);
  }

  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get,
    add(key, friendId, text, after = 0) {
      // Hängt noch etwas fest, stellt sich der neue Text dahinter an und beides geht zusammen noch einmal raus
      put(key, [...get(key).map((e) => ({ ...e, state: 'sending', error: null })), { id: `neu-${++turn}`, text, at: now(), after, state: 'sending', error: null }]);
      return run(key, friendId);
    },
    retry(key, friendId) {
      put(key, get(key).map((e) => ({ ...e, state: 'sending', error: null })));
      return run(key, friendId);
    },
    // Doch angekommen, nur die Antwort ging verloren: nicht noch einmal senden
    arrived(key, ids) {
      const left = get(key).filter((e) => !(e.state === 'failed' && ids.has(e.id)));
      if (left.length !== get(key).length) put(key, left);
    },
    drop(key) {
      put(key, get(key).filter((e) => e.state !== 'failed'));
    },
  };
}

// Welche Nachricht des Dienstes gehört zu welchem Eintrag im Ausgang? Der Dienst kann schneller sein als die Antwort auf
// das Senden (Long-Poll), dann stünde der Text kurz doppelt da. Ergebnis: Nummer der Nachricht → id des Eintrags.
export function arrivals(entries, messages, friendId) {
  const out = new Map();
  for (const entry of entries) {
    const hit = messages.find((m) => m.id > entry.after && m.from !== friendId && m.type === 'text' && !m.wrapped && m.text === entry.text && !out.has(m.id));
    if (hit) out.set(hit.id, entry.id);
  }
  return out;
}
