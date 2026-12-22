import { fromAlbum, fromPlaylist } from './playsFrom.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cover, jf } from './api.js';
import { coverOf as genreCoverOf, fetchOne as fetchOneCover, keepTint, refresh as refreshCovers, subscribe as subscribeCovers, tintOf } from './genreCovers.js';
import { Cover } from './Cover.jsx';
import { Icon } from './icons.jsx';
import { useTint } from './tint.js';
import { useNarrow } from './narrow.js';
import { toTrack, usePlayerActions } from './player.jsx';

// Ein Regal auf der Startseite. Am Handy bleibt es bei Überschrift und Inhalt wie bisher. Am PC steht die
// Überschrift links, rechts "Alle anzeigen"; der Inhalt (ein Raster) zeigt nur eine Zeile und klappt auf Wunsch
// zum vollen Raster auf (siehe home-search.css).
// size: Größe der Karten und Luft davor (start-plus.css), damit die Startseite einen Rhythmus hat statt lauter gleicher
// Reihen: 'mixes' (groß), 'small', 'medium' oder 'large'. Ohne Angabe (Suche) alles wie gehabt.
export function Shelf({ title, size, children }) {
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

  const sized = size ? `sp-shelf sp-${size}` : '';
  if (narrow) {
    const content = (
      <>
        <h2 className="section-title">{title}</h2>
        {children}
      </>
    );
    return sized ? <section className={sized}>{content}</section> : content;
  }
  return (
    <section className={['hs-shelf', open && 'open', sized].filter(Boolean).join(' ')}>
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

// Die ersten Kacheln stehen beim Öffnen im Bild: Ihr Cover lädt sofort statt erst beim Scrollen
const EAGER_TILES = 6;

function GenreTile({ group, index, ready, onOpen }) {
  const ref = useRef(null);
  const [art, setArt] = useState(() => genreCoverOf(group.key));
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Die Fläche trägt die Farbe des Covers (tint.js, weiße Schrift bleibt lesbar). Gemessen wird erst, wenn das Bild der
  // Kachel da ist, also nur, was man sieht; danach ist die Farbe gemerkt und steht beim nächsten Mal sofort.
  const kept = tintOf(art);
  const measured = useTint(loaded && !kept ? art : null);
  const tint = kept || measured;
  useEffect(() => {
    if (measured) keepTint(art, measured);
  }, [art, measured]);
  useEffect(() => {
    setArt(genreCoverOf(group.key));
    return subscribeCovers(() => setArt(genreCoverOf(group.key)));
  }, [group.key]);
  // Kein Treffer in der Sammelabfrage: erst wenn die Kachel sichtbar ist, einzeln nachfragen
  const missing = art === undefined;
  useEffect(() => {
    const el = ref.current;
    if (!missing || !el || typeof IntersectionObserver === 'undefined') return undefined;
    let alive = true;
    let watch = null;
    ready.then(() => {
      if (!alive || genreCoverOf(group.key) !== undefined) return;
      watch = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          watch.disconnect();
          fetchOneCover(group);
        },
        { rootMargin: '200px' }
      );
      watch.observe(el);
    });
    return () => {
      alive = false;
      watch?.disconnect();
    };
  }, [group, missing, ready]);
  return (
    <button ref={ref} className={group.name.length > 13 ? 'gt-tile long' : 'gt-tile'} onClick={onOpen}>
      {tint && <span className={kept ? 'gt-tone' : 'gt-tone fresh'} style={{ background: tint }} />}
      <strong>{group.name}</strong>
      {art && !broken && (
        <span className="gt-art">
          <img src={cover(art, 180)} alt="" data-wait={loaded ? undefined : ''} onLoad={() => setLoaded(true)} loading={index < EAGER_TILES ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(true)} />
        </span>
      )}
    </button>
  );
}

// order (wahlweise): eigene Reihenfolge der Kacheln (Vergleich), sonst die meisten Alben zuerst
export function GenreTiles({ genres, open, order }) {
  const groups = useMemo(() => (order ? groupGenres(genres).sort(order) : groupGenres(genres)), [genres, order]);
  // Eine Sammelabfrage (oder der gemerkte Stand) statt einer Abfrage je Kachel
  const ready = useMemo(() => refreshCovers(groups), [groups]);
  return (
    <div className="gt-grid">
      {groups.map((group, index) => (
        <GenreTile key={group.key} group={group} index={index} ready={ready} onOpen={() => open({ type: 'genre', id: group.ids.join(','), name: group.name })} />
      ))}
    </div>
  );
}
