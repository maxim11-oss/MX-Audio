import path from 'node:path';
import express from 'express';
import { createMemo } from './memo.js';

// Verwandte Künstler: wen dieselben Leute hören. Die Genres in Jellyfin sind dafür zu grob („Hip-Hop“ steht an fakemink
// und an reezy). Deezer gibt die Liste ohne Schlüssel heraus; hin geht nur der Künstlername.
// Jeder Künstler wird höchstens einmal im Monat gefragt; das Ergebnis (auch „kennt Deezer nicht“) steht in related.json.

const API = 'https://api.deezer.com';
const DAY = 24 * 3600 * 1000;
const KEEP = 30 * DAY;
const KEEP_MISS = 7 * DAY;
const LIMIT = 3000;
const MOST = 8; // Künstler je Anfrage
const fold = (text) => String(text || '').toLowerCase().replace(/\$/g, 's').normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');

export function createRelated(dataDir, { fetchImpl, now = Date.now } = {}) {
  const memo = createMemo(path.join(dataDir, 'related.json'), { field: 'names', limit: LIMIT, keep: (names) => (names.length ? KEEP : KEEP_MISS), now });

  async function ask(route) {
    // Teststand (test/ui): MX_NO_RELATED=1 verhindert jede echte Anfrage nach außen
    if (typeof process !== 'undefined' && process.env?.MX_NO_RELATED) throw new Error('Deezer ist abgeschaltet.');
    const res = await (fetchImpl || fetch)(`${API}/${route}`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`Deezer antwortet mit ${res.status}`);
    const data = await res.json();
    // Zu viele Anfragen meldet Deezer mit Status 200 und einem error-Feld
    if (!Array.isArray(data?.data)) throw new Error(data?.error?.message || 'Deezer antwortet anders als erwartet');
    return data.data;
  }

  // Namen der verwandten Künstler, der ähnlichste zuerst
  async function find(name) {
    const key = fold(name);
    if (!key) return [];
    try {
      return await memo.get(key, async () => {
        const hits = (await ask(`search/artist?${new URLSearchParams({ q: name, limit: '10' })}`)).filter((hit) => fold(hit.name) === key);
        // Gleicher Name mehrmals: der bekannteste
        const best = hits.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0];
        return best ? (await ask(`artist/${best.id}/related?limit=40`)).map((one) => one.name).filter((one) => one && fold(one) !== key) : [];
      });
    } catch (err) {
      // Ein alter Stand ist besser als keiner
      const names = memo.old(key);
      if (names?.length) return names;
      throw err;
    }
  }

  const router = express.Router();
  // wait=700: höchstens so viele Millisekunden warten. Was länger braucht, kommt leer zurück, wird aber fertig geholt
  // und gemerkt, das nächste Mal ist es da.
  // ?artist=A&artist=B → { related: [[…], […]] } in derselben Reihenfolge, leer für alles, was nicht zu holen war
  router.get('/', async (req, res) => {
    const names = [].concat(req.query.artist || []).slice(0, MOST).map((name) => String(name).slice(0, 200));
    const wait = Number(req.query.wait);
    let timer = null;
    const late = wait > 0 ? new Promise((resolve) => (timer = setTimeout(resolve, Math.min(wait, 15000), []))) : null;
    const related = await Promise.all(names.map((name) => {
      const found = find(name).catch(() => []);
      return late ? Promise.race([found, late]) : found;
    }));
    clearTimeout(timer);
    res.json({ related });
  });
  return { find, router };
}
