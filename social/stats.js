// Hörstatistik aus dem Jellyfin-Plugin „Playback Reporting": für ein Konto und im Vergleich aller Konten.
// Läuft an zwei Stellen: in der App (ein Admin-Konto darf direkt fragen) und im Vergleichsdienst neben
// Jellyfin, der für alle anderen Konten fragt. Deshalb kommt die Datei ohne fremde Pakete aus.

export const RANGES = { 7: 7, 14: 14, 30: 30, 60: 60, 90: 90, 365: 365, all: null };
// Kurz angespielte Titel zählen nicht; kaputte Längen im Protokoll werden auf 10 Minuten begrenzt
const SECONDS = '(CASE WHEN PlayDuration > 600 THEN 600 ELSE PlayDuration END)';
const ID = /^[0-9a-f]{32}$/;

const failure = (message, status) => Object.assign(new Error(message), { status });

// request(pfad, init) fragt Jellyfin und bringt Adresse und Anmeldung selbst mit
export function createStats(request) {
  // Ein einzelner Serverfehler von Jellyfin soll die Auswertung nicht kippen: einmal neu versuchen
  async function jf(pathname, init) {
    const first = await request(pathname, init);
    if (first.status < 500) return first;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return request(pathname, init);
  }

  async function usage(sql) {
    const upstream = await jf('/user_usage_stats/submit_custom_query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ CustomQueryString: sql, ReplaceUserId: false }),
    });
    if (!upstream.ok) {
      throw failure(
        upstream.status === 404 ? 'In Jellyfin fehlt das Plugin „Playback Reporting“.' : upstream.status === 403 ? 'Die Statistik braucht ein Jellyfin-Konto mit Administratorrechten.' : `Jellyfin meldet Fehler ${upstream.status}.`,
        upstream.status
      );
    }
    return (await upstream.json()).results || [];
  }

  async function itemsById(ids, userId) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 150) {
      const query = new URLSearchParams({ userId, ids: ids.slice(i, i + 150).join(','), limit: '150' });
      const upstream = await jf(`/Items?${query}`);
      if (!upstream.ok) continue;
      for (const item of (await upstream.json()).Items) found.set(item.Id, item);
    }
    return found;
  }

  // „Woche“ und „2 Wochen“ beginnen am Montag ('weekday 1': der nächste Montag, heute eingeschlossen), alles andere
  // zählt die letzten Tage
  const since = (days) => {
    if (!days) return '';
    const start = days === 7 || days === 14 ? `'-6 days', 'weekday 1', '-${days - 7} days'` : `'-${days - 1} days'`;
    return ` AND DateCreated >= datetime('now', 'localtime', 'start of day', ${start})`;
  };

  // ── Ein Konto ──
  const ownCache = new Map();
  async function own(userId, range) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const days = RANGES[range];
    const key = `${userId}:${range}`;
    const cached = ownCache.get(key);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.data;

    const where = `FROM PlaybackActivity WHERE ItemType = 'Audio' AND UserId = '${userId}' AND PlayDuration >= 20` + since(days);
    const [totals, perDay, heat, top] = await Promise.all([
      usage(`SELECT COUNT(*), SUM(${SECONDS}), COUNT(DISTINCT ItemId), COUNT(DISTINCT date(DateCreated)), MIN(date(DateCreated)) ${where}`),
      usage(`SELECT date(DateCreated), COUNT(*), SUM(${SECONDS}) ${where} GROUP BY 1 ORDER BY 1`),
      usage(`SELECT strftime('%w', DateCreated), strftime('%H', DateCreated), SUM(${SECONDS}) ${where} GROUP BY 1, 2`),
      usage(`SELECT ItemId, COUNT(*), SUM(${SECONDS}) ${where} GROUP BY 1 ORDER BY 2 DESC LIMIT 600`),
    ]);

    const items = await itemsById(top.map((row) => row[0]), userId);
    const tracks = [];
    const artists = new Map();
    const albums = new Map();
    for (const [id, plays, seconds] of top) {
      const item = items.get(id);
      if (!item) continue; // inzwischen aus der Bibliothek gelöscht
      const count = Number(plays);
      // Pro Titel zählt höchstens seine echte Länge je Wiedergabe
      const length = item.RunTimeTicks ? item.RunTimeTicks / 1e7 : 600;
      const time = Math.min(Number(seconds), count * length);
      if (tracks.length < 60) tracks.push({ item, plays: count });
      // Dem Künstler des Titels zugerechnet, wie es auch Last.fm tut
      const artist = item.ArtistItems?.[0] || item.AlbumArtists?.[0];
      if (artist) {
        const entry = artists.get(artist.Id) || { id: artist.Id, name: artist.Name, plays: 0, seconds: 0 };
        entry.plays += count;
        entry.seconds += time;
        artists.set(artist.Id, entry);
      }
      if (item.AlbumId) {
        const entry = albums.get(item.AlbumId) || { id: item.AlbumId, name: item.Album, artist: item.AlbumArtist || '', hasImage: Boolean(item.AlbumPrimaryImageTag), plays: 0, seconds: 0 };
        entry.plays += count;
        entry.seconds += time;
        albums.set(item.AlbumId, entry);
      }
    }
    const topArtists = [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 40);
    const artistItems = await itemsById(topArtists.map((a) => a.id), userId);
    for (const artist of topArtists) artist.hasImage = Boolean(artistItems.get(artist.id)?.ImageTags?.Primary);

    const row = totals[0] || [];
    const data = {
      range,
      days,
      plays: Number(row[0] || 0),
      seconds: Number(row[1] || 0),
      tracks: Number(row[2] || 0),
      activeDays: Number(row[3] || 0),
      since: row[4] || null,
      perDay: perDay.map(([date, plays, seconds]) => ({ date, plays: Number(plays), seconds: Number(seconds) })),
      heat: heat.map(([weekday, hour, seconds]) => ({ weekday: Number(weekday), hour: Number(hour), seconds: Number(seconds) })),
      topTracks: tracks,
      topArtists,
      topAlbums: [...albums.values()].sort((a, b) => b.plays - a.plays).slice(0, 40),
    };
    ownCache.set(key, { at: Date.now(), data });
    return data;
  }

  // ── Alle Konten nebeneinander ──
  // Von jedem Titel nur, was der Vergleich zeigt. Die Bibliothek ist für alle dieselbe, also wird gemerkt.
  const known = new Map();
  async function describe(ids, userId) {
    const missing = ids.filter((id) => !known.has(id));
    if (missing.length) {
      const items = await itemsById(missing, userId);
      if (known.size > 30000) known.clear();
      for (const id of missing) {
        const item = items.get(id);
        const artist = item?.ArtistItems?.[0] || item?.AlbumArtists?.[0];
        known.set(
          id,
          item
            ? { id, name: item.Name, artist: item.Artists?.[0] || item.AlbumArtist || artist?.Name || '', artistId: artist?.Id || null, artistName: artist?.Name || '', albumId: item.AlbumId || null, hasImage: Boolean(item.AlbumPrimaryImageTag) }
            : null
        );
      }
    }
  }

  // Die Zahlen eines Zeitraums ändern sich langsam, was gerade läuft dagegen ständig
  const cached = (store, key, ttl, load) => {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = load();
    store.set(key, { at: Date.now(), value });
    value.catch(() => store.get(key)?.value === value && store.delete(key));
    return value;
  };
  const periods = new Map();
  const live = new Map();

  const period = (range, userId) =>
    cached(periods, range, 60 * 1000, async () => {
      const where = `FROM PlaybackActivity WHERE ItemType = 'Audio' AND PlayDuration >= 20` + since(RANGES[range]);
      const [totals, perItem] = await Promise.all([
        usage(`SELECT UserId, COUNT(*), SUM(${SECONDS}), COUNT(DISTINCT ItemId), COUNT(DISTINCT date(DateCreated)) ${where} GROUP BY 1`),
        usage(`SELECT UserId, ItemId, COUNT(*) ${where} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20000`),
      ]);
      await describe([...new Set(perItem.map((row) => row[1]))], userId);
      const people = new Map();
      for (const [id, plays, seconds, tracks, activeDays] of totals) {
        people.set(id, { plays: Number(plays), seconds: Number(seconds), tracks: Number(tracks), activeDays: Number(activeDays), items: new Map(), artists: new Map() });
      }
      for (const [id, itemId, plays] of perItem) {
        const person = people.get(id);
        const item = known.get(itemId);
        if (!person || !item) continue;
        person.items.set(itemId, Number(plays));
        if (item.artistId) person.artists.set(item.artistId, (person.artists.get(item.artistId) || 0) + Number(plays));
      }
      return people;
    });

  const now = (userId) =>
    cached(live, 'now', 10 * 1000, async () => {
      const [users, sessions, last] = await Promise.all([
        jf('/Users').then((res) => (res.ok ? res.json() : Promise.reject(failure(`Jellyfin meldet Fehler ${res.status}.`, res.status)))),
        jf('/Sessions?activeWithinSeconds=300')
          .then((res) => (res.ok ? res.json() : []))
          .catch(() => []),
        // Wie lange der letzte Titel her ist, rechnet die Datenbank aus: Sie führt die Ortszeit des Servers
        usage(`SELECT UserId, ItemId, CAST(strftime('%s', 'now', 'localtime') - strftime('%s', MAX(DateCreated)) AS INTEGER) FROM PlaybackActivity WHERE ItemType = 'Audio' GROUP BY 1`),
      ]);
      const playing = new Map();
      for (const session of sessions) {
        const item = session.NowPlayingItem;
        if (item?.Type !== 'Audio' || !session.UserId) continue;
        const entry = { itemId: item.Id, paused: Boolean(session.PlayState?.IsPaused) };
        if (!playing.has(session.UserId) || !entry.paused) playing.set(session.UserId, entry);
      }
      const recent = new Map(last.map(([id, itemId, seconds]) => [id, { itemId, secondsAgo: Math.max(0, Number(seconds) || 0) }]));
      await describe([...new Set([...playing.values(), ...recent.values()].map((entry) => entry.itemId))], userId);
      return { users: users.filter((user) => !user.Policy?.IsDisabled).map((user) => ({ id: user.Id, name: user.Name })), playing, recent };
    });

  const nowEntry = (latest, current) =>
    latest && track(latest.itemId) ? { item: track(latest.itemId), playing: Boolean(current), paused: Boolean(current?.paused), secondsAgo: latest.secondsAgo } : null;

  // Was ein Konto gerade hört oder zuletzt gehört hat (Profil eines Freundes); null, wenn nichts bekannt ist
  async function nowOf(userId) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const { playing, recent } = await now(userId);
    const current = playing.get(userId);
    return nowEntry(current ? { ...current, secondsAgo: 0 } : recent.get(userId), current);
  }

  // Die letzten 20 gehörten Titel eines Kontos, neueste zuerst
  async function recent(userId) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const rows = await usage(`SELECT ItemId, DateCreated FROM PlaybackActivity WHERE ItemType = 'Audio' AND UserId = '${userId}' AND PlayDuration >= 20 ORDER BY DateCreated DESC LIMIT 20`);
    await describe([...new Set(rows.map((row) => row[0]))], userId);
    return rows.map(([id, at]) => ({ track: track(id), at })).filter((entry) => entry.track);
  }

  // Wie ähnlich zwei hören: der Winkel zwischen ihren Künstlern, die Wurzel dämpft Dauerschleifen
  function match(mine, theirs) {
    if (!mine.size || !theirs.size) return null;
    let dot = 0;
    let a = 0;
    let b = 0;
    for (const [id, plays] of mine) {
      a += plays;
      if (theirs.has(id)) dot += Math.sqrt(plays * theirs.get(id));
    }
    for (const plays of theirs.values()) b += plays;
    return Math.round((dot / Math.sqrt(a * b)) * 100);
  }
  const both = (mine, theirs) =>
    [...mine]
      .filter(([id]) => theirs.has(id))
      .map(([id, plays]) => ({ id, mine: plays, theirs: theirs.get(id) }))
      .sort((x, y) => Math.min(y.mine, y.theirs) - Math.min(x.mine, x.theirs) || y.mine + y.theirs - (x.mine + x.theirs));
  const track = (id) => {
    const item = known.get(id);
    return item && { id, name: item.name, artist: item.artist, albumId: item.albumId, hasImage: item.hasImage };
  };
  const artistNames = () => new Map([...known.values()].filter((item) => item?.artistId).map((item) => [item.artistId, item.artistName]));

  // hidden: Konten, die ihre Hördaten nicht teilen. Das eigene Konto sieht sich immer.
  // hideNow: Konten mit showNow=false; ihr Eintrag hat kein now-Feld
  async function compare(userId, range, hidden = new Set(), hideNow = new Set()) {
    if (!ID.test(userId)) throw failure('Unerwartete Benutzerkennung.', 500);
    const [people, { users, playing, recent }] = await Promise.all([period(range, userId), now(userId)]);
    const names = artistNames();
    const empty = { plays: 0, seconds: 0, tracks: 0, activeDays: 0, items: new Map(), artists: new Map() };
    const me = people.get(userId) || empty;

    const list = users
      .filter((user) => user.id === userId || (!hidden.has(user.id) && recent.has(user.id)))
      .map((user) => {
        const person = people.get(user.id) || empty;
        const isMe = user.id === userId;
        const current = playing.get(user.id);
        const latest = current ? { ...current, secondsAgo: 0 } : recent.get(user.id);
        const top = [...person.items].sort((a, b) => b[1] - a[1])[0];
        return {
          id: user.id,
          name: user.name,
          me: isMe,
          plays: person.plays,
          seconds: person.seconds,
          tracks: person.tracks,
          activeDays: person.activeDays,
          topArtists: [...person.artists]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([id, plays]) => ({ id, name: names.get(id) || '', plays })),
          topTrack: top ? { ...track(top[0]), plays: top[1] } : null,
          ...(hideNow.has(user.id) ? {} : { now: nowEntry(latest, current) }),
          match: isMe ? null : match(me.artists, person.artists),
          shared: isMe
            ? null
            : {
                artists: both(me.artists, person.artists)
                  .slice(0, 8)
                  .map((entry) => ({ ...entry, name: names.get(entry.id) || '' })),
                tracks: both(me.items, person.items)
                  .slice(0, 6)
                  .map((entry) => ({ ...track(entry.id), mine: entry.mine, theirs: entry.theirs })),
              },
        };
      })
      .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays || a.name.localeCompare(b.name));
    // Top-Songs mit Freunden: die Titel aller sichtbaren Konten zusammengezählt, mit wer sie gehört hat
    const together = new Map();
    for (const user of list) {
      for (const [itemId, plays] of (people.get(user.id) || empty).items) {
        const entry = together.get(itemId) || { plays: 0, listeners: [] };
        entry.plays += plays;
        entry.listeners.push({ id: user.id, name: user.name, plays });
        together.set(itemId, entry);
      }
    }
    const group = {
      tracks: together.size,
      top: [...together]
        .sort((a, b) => b[1].plays - a[1].plays)
        .slice(0, 10)
        .map(([id, entry]) => ({ ...track(id), plays: entry.plays, listeners: entry.listeners.sort((a, b) => b.plays - a.plays) }))
        .filter((entry) => entry.name),
    };
    return { range, days: RANGES[range], users: list, group };
  }

  return { own, compare, nowOf, recent };
}
