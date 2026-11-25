import express from 'express';

// Die Bibliothek am Jellyfin-Konto (nur, was man selbst hinzugefügt hat): Die Oberfläche merkt sich ihre Liste im
// Gerät (web/src/library.js) und gleicht sie über diese Route mit dem Vergleichsdienst am Server ab (social, Route
// /library), genau wie bei den Pins (server/pins.js). Ohne Dienst bleibt alles wie bisher (available: false) und die
// Liste gilt nur auf diesem Gerät.
export function createLibrary(social) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  async function ask(res, options) {
    try {
      const data = await social?.call('/library', { timeout: 10000, ...options });
      // null: kein Dienst gefunden oder keine Anmeldung
      res.json(data ? { available: true, ...data } : { available: false });
    } catch (err) {
      // Ein älterer Dienst kennt /library nicht: dann eben nur auf diesem Gerät
      if (err.status === 404) return res.json({ available: false });
      res.status(502).json({ error: err.message });
    }
  }

  router.get('/', (req, res) => ask(res, {}));
  router.put('/', (req, res) => {
    if (!Array.isArray(req.body?.items)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    return ask(res, { method: 'PUT', body: { items: req.body.items } });
  });

  return router;
}
