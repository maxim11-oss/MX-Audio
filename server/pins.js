import express from 'express';

// Angeheftetes am Jellyfin-Konto: Die Oberfläche merkt sich ihre Liste im Gerät (web/src/pins.js) und gleicht sie
// über diese Route mit dem Vergleichsdienst am Server ab (social, Route /pins). So sieht jedes Gerät, auf dem man
// sich mit demselben Konto anmeldet, dieselbe angeheftete Bibliothek. Ohne Dienst bleibt alles wie bisher
// (available: false) und die Liste gilt nur auf diesem Gerät.
export function createPins(social) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  async function ask(res, options) {
    try {
      const data = await social?.call('/pins', { timeout: 10000, ...options });
      // null: kein Dienst gefunden oder keine Anmeldung
      res.json(data ? { available: true, ...data } : { available: false });
    } catch (err) {
      // Ein älterer Dienst kennt /pins nicht: dann eben nur auf diesem Gerät
      if (err.status === 404) return res.json({ available: false });
      res.status(502).json({ error: err.message });
    }
  }

  router.get('/', (req, res) => ask(res, {}));
  // Live-Abgleich: wartet beim Dienst, bis Pins oder Bibliothek des Kontos einen anderen Stand haben als die
  // genannten (höchstens etwa 25 s). available: false bei einem Dienst ohne diese Route.
  router.get('/wait', async (req, res) => {
    const stamp = (value) => (Number.isFinite(Number(value)) ? Math.floor(Number(value)) : 0);
    const query = new URLSearchParams({ pins: String(stamp(req.query.pins)), library: String(stamp(req.query.library)) });
    try {
      const data = await social?.call(`/sync/wait?${query}`, { timeout: 40000 });
      res.json(data ? { available: true, ...data } : { available: false });
    } catch (err) {
      if (err.status === 404) return res.json({ available: false });
      res.status(502).json({ error: err.message });
    }
  });
  router.put('/', (req, res) => {
    if (!Array.isArray(req.body?.pins)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    return ask(res, { method: 'PUT', body: { pins: req.body.pins } });
  });

  return router;
}
