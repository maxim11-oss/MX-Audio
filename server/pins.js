import { accountList, askAccount } from './accountList.js';

// Angeheftetes am Jellyfin-Konto, dazu der Live-Abgleich für Pins und Bibliothek
export function createPins(social) {
  const router = accountList(social, 'pins', 'pins');
  // Wartet beim Dienst, bis Pins oder Bibliothek des Kontos einen anderen Stand haben als die genannten (höchstens
  // etwa 25 s)
  router.get('/wait', (req, res) => {
    const stamp = (value) => (Number.isFinite(Number(value)) ? Math.floor(Number(value)) : 0);
    const query = new URLSearchParams({ pins: String(stamp(req.query.pins)), library: String(stamp(req.query.library)) });
    return askAccount(social, res, `/sync/wait?${query}`, { timeout: 40000 });
  });
  return router;
}
