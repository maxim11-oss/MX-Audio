import { fromAlbum, fromPlaylist } from './playsFrom.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cover, jf } from './api.js';
import { Cover } from './Cover.jsx';
import { Icon } from './icons.jsx';
import { useNarrow } from './narrow.js';
import { toTrack, usePlayerActions } from './player.jsx';

// Ein Regal auf der Startseite. Am Handy bleibt es bei Überschrift und Inhalt wie bisher. Am PC steht die
// Überschrift links, rechts "Alle anzeigen"; der Inhalt (ein Raster) zeigt nur eine Zeile und klappt auf Wunsch
// zum vollen Raster auf (siehe home-search.css).
export function Shelf({ title, children }) {
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(true);
  const body = useRef(null);

  // Gibt es hinter der ersten Zeile noch Karten? Nur dann braucht es "Alle anzeigen". Gemessen wird beim Aufbau,
  // bei geänderter Größe (ResizeObserver) und wenn Karten dazukommen oder wegfallen (MutationObserver), nicht
  // mehr bei jedem Zeichnen: Das Lesen von scrollHeight erzwingt jedes Mal eine Layout-Berechnung.
  useLayoutEffect(() => {
    const root = body.current;
    if (narrow || open || !root) return undefined;
    let grid = null;
    let frame = 0;
    const measure = () => {
      const now = root.firstElementChild;
      if (now !== grid) {
        if (grid) resize.unobserve(grid);
        grid = now;
        if (grid) resize.observe(grid);
      }
      if (grid) setMore(grid.scrollHeight > grid.clientHeight + 1);
    };
    const resize = new ResizeObserver(measure);
    // Änderungen im Inhalt höchstens einmal je Bild auswerten
    const later = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    const change = new MutationObserver(later);
    measure();
    change.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      change.disconnect();
      resize.disconnect();
    };
  }, [narrow, open]);

  if (narrow) {
    return (
      <>
        <h2 className="section-title">{title}</h2>
        {children}
      </>
    );
  }
  return (
    <section className={open ? 'hs-shelf open' : 'hs-shelf'}>
      <div className="hs-head">
        <h2 className="hs-title">{title}</h2>
        {(more || open) && (
          <button className="hs-all" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Weniger anzeigen' : 'Alle anzeigen'}
          </button>
        )}
      </div>
      <div className="hs-body" ref={body}>
        {children}
      </div>
    </section>
  );
}

const TRACK_SORT = 'ParentIndexNumber,IndexNumber,SortName';

