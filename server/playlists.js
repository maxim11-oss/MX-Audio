// Alles, was Playlists in Jellyfin anlegt, ändert oder löscht, samt ihren Covern: die Routen der Oberfläche
// (/api/music/playlists…, /library-inbox), das Entfernen der Collage, die Jellyfin selbst baut, die Bilder von
// Spotify und der Zugang für den Spotify-Abgleich. Herausgelöst aus music.js, das die Teile hier hereinreicht.
import { entryFacts } from './playlistEntries.js';

const ID = /^[0-9a-f]{32}$/;

// router: der Router aus music.js (die Routen hängen direkt daran); ask, jellyfin, fail, requireJellyfin: von dort
// libraryTracks(fresh): die Bibliothek als schlanke Liste (versions.js); social: Zugang zum Dienst, nur forward
export function createPlaylists({ router, store, ask, jellyfin, fail, requireJellyfin, libraryTracks, social }) {
  // Jellyfin baut nach Änderungen an einer Playlist selbst eine Collage als Cover (immer PNG) und aktualisiert sie
  // später nicht mehr; sie verdrängt das Mosaik der App. Hochgeladene Cover (von Hand oder von Spotify, JPEG)
  // bleiben stehen. Die Collage entsteht erst kurz nach der Änderung, deshalb mehrere Versuche.
  async function dropAutoCover(id) {
    if (store.data.customCovers?.[id] || store.data.playlistCovers?.[id]) return;
    try {
      const image = await ask(`/Items/${id}/Images/Primary`, { timeout: 8000 });
      if (image.ok && /png/i.test(image.headers.get('content-type') || '')) await jellyfin(`/Items/${id}/Images/Primary`, 'DELETE');
      else await image.arrayBuffer().catch(() => null);
    } catch {
      // Ohne Collage-Entfernung bleibt nur das Jellyfin-Bild stehen, nichts geht kaputt
    }
  }
  // Ein Aufruf nach 5 s; weitere Änderungen derselben Playlist (Päckchen, mehrere Tipps) schieben ihn nach hinten
  const coverTimers = new Map();
  const dropAutoCoverSoon = (id) => {
    if (!ID.test(String(id))) return;
    clearTimeout(coverTimers.get(id));
    const timer = setTimeout(() => {
      coverTimers.delete(id);
      dropAutoCover(id);
    }, 5000);
    timer.unref?.();
    coverTimers.set(id, timer);
  };

  // Playlists, die es gleich benannt auch bei Spotify gibt, bekommen deren Bild als Cover in Jellyfin (statt der
  // Collage, die Jellyfin selbst baut). So zeigt es jedes Gerät, auch das Handy ohne Spotify. Ein Bild wird nur
  // einmal hochgeladen; ändert es sich bei Spotify, kommt das neue beim nächsten Abgleich.
  const SPOTIFY_IMAGE = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//;
  const sameName = (name) => String(name).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
  async function syncPlaylistCovers(spotifyToken) {
    if (!store.data.jellyfin?.token) return { updated: 0 };
    const token = await spotifyToken().catch(() => null);
    if (!token) return { updated: 0 };
    const lists = [];
    let next = 'https://api.spotify.com/v1/me/playlists?limit=50';
    while (next && lists.length < 1000) {
      const page = await fetch(next, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
      if (!page.ok) break;
      const data = await page.json();
      lists.push(...(data.items || []).filter(Boolean));
      next = data.next;
    }
    const mine = await jellyfin(`/Items?userId=${store.data.jellyfin.userId}&includeItemTypes=Playlist&recursive=true`, 'GET');
    const done = store.data.playlistCovers || {};
    let updated = 0;
    for (const playlist of mine?.Items || []) {
      // Ein von Hand gesetztes Cover bleibt, wie es ist
      if (store.data.customCovers?.[playlist.Id]) continue;
      const image = lists.find((list) => sameName(list.name) === sameName(playlist.Name))?.images?.[0]?.url;
      if (!image || !SPOTIFY_IMAGE.test(image) || done[playlist.Id] === image) continue;
      try {
        const picture = await fetch(image, { signal: AbortSignal.timeout(15000) });
        const type = picture.headers.get('content-type')?.split(';')[0] || '';
        if (!picture.ok || !/^image\/(jpeg|png|webp)$/.test(type)) continue;
        // Jellyfin nimmt das Bild als Base64 im Rumpf
        const upload = await ask(`/Items/${playlist.Id}/Images/Primary`, {
          method: 'POST',
          headers: { 'Content-Type': type },
          body: Buffer.from(await picture.arrayBuffer()).toString('base64'),
          timeout: 20000,
        });
        if (upload.status === 403) return { updated, error: 'Jellyfin erlaubt diesem Konto keine Bilder.' };
        if (!upload.ok) continue;
        done[playlist.Id] = image;
        updated++;
      } catch {
        // Ein einzelnes Bild, das nicht klappt, hält die übrigen nicht auf
      }
    }
    if (updated) {
      store.data.playlistCovers = done;
      store.save();
    }
    return { updated };
  }

  // Neu angelegte Playlists (Anlegen, Import, Spotify-Spiegelung) kommen in die Bibliothek der Oberfläche
  // (web/src/library.js). Der Server merkt sich ihre Kennungen, bis die Oberfläche sie abholt (POST /library-inbox).
  function noteCreated(id) {
    if (!id) return;
    store.data.libraryInbox = [...(store.data.libraryInbox || []).filter((known) => known !== id), id].slice(-200);
    store.save();
  }
  router.post('/library-inbox', (req, res) => {
    const ids = store.data.libraryInbox || [];
    if (ids.length) {
      store.data.libraryInbox = [];
      store.save();
    }
    res.json({ ids });
  });

  // Dem Dienst melden, was gerade in eine Playlist kam (Spalten „Hinzugefügt von“ und „am“, playlistEntries.js). Bremst
  // das Hinzufügen höchstens kurz und darf scheitern: Ohne Vermerk zeigt die Playlist, was sich herleiten lässt.
  const plain = (id) => String(id || '').replace(/-/g, '').toLowerCase();
  function noteEntries(playlistId, ids) {
    const work = (async () => {
      for (let i = 0; i < ids.length; i += 200) {
        await social.forward(`/v1/playlists/${plain(playlistId)}/entries`, { method: 'POST', body: { ids: ids.slice(i, i + 200).map(plain) }, timeout: 8000 });
      }
    })().catch(() => {});
    return Promise.race([work, new Promise((resolve) => setTimeout(resolve, 800))]);
  }

  // Wem die Playlist gehört und wer etwas beigetragen hat. Ohne Dienst (oder mit einem älteren) sagt Jellyfin, ob sie
  // die eigene ist: Nur der Eigentümer fehlt in ihrer Nutzerliste (siehe social/shares.js).
  async function knownEntries(id) {
    const answer = await social.forward(`/v1/playlists/${id}/entries`, { timeout: 8000 }).catch(() => null);
    if (answer?.status === 200 && answer.data?.owner) return answer.data;
    const me = store.data.jellyfin;
    const users = await jellyfin(`/Playlists/${id}/Users`).catch(() => null);
    if (!Array.isArray(users) || users.some((user) => plain(user.UserId) === plain(me.userId))) return {};
    const owner = { id: plain(me.userId), name: me.userName || '' };
    return { owner, solo: !users.some((user) => user.CanEdit), people: { [owner.id]: owner.name } };
  }

  router.get('/playlists/:id/entries', requireJellyfin, async (req, res) => {
    const { id } = req.params;
    if (!ID.test(id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    const user = store.data.jellyfin.userId;
    try {
      const [known, list, items] = await Promise.all([
        knownEntries(id),
        jellyfin(`/Items/${id}?userId=${user}`),
        jellyfin(`/Playlists/${id}/Items?userId=${user}&limit=5000&fields=DateCreated&enableImages=false&enableUserData=false`, 'GET', null, 30000),
      ]);
      res.json({ people: known.people || {}, items: entryFacts({ items: items?.Items || [], listCreated: list?.DateCreated, known }) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/playlists', requireJellyfin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => ID.test(id)).slice(0, 500) : [];
    if (!name) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      // IsPublic: false, sonst legt Jellyfin die Liste für alle Konten sichtbar an; Freunde bekommen sie über "Teilen"
      const created = await jellyfin('/Playlists', 'POST', { Name: name, Ids: ids, UserId: store.data.jellyfin.userId, MediaType: 'Audio', IsPublic: false });
      noteCreated(created?.Id);
      if (ids.length) {
        dropAutoCoverSoon(created?.Id);
        await noteEntries(created?.Id, ids);
      }
      res.json({ id: created?.Id, name });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/playlists/:id/items', requireJellyfin, async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => ID.test(id)).slice(0, 500) : [];
    if (!ID.test(req.params.id) || !ids.length) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      await jellyfin(`/Playlists/${req.params.id}/Items?ids=${ids.join(',')}&userId=${store.data.jellyfin.userId}`, 'POST');
      dropAutoCoverSoon(req.params.id);
      await noteEntries(req.params.id, ids);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/playlists/:id/rename', requireJellyfin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!ID.test(req.params.id) || !name) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      await jellyfin(`/Playlists/${req.params.id}`, 'POST', { Name: name });
      res.json({ ok: true, name });
    } catch (err) {
      fail(res, err);
    }
  });

  // Einen Eintrag der Playlist an eine andere Stelle schieben (entryId = PlaylistItemId, index ab 0)
  router.post('/playlists/:id/move', requireJellyfin, async (req, res) => {
    const entry = String(req.body?.entryId || '');
    const index = Number(req.body?.index);
    if (!ID.test(req.params.id) || !/^[0-9a-f-]{32,36}$/i.test(entry) || !Number.isInteger(index) || index < 0 || index > 100000) {
      return res.status(400).json({ error: 'Ungültige Anfrage.' });
    }
    try {
      await jellyfin(`/Playlists/${req.params.id}/Items/${entry}/Move/${index}`, 'POST');
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // Name und Beschreibung. Jellyfin will beim Speichern das ganze Item zurück, nicht nur die geänderten Felder.
  router.post('/playlists/:id/details', requireJellyfin, async (req, res) => {
    const hasName = typeof req.body?.name === 'string';
    const hasText = typeof req.body?.description === 'string';
    const name = hasName ? req.body.name.trim().slice(0, 80) : '';
    if (!ID.test(req.params.id) || (!hasName && !hasText) || (hasName && !name)) return res.status(400).json({ error: 'Die Playlist braucht einen Namen.' });
    try {
      const item = await jellyfin(`/Items/${req.params.id}?userId=${store.data.jellyfin.userId}`, 'GET');
      if (item?.Type !== 'Playlist') return res.status(400).json({ error: 'Das ist keine Playlist.' });
      if (hasName) item.Name = name;
      if (hasText) item.Overview = req.body.description.trim().slice(0, 300);
      // Felder, die das Update erwartet und die bei Playlists manchmal fehlen
      for (const key of ['LockedFields', 'Genres', 'GenreItems', 'Tags', 'Studios', 'People', 'TaggedItems']) item[key] ??= [];
      item.ProviderIds ??= {};
      await jellyfin(`/Items/${req.params.id}`, 'POST', item);
      res.json({ ok: true, name: item.Name, description: item.Overview || '' });
    } catch (err) {
      fail(res, err);
    }
  });

  // Eigenes Cover (JPEG als Base64). Wird als von Hand gesetzt gemerkt, damit der Spotify-Abgleich es nicht überschreibt.
  router.post('/playlists/:id/image', requireJellyfin, async (req, res) => {
    const data = String(req.body?.data || '').replace(/^data:image\/jpeg;base64,/, '');
    if (!ID.test(req.params.id) || data.length < 100 || data.length > 1_500_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return res.status(400).json({ error: 'Ungültiges Bild.' });
    }
    // Ein JPEG beginnt mit FF D8 FF (Base64: "/9j/"); alles andere würde Jellyfin trotzdem als Cover annehmen
    if (!data.startsWith('/9j/')) return res.status(400).json({ error: 'Das ist kein JPEG-Bild.' });
    try {
      const item = await jellyfin(`/Items/${req.params.id}?userId=${store.data.jellyfin.userId}`, 'GET');
      if (item?.Type !== 'Playlist') return res.status(400).json({ error: 'Das ist keine Playlist.' });
      const upload = await ask(`/Items/${req.params.id}/Images/Primary`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: data, timeout: 20000 });
      if (upload.status === 403) throw new Error('Jellyfin erlaubt diesem Konto keine Bilder.');
      if (!upload.ok) throw new Error(`Jellyfin meldet Fehler ${upload.status}.`);
      store.data.customCovers = { ...store.data.customCovers, [req.params.id]: true };
      store.save();
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete('/playlists/:id/image', requireJellyfin, async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      await jellyfin(`/Items/${req.params.id}/Images/Primary`, 'DELETE');
      if (store.data.customCovers?.[req.params.id]) delete store.data.customCovers[req.params.id];
      // Das Spotify-Cover darf beim nächsten Abgleich wiederkommen
      if (store.data.playlistCovers?.[req.params.id]) delete store.data.playlistCovers[req.params.id];
      store.save();
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // Löscht eine Playlist – und nur eine Playlist: Die Titel selbst bleiben in der Bibliothek
  router.delete('/playlists/:id', requireJellyfin, async (req, res) => {
    if (!ID.test(req.params.id)) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      const item = await jellyfin(`/Items/${req.params.id}?userId=${store.data.jellyfin.userId}`, 'GET');
      if (item?.Type !== 'Playlist') return res.status(400).json({ error: 'Das ist keine Playlist.' });
      await jellyfin(`/Items/${req.params.id}`, 'DELETE');
      if (store.data.imports?.[req.params.id]) {
        delete store.data.imports[req.params.id];
        store.save();
      }
      if (store.data.customCovers?.[req.params.id]) {
        delete store.data.customCovers[req.params.id];
        store.save();
      }
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete('/playlists/:id/items', requireJellyfin, async (req, res) => {
    const entries = Array.isArray(req.body?.entryIds) ? req.body.entryIds.filter((id) => /^[0-9a-f-]{32,36}$/i.test(id)).slice(0, 500) : [];
    if (!ID.test(req.params.id) || !entries.length) return res.status(400).json({ error: 'Ungültige Anfrage.' });
    try {
      await jellyfin(`/Playlists/${req.params.id}/Items?entryIds=${entries.join(',')}`, 'DELETE');
      dropAutoCoverSoon(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // Für den Spotify-Abgleich (spotifyMirror.js): Bibliothek als Liste und Playlists anlegen, lesen und ändern
  const playlists = {
    ready: () => Boolean(store.data.jellyfin),
    tracks: libraryTracks,
    all: async () => (await jellyfin(`/Items?userId=${store.data.jellyfin.userId}&includeItemTypes=Playlist&recursive=true`, 'GET', null, 30000))?.Items || [],
    // Gehört die Playlist diesem Konto? Jellyfin nennt ihre Nutzer nur dem Eigentümer und Bearbeitern; nur er fehlt darin
    own: async (id) => {
      const res = await ask(`/Playlists/${id}/Users`, { timeout: 30000 });
      if (res.status === 403 || res.status === 404) return false;
      if (!res.ok) throw new Error(`Jellyfin meldet Fehler ${res.status}.`);
      const users = await res.json();
      return Array.isArray(users) && !users.some((user) => plain(user.UserId) === plain(store.data.jellyfin.userId));
    },
    create: async (name, ids) => {
      const id = (await jellyfin('/Playlists', 'POST', { Name: name, Ids: ids, UserId: store.data.jellyfin.userId, MediaType: 'Audio', IsPublic: false }, 30000))?.Id;
      noteCreated(id);
      if (id && ids.length) await noteEntries(id, ids);
      return id;
    },
    items: async (id) => (await jellyfin(`/Playlists/${id}/Items?userId=${store.data.jellyfin.userId}&limit=10000&enableImages=false&enableUserData=false`, 'GET', null, 60000))?.Items || [],
    add: async (id, ids) => {
      await jellyfin(`/Playlists/${id}/Items?ids=${ids.join(',')}&userId=${store.data.jellyfin.userId}`, 'POST', null, 60000);
      await noteEntries(id, ids);
    },
    remove: (id, entryIds) => jellyfin(`/Playlists/${id}/Items?entryIds=${entryIds.join(',')}`, 'DELETE', null, 60000),
  };

  return { playlists, syncPlaylistCovers };
}
