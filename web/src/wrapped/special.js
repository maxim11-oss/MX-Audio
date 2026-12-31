import { api } from '../api.js';
import { sleep } from '../util.js';

const KEEP = 10 * 60 * 1000;
let known = new Map();
// Nach dem Abmelden oder Blockieren gilt nichts Gemerktes mehr, auch keine Antwort, die noch unterwegs ist
export const forgetExtras = () => { known = new Map(); };

// Beim Einstieg die Auswertung vorwärmen, beim Start noch einmal fragen. Kommt die Antwort unterwegs nicht gleich,
// gilt die vom Einstieg. Ohne sie wartet der Start kurz, dann läuft er ohne diese Szenen: Die Liste steht damit fest.
export async function storyExtras(range) {
  const memory = known;
  const old = memory.get(range);
  const spare = old && Date.now() - old.at < KEEP ? old.data : null;
  const request = api('/music/special?range=' + range).then((data) => {
    if (data?.range !== range) return null;
    memory.set(range, { at: Date.now(), data });
    return data;
  }).catch(() => null);
  return (await Promise.race([request, sleep(spare ? 150 : 1500)])) || spare || {};
}
