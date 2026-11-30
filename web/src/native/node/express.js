// Ersatz für Express auf dem Handy: Dort läuft der Server-Teil (server/) in der App-Oberfläche selbst, und
// eine Anfrage an /api ist ein Funktionsaufruf statt eines Netzwerkzugriffs. Abgedeckt ist nur, was die
// Router in server/ benutzen: get, post, put, delete und use, Platzhalter wie :id und *rest, req.query,
// req.body, req.params sowie res.status, res.json, res.set.

function compile(pattern) {
  const names = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        names.push(part.slice(1));
        return '([^/]+)';
      }
      if (part.startsWith('*')) {
        names.push(part.slice(1));
        return '(.+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}/?$`), names };
}

export function Router() {
  const layers = [];
  const add = (method) => (pattern, ...handlers) => {
    layers.push({ method, ...compile(pattern), handlers });
    return router;
  };
  const router = {
    get: add('GET'),
    post: add('POST'),
    put: add('PUT'),
    delete: add('DELETE'),
    use(...handlers) {
      layers.push({ method: null, regex: null, names: [], handlers });
      return router;
    },
    // Führt eine Anfrage durch die Stationen dieses Routers; ruft done(), wenn keine antwortet
    handle(req, res, done) {
      const steps = [];
      for (const layer of layers) {
        if (layer.method && layer.method !== req.method) continue;
        let params = {};
        if (layer.regex) {
          const match = layer.regex.exec(req.path);
          if (!match) continue;
          params = Object.fromEntries(layer.names.map((name, i) => [name, decodeURIComponent(match[i + 1])]));
        }
        for (const handler of layer.handlers) steps.push({ handler, params });
      }
      let at = 0;
      const next = (err) => {
        if (err) return done(err);
        if (res.finished) return undefined;
        const step = steps[at++];
        if (!step) return done();
        req.params = step.params;
        try {
          const result = step.handler(req, res, next);
          if (result && typeof result.catch === 'function') result.catch(done);
        } catch (thrown) {
          done(thrown);
        }
        return undefined;
      };
      next();
    },
  };
  return router;
}

// Eine Antwort, die nicht über HTTP geht: Sie landet in resolve
export function createResponse(resolve) {
  const res = {
    statusCode: 200,
    headers: {},
    finished: false,
    // locals.fresh: Die Daten gehören nur dieser Antwort (frisch geparst, nirgends gemerkt). Dann entfällt die
    // Kopie unten, die bei großen Playlists am Handy länger dauert als Parsen und Anreichern zusammen.
    locals: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    set(name, value) {
      if (typeof name === 'object') Object.assign(res.headers, name);
      else res.headers[name.toLowerCase()] = value;
      return res;
    },
    json(data) {
      if (res.finished) return res;
      res.finished = true;
      // Sonst wie über HTTP: eine eigene Kopie, damit die Oberfläche nie gemerkte Objekte des Server-Teils verändert
      const copy = data === undefined ? null : res.locals.fresh ? data : JSON.parse(JSON.stringify(data));
      resolve({ status: res.statusCode, data: copy });
      return res;
    },
    end() {
      return res.json(null);
    },
    on() {
      return res;
    },
  };
  return res;
}

const json = () => (req, res, next) => next();

export default { Router, json };
