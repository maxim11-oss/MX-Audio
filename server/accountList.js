import express from 'express';

// Listen am Jellyfin-Konto (Angeheftetes, Bibliothek): Die Oberfläche merkt sich ihre Liste im Gerät (web/src/pins.js,
// web/src/library.js) und gleicht sie über diese Routen mit dem Vergleichsdienst am Server ab (social). So sieht jedes
// Gerät mit demselben Konto dieselbe Liste. Ohne Dienst, ohne Anmeldung und bei einem älteren Dienst, der die Route
// nicht kennt (404), gilt sie nur auf diesem Gerät: available: false.
export async function askAccount(social, res, pathname, options) {
  try {
    const data = await social?.call(pathname, options);
    res.json(data ? { available: true, ...data } : { available: false });
  } catch (err) {
    if (err.status === 404) return res.json({ available: false });
    res.status(502).json({ error: err.message });
  }
}

// name: Route beim Dienst, field: Name der Liste in Anfrage und Antwort
export function accountList(social, name, field) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/', (req, res) => askAccount(social, res, `/${name}`, { timeout: 10000 }));
  router.put('/', (req, res) => {
    const list = req.body?.[field];
    if (!Array.isArray(list)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    return askAccount(social, res, `/${name}`, { timeout: 10000, method: 'PUT', body: { [field]: list } });
  });
  return router;
}