// Schnellzugriff am PC: Kacheln mit Cover links, beim Überfahren ein Abspielknopf rechts
export function QuickTiles({ tiles, open }) {
  const { playTracks } = usePlayerActions();
  const [busy, setBusy] = useState(null);
  // Vier Spalten brauchen volle Reihen: 8 oder 4 Kacheln, sonst paarweise
  const count = tiles.length >= 8 ? 8 : tiles.length >= 4 ? 4 : tiles.length - (tiles.length % 2);
  const shown = tiles.slice(0, count);

  const play = async (tile) => {
    setBusy(tile.id);
    try {
      const data =
        tile.type === 'playlist'
          ? await jf(`Playlists/${tile.id}/Items`, { limit: 5000 })
          : await jf('Items', { parentId: tile.id, includeItemTypes: 'Audio', sortBy: TRACK_SORT });
      playTracks(data.Items.map(toTrack), 0, { from: tile.type === 'playlist' ? fromPlaylist(tile.id, tile.name) : fromAlbum(tile.id, tile.name) });
    } catch {
      // Ohne Antwort bleibt alles, wie es war; die Kachel lässt sich weiter öffnen
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="hs-quick-wrap">
      <div className="hs-quick">
        {shown.map((tile) => (
          <div key={`${tile.type}-${tile.id}`} className="hs-tile">
            <button className="hs-tile-open" onClick={(e) => open(tile, e.currentTarget.querySelector('.cover'))}>
              <Cover id={tile.imageId} size={120} />
              <span>{tile.name}</span>
            </button>
            <button className="hs-tile-play" onClick={() => play(tile)} disabled={busy === tile.id} aria-label={`${tile.name} abspielen`}>
              <Icon name="play" size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Suche: Alle durchsuchen ────────────────────────────────

const PALETTE = ['#E13300', '#1E3264', '#8D67AB', '#E8115B', '#148A08', '#BA5D07', '#503750', '#477D95', '#DC148C', '#0D73EC', '#8C1932', '#27856A'];
const STOP = new Set(['&', 'and', 'e', 'en', 'und', 'et', 'y']);
const SYNONYM = { alternativa: 'alternative', electronique: 'electronic', elektronisch: 'electronic' };
const ACRONYM = { edm: 'EDM', dj: 'DJ' };

// Schlüssel, unter dem Schreibweisen eines Genres zusammenfallen: ohne Groß/Klein, Akzente, Satzzeichen und
// Bindewörter ("Alternative & Indie", "Alternativa e indie", "Alternative en Indie")
function genreKey(name) {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' & ')
    .split(/[^\p{L}\p{N}&]+/u)
    .filter((w) => w && !STOP.has(w))
    .map((w) => SYNONYM[w] || w);
  return words.join('') || name.toLowerCase();
}

const titleCase = (name) => ACRONYM[name] || name.replace(/(^|[\s\-/(&])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// Aus der Genre-Liste von Jellyfin die Kacheln machen: zusammengefasst, nach Anzahl der Alben sortiert
export function groupGenres(items) {
  const groups = new Map();
  for (const item of items) {
    const key = genreKey(item.Name);
    if (!groups.has(key)) groups.set(key, { key, items: [] });
    groups.get(key).items.push(item);
  }
  const weight = (item) => (item.AlbumCount || 0) * 1000 + (item.SongCount || 0);
  const result = [...groups.values()].map((group) => {
    const byCount = [...group.items].sort((a, b) => weight(b) - weight(a));
    // Schönster Name: nicht komplett klein oder groß geschrieben, dann der mit den meisten Einträgen
    const pretty = (item) => /^\p{Lu}/u.test(item.Name) && item.Name !== item.Name.toUpperCase();
    const best = byCount.find((item) => pretty(item) && item.Name.includes('&')) || byCount.find(pretty) || byCount[0];
    return {
      key: group.key,
      name: best.Name === best.Name.toLowerCase() ? titleCase(best.Name) : best.Name,
      ids: byCount.map((item) => item.Id),
      albums: group.items.reduce((sum, item) => sum + (item.AlbumCount || 0), 0),
    };
  });
  return result.sort((a, b) => b.albums - a.albums || a.name.localeCompare(b.name, 'de'));
}

const colorOf = (key) => {
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
};

// Das Cover je Genre merkt sich die Sitzung, damit es beim Zurückkommen nicht neu geholt wird
const coverOfGenre = new Map();

function GenreTile({ group, onOpen }) {
  const ref = useRef(null);
  const [art, setArt] = useState(() => coverOfGenre.get(group.key) ?? null);
  useEffect(() => {
    if (coverOfGenre.has(group.key)) {
      setArt(coverOfGenre.get(group.key));
      return undefined;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    let alive = true;
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, genreIds: group.ids.join(','), imageTypes: 'Primary', sortBy: 'PlayCount,SortName', sortOrder: 'Descending', limit: 1 })
          .then((data) => {
            const id = data.Items[0]?.Id || null;
            coverOfGenre.set(group.key, id);
            if (alive) setArt(id);
          })
          .catch(() => {});
      },
      { rootMargin: '200px' }
    );
    watch.observe(el);
    return () => {
      alive = false;
      watch.disconnect();
    };
  }, [group.key]);
  return (
    <button ref={ref} className="gt-tile" style={{ background: colorOf(group.key) }} onClick={onOpen}>
      <strong>{group.name}</strong>
      {art && (
        <span className="gt-art">
          <img src={cover(art, 200)} alt="" loading="lazy" decoding="async" />
        </span>
      )}
    </button>
  );
}

export function GenreTiles({ genres, open }) {
  const groups = useMemo(() => groupGenres(genres), [genres]);
  return (
    <div className="gt-grid">
      {groups.map((group) => (
        <GenreTile key={group.key} group={group} onOpen={() => open({ type: 'genre', id: group.ids.join(','), name: group.name })} />
      ))}
    </div>
  );
}
