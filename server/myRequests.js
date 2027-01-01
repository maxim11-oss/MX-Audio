import { createRequestBook, libraryLookup } from '../social/requestBook.js';

// Die eigenen Anfragen bei Lidarr und ihr Stand. Geführt werden sie beim Vergleichsdienst am Server (social/requestBook.js),
// damit jedes Gerät des Kontos sie sieht. Kennt der Dienst das noch nicht oder fehlt er, führt die App dieselbe Liste auf
// dem Gerät; sobald ein neuer Dienst läuft, wandert sie dorthin.
//
// own(): ob in dieser App selbst ein Lidarr eingetragen ist. Dann kennt der Dienst es womöglich nicht, und den Stand
// bei Lidarr fragt die App.
export function createMyRequests({ store, social, library, lidarr, own }) {
  const user = () => store.data.jellyfin?.userId || null;
  // Jellyfin über den Zugang dieses Kontos; der Pfad kommt fertig mit Abfrage
  const get = async (route) => {
    const url = new URL(route, 'http://x');
    const answer = await library?.(url.pathname.slice(1), Object.fromEntries(url.searchParams));
    if (!answer) throw new Error('Nicht angemeldet.');
    return answer;
  };
  // Erst beim Benutzen: store.data kann beim Abmelden ein neues Objekt bekommen
  let book = null;
  let bookData = null;
  const device = () => {
    const data = (store.data.requested ||= {});
    if (data !== bookData) {
      bookData = data;
      book = createRequestBook({ data, save: () => store.save(), lidarr, library: libraryLookup(get) });
    }
    return book;
  };
  const waiting = () => (user() ? device().entries(user()) : []);

  // Der Dienst, null, wenn es ihn nicht gibt oder er die Route nicht kennt. Wirft, wenn er gerade nicht antwortet
  async function ask(route, options) {
    try {
      return (await social?.call(route, { timeout: 30000, ...options })) ?? null;
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  // Was auf dem Gerät liegt, zum Dienst bringen. Liefert, ob es dort angekommen ist
  async function handOver(timeout) {
    const entries = waiting();
    if (!entries.length) return true;
    const open = entries.filter((entry) => !entry.hereAt);
    if (open.length && !(await ask('/requests', { method: 'POST', body: { requests: open }, timeout }))) return false;
    for (const entry of entries) device().remove(user(), entry.id);
    return true;
  }

  // Nach einer gelungenen Anfrage. Erst aufs Gerät, dann zum Dienst: So geht sie bei einem Aussetzer nicht verloren.
  // Scheitert nie, die Anfrage selbst ist ja durch.
  async function note(entry) {
    if (!user()) return;
    try {
      await device().add(user(), entry, { look: false });
      await handOver(8000);
    } catch {
      // Beim nächsten Abruf der Liste
    }
  }

  async function list() {
    if (!user()) return [];
    let remote;
    try {
      remote = (await handOver(15000)) ? await ask('/requests') : null;
    } catch (err) {
      // Dienst gerade weg: Was nur hier liegt, ist immer noch richtig
      if (!waiting().length) throw err;
      remote = null;
    }
    if (!Array.isArray(remote?.requests)) return device().list(user());
    return own() ? device().inspect(remote.requests) : remote.requests;
  }

  // Unter /mine in den Router der Anfragen (requests.js). Einzeln statt als eigener Router: Der Ersatz für Express auf dem
  // Handy (web/src/native/node/express.js) kennt keine Router mit Vorsilbe
  function mount(router) {
    const fail = (res, err) => res.status(502).json({ error: err.message });
    router.get('/mine', async (req, res) => {
      try {
        res.json({ requests: await list() });
      } catch (err) {
        fail(res, err);
      }
    });
    router.post('/mine/seen', async (req, res) => {
      const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).slice(0, 300);
      try {
        if (user()) device().seen(user(), ids);
        await ask('/requests/seen', { method: 'POST', body: { ids } });
        res.json({ ok: true });
      } catch (err) {
        fail(res, err);
      }
    });
    router.delete('/mine/:id', async (req, res) => {
      const id = String(req.params.id);
      if (!/^[0-9a-f-]{36}$/.test(id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
      try {
        if (user()) device().remove(user(), id);
        await ask(`/requests/${id}`, { method: 'DELETE' });
        res.json({ ok: true });
      } catch (err) {
        fail(res, err);
      }
    });
  }

  return { mount, note, list };
}
