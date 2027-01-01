import express from 'express';
import { askAccount } from './accountList.js';

// Gedächtnis der Empfehlungen (web/src/taste.js) am Jellyfin-Konto, über den Vergleichsdienst (social/taste.js)
export function createTaste(social) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/', (req, res) => askAccount(social, res, '/taste', { timeout: 10000 }));
  router.post('/', (req, res) => {
    const events = req.body?.events;
    if (!Array.isArray(events)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    return askAccount(social, res, '/taste', { timeout: 10000, method: 'POST', body: { events } });
  });
  return router;
}

// Wiedergaben je Künstler, die nicht zählen sollen: { name klein geschrieben → Anzahl }, für die Vorschläge nach Last.fm
export async function quietArtists(social) {
  const data = await social?.call('/taste', { timeout: 5000 }).catch(() => null);
  const out = new Map();
  for (const { n, a } of Object.values(data?.tracks || {})) if (n && a) out.set(a.toLowerCase(), (out.get(a.toLowerCase()) || 0) + n);
  return out;
}
// Last.fm-Künstlerliste ohne diese Wiedergaben, neu geordnet
export function withoutQuiet(artists, quiet) {
  if (!quiet.size) return artists;
  return artists
    .map((artist) => ({ ...artist, playcount: Number(artist.playcount) - (quiet.get(String(artist.name).toLowerCase()) || 0) }))
    .filter((artist) => artist.playcount > 0)
    .sort((a, b) => b.playcount - a.playcount);
}
