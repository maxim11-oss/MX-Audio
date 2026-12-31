// Die großen Ansichten Alben, Genres und Künstler
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { jf } from '../../api.js';
import { Icon } from '../../icons.jsx';
import { count, plural } from '../../format.js';
import { GenreTiles, groupGenres } from '../../HomeShelf.jsx';
import { compareNames } from '../../sortName.js';
import { fetchAllPages } from '../../jfPages.js';
import { isVariousArtists } from '../../albumKind.js';
import { Status } from './shared.jsx';
import { useLoad, RETRY } from './loading.jsx';
import { AlbumGrid, ArtistGrid } from './Grids.jsx';
import { PlainHead } from './DetailHead.jsx';
import { PlayButtons } from './PlayButtons.jsx';

const PAGE = 60;

const ALBUM_SORTS = {
  name: { label: 'Name', sortBy: 'SortName', sortOrder: 'Ascending' },
  artist: { label: 'Künstler', sortBy: 'AlbumArtist,SortName', sortOrder: 'Ascending' },
  added: { label: 'Zuletzt hinzugefügt', sortBy: 'DateCreated', sortOrder: 'Descending' },
  year: { label: 'Jahr', sortBy: 'ProductionYear,SortName', sortOrder: 'Descending' },
};

// Jahrzehnte für den Filter über den Alben, das neueste zuerst
const DECADES = Array.from({ length: 8 }, (_, i) => 2020 - i * 10);

// Welche Alben die Filter über der Liste durchlassen, als Zusatz zur Abfrage an Jellyfin.
// filter: { genre: Id eines Genres oder '', decade: erstes Jahr eines Jahrzehnts (etwa 1990) oder '',
// favorites: true, wenn nur Alben mit Herz }. Jellyfin versteht genreIds, years (Jahre durch Kommas
// getrennt) und isFavorite.
function albumFilterQuery(filter) {
  const query = {};
  if (filter.genre) query.genreIds = filter.genre;
  if (filter.decade) query.years = Array.from({ length: 10 }, (_, i) => filter.decade + i).join(',');
  if (filter.favorites) query.isFavorite = true;
  return query;
}

