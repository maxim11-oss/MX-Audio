// Freunde, Chat und Profil: Die App reicht /social/* an /v1/* des Vergleichsdienstes (social/) durch, mit dem
// Token des angemeldeten Kontos. Status und JSON kommen unverändert zurück. Die Routen tragen den vollen Pfad
// ein, weil der Express-Ersatz der Handy-App bei use() keinen Pfad-Präfix kennt (web/src/native/node/express.js).
//
// Abweichungen von "unverändert", beide zum Schutz der Oberfläche:
//  - 429 bekommt zusätzlich das Feld retryAfter (Sekunden) im JSON, weil die Handy-App keine Kopfzeilen sieht;
//    in Electron steht Retry-After außerdem als Kopfzeile.
//  - 401 des Dienstes wird zu 403 {error:'social_unauthorized'}: ein 401 unter /music/* würde in web/src/api.js
//    sonst "app:jellyfin-rejected" auslösen und die App abmelden.
//  - Fehlt der Dienst oder ist er zu alt (oder antwortet nicht): 503 {error:'social_unavailable'}.

import { publicAddress } from '../social/linkAddress.js';

// Erlaubt sind nur bekannte Wurzeln und Pfadteile aus harmlosen Zeichen, nie ".." oder Sonderzeichen
const ALLOWED = /^\/(me|users|friends|blocks|profiles|threads|shares|unread|jam|jams|playlists|links)(\/[A-Za-z0-9_-]+)*$/;
const ROOT_LENGTH = '/social'.length;

function queryString(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) for (const one of [].concat(value)) params.append(key, String(one));
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function mountFriends(router, { social, requireJellyfin, base = () => '' }) {
  const unavailable = (res) => res.status(503).json({ error: 'social_unavailable' });

  const handler = (method) => async (req, res) => {
    const pathname = req.path.slice(ROOT_LENGTH);
    if (!ALLOWED.test(pathname)) return res.status(404).json({ error: 'Unbekannte Anfrage.' });
    // Der Long-Poll im Chat wartet bis zu 25 s
    const timeout = /\/wait$/.test(pathname) ? 40000 : 15000;
    let body = method === 'GET' || method === 'DELETE' ? undefined : req.body && Object.keys(req.body).length ? req.body : {};
    // Ein öffentlicher Link beginnt mit der Jellyfin-Adresse. Eine Adresse im Heimnetz verlässt die App dafür nicht.
    if (method === 'POST' && pathname === '/links') body = { ...body, address: publicAddress(base()) };
    let result;
    try {
      result = await social.forward('/v1' + pathname + queryString(req.query), {
        method,
        body,
        timeout,
      });
    } catch {
      return unavailable(res);
    }
    if (!result) return unavailable(res);
    let { status, data } = result;
    if (status === 401) return res.status(403).json({ error: 'social_unauthorized' });
    if (status === 429) {
      const seconds = Math.max(1, Number.parseInt(result.retryAfter, 10) || 1);
      res.set('Retry-After', String(seconds));
      data = { ...(data && typeof data === 'object' ? data : {}), retryAfter: seconds };
    }
    return res.status(status).json(data ?? {});
  };

  router.get('/social/*rest', requireJellyfin, handler('GET'));
  router.post('/social/*rest', requireJellyfin, handler('POST'));
  router.put('/social/*rest', requireJellyfin, handler('PUT'));
  router.delete('/social/*rest', requireJellyfin, handler('DELETE'));
}
