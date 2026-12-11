import express from 'express';

// Die Wunschliste eines Imports in ihrer ursprünglichen Reihenfolge: jeder Eintrag mit Titel, Künstler, Album
// und, wenn er in der Bibliothek liegt, der Id des Titels. So bleiben fehlende Titel an ihrem Platz sichtbar.
// Gemerkt wird sie auf dem Gerät (für unterwegs und ohne Dienst) und beim Vergleichsdienst am Server
// (social/wishlists.js): Nur so sehen sie andere Geräte und alle, mit denen die Playlist geteilt ist.

const ID = /^[0-9a-f]{32}$/;
// Erst nach den ersten 60 s: Beim Start geht schon genug an Jellyfin und den Vergleichsdienst
const START_DELAY = 70_000;
const INTERVAL = 6 * 60 * 60 * 1000;

export function createWishlists(store, social) {
  const local = (id) => store.data.imports?.[id] || null;
  function remember(id, entry) {
    store.data.imports = { ...store.data.imports, [id]: { ...local(id), ...entry } };
    store.save();
  }
  const ask = (id, options) => social.call(`/wishlists/${id}`, { timeout: 8000, ...options });

  // Gleicht Gerät und Server ab und liefert { items, canEdit }. Ohne Dienst, ohne Netz oder mit einem älteren
  // Dienst gilt, was auf dem Gerät liegt.
  async function reconcile(id) {
    let remote = null;
    try {
      remote = await ask(id);
      const mine = local(id);
      // Welcher Stand gewinnt, entscheidet der Dienst; er antwortet mit dem gültigen
      if (remote?.canEdit && mine && mine.at > remote.at) remote = await ask(id, { method: 'PUT', body: { at: mine.at, items: mine.items } });
    } catch {
      // nicht erreichbar
    }
    if (remote?.at && remote.at !== local(id)?.at) remember(id, { at: remote.at, items: remote.items });
    return { items: local(id)?.items || [], canEdit: remote?.canEdit ?? true };
  }

  // Alles, was auf diesem Gerät liegt, zum Server bringen: auch Playlists, die seit dem Import niemand geöffnet hat
  async function syncAll() {
    for (const id of Object.keys(store.data.imports || {})) await reconcile(id);
  }
  const later = () => syncAll().catch(() => {});
  setTimeout(later, START_DELAY).unref?.();
  setInterval(later, INTERVAL).unref?.();

  const router = express.Router();
  router.get('/:id', async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Ungültige Liste.' });
    return res.json(await reconcile(req.params.id));
  });
  router.put('/:id', async (req, res) => {
    const input = req.body?.items;
    if (!ID.test(req.params.id) || !Array.isArray(input) || input.length > 5000) return res.status(400).json({ error: 'Ungültige Liste.' });
    const items = input.map((entry) => ({
      title: String(entry?.title || '').slice(0, 300),
      artist: String(entry?.artist || '').slice(0, 300),
      album: String(entry?.album || '').slice(0, 300),
      id: ID.test(entry?.id) ? entry.id : null,
    }));
    remember(req.params.id, { at: Date.now(), items });
    await reconcile(req.params.id);
    return res.json({ ok: true });
  });

  return { router, syncAll };
}