// Alle Alben am PC; am Handy und Touch-Tablet zeigt YourLibrary die Bibliothek (Music.jsx, ownLibrary)
export function Albums({ open }) {
  const [sort, setSort] = useState('name');
  const [filter, setFilter] = useState({ genre: '', decade: '', favorites: false });
  const genres = useLoad(() => jf('MusicGenres', { sortBy: 'SortName' }), []);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (startIndex) => {
      setBusy(true);
      try {
        const { sortBy, sortOrder } = ALBUM_SORTS[sort];
        const data = await jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, sortBy, sortOrder, startIndex, limit: PAGE, ...albumFilterQuery(filter) });
        setItems((prev) => (startIndex ? [...prev, ...data.Items] : data.Items));
        setTotal(data.TotalRecordCount);
      } catch (err) {
        setError(err.message);
      }
      setBusy(false);
    },
    [sort, filter]
  );
  useEffect(() => {
    load(0);
  }, [load]);
  const filtered = Boolean(filter.genre || filter.decade || filter.favorites);
  const choose = (patch) => setFilter((current) => ({ ...current, ...patch }));
  // Kommt das Ende der Liste in Sicht, lädt die nächste Seite von selbst; der Knopf bleibt für die Tastatur
  const sentinel = useRef(null);
  const more = total !== null && items.length < total;
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !more || busy) return undefined;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && load(items.length), { rootMargin: '800px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [more, busy, items.length, load]);
  // Nach einem Fehler: "Erneut versuchen" lädt von vorn
  useEffect(() => {
    if (!error) return undefined;
    const retry = () => {
      setError(null);
      load(0);
    };
    window.addEventListener(RETRY, retry);
    return () => window.removeEventListener(RETRY, retry);
  }, [error, load]);

  if (error) return <Status error={error} />;
  if (total === null) return <Status shape="grid" />;
  if (total === 0 && !filtered) return <Status empty="Die Musikbibliothek in Jellyfin ist noch leer." />;
  return (
    <>
      <div className="toolbar">
        <span className="dim">{plural(total, 'Album', 'Alben')}</span>
        <div className="toolbar-filters">
          {genres.data?.Items.length > 0 && (
            <label className="select">
              Genre
              <select value={filter.genre} onChange={(e) => choose({ genre: e.target.value })}>
                <option value="">Alle</option>
                {genres.data.Items.map((genre) => (
                  <option key={genre.Id} value={genre.Id}>
                    {genre.Name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="select">
            Jahrzehnt
            <select value={filter.decade} onChange={(e) => choose({ decade: e.target.value && Number(e.target.value) })}>
              <option value="">Alle</option>
              {DECADES.map((decade) => (
                <option key={decade} value={decade}>
                  {decade}er
                </option>
              ))}
            </select>
          </label>
          <button className="secondary" aria-pressed={filter.favorites} onClick={() => choose({ favorites: !filter.favorites })}>
            <Icon name={filter.favorites ? 'heart-full' : 'heart'} size={16} /> Nur Favoriten
          </button>
          <label className="select">
            Sortieren
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {Object.entries(ALBUM_SORTS).map(([key, s]) => (
                <option key={key} value={key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {total === 0 ? (
        <p className="widget-note">
          Keine Alben passen zu diesen Filtern.{' '}
          <button className="link" onClick={() => setFilter({ genre: '', decade: '', favorites: false })}>
            Filter zurücksetzen
          </button>
        </p>
      ) : (
        <AlbumGrid albums={items} open={open} />
      )}
      {items.length < total && (
        <>
          <div ref={sentinel} className="list-more" />
          <button className="secondary more" onClick={() => load(items.length)} disabled={busy}>
            {busy ? 'Lädt …' : 'Mehr laden'}
          </button>
        </>
      )}
    </>
  );
}

export function Genres({ open }) {
  const { data, error } = useLoad(() => jf('MusicGenres', { sortBy: 'SortName', fields: 'ItemCounts' }), []);
  // Schreibweisen desselben Genres ("Hip Hop", "Hip-Hop") stehen wie in der Suche als ein Eintrag da, hier nach Namen
  const total = useMemo(() => groupGenres(data?.Items || []).length, [data]);
  if (!data) return <Status error={error} shape="grid" />;
  if (!data.Items.length) return <Status empty="Jellyfin kennt in deiner Bibliothek keine Genres." />;
  return (
    <>
      <div className="toolbar">
        <span className="dim">{plural(total, 'Genre', 'Genres')}</span>
      </div>
      <GenreTiles genres={data.Items} open={open} order={compareNames} />
    </>
  );
}

// Ein Genre: seine Alben, das neueste zuerst; Abspielen nimmt bis zu 300 Titel daraus
export function GenreDetail({ id, name, open }) {
  const { data, error } = useLoad(
    () =>
      Promise.all([
        jf('Items', { includeItemTypes: 'MusicAlbum', recursive: true, genreIds: id, sortBy: 'ProductionYear,SortName', sortOrder: 'Descending', limit: 300 }),
        jf('Items', { includeItemTypes: 'Audio', recursive: true, genreIds: id, sortBy: 'Random', limit: 300 }),
      ]),
    [id]
  );
  const [albums, tracks] = data ? [data[0], data[1]] : [null, null];
  return (
    <>
      <PlainHead title={name} meta={data ? `Genre · ${plural(albums.TotalRecordCount, 'Album', 'Alben')} · ${count(tracks.TotalRecordCount)} Titel` : 'Genre'}>
        <PlayButtons items={tracks?.Items || []} from={{ label: 'Aus dem Genre', name }} />
      </PlainHead>
      {data ? albums.Items.length ? <AlbumGrid albums={albums.Items} open={open} /> : <Status empty="Zu diesem Genre gibt es keine Alben." /> : <Status error={error} shape="grid" />}
    </>
  );
}

export function Artists({ open }) {
  // Alle Künstler seitenweise (keine stille Grenze); Sammel-Einträge wie "Various Artists" sind keine Künstler
  const { data, error } = useLoad(
    () => fetchAllPages((params) => jf('Artists/AlbumArtists', params), { sortBy: 'SortName' }).then((all) => ({ ...all, Items: all.Items.filter((a) => !isVariousArtists(a.Name)).sort(compareNames) })),
    []
  );
  if (!data) return <Status error={error} shape="grid" />;
  if (!data.Items.length) return <Status empty="Keine Künstler gefunden. Such stattdessen nach Titeln oder Alben." />;
  return (
    <>
      <div className="toolbar">
        <span className="mono dim">{data.Items.length} Künstler</span>
      </div>
      <ArtistGrid artists={data.Items} open={open} />
    </>
  );
}
