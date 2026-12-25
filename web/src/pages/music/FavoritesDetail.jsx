// Favoriten (eine Playlist, die sich als Ebene öffnet)
import { useMemo, useState } from 'react';
import { FAVORITES_FROM } from '../../playsFrom.js';
import { Icon } from '../../icons.jsx';
import { useNarrow } from '../../narrow.js';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { noticeAction } from '../../toast.js';
import { ListArt, artOf } from '../../playlistArt.jsx';
import { touchWide } from '../../tablet.js';
import { useTint } from '../../tint.js';
import { loadFavorites, peekFavorites } from '../../offline.js';
import { useLoad, usePlaylistsVersion, useReturns } from './loading.jsx';
import { matchesQuery, tintStyle, ddStyle, titleStep, lengthText, useHeadPast, DetailBar } from './DetailHead.jsx';
import { PLAYLIST_SORTS, playlistSortKey, readPlaylistSort, sortPlaylistRows } from './playlistSort.js';
import { ListFilter, NoHits, pendingHead, SortMenu } from './PlaylistParts.jsx';
import { ListFade } from './ListMotion.jsx';
import { TrackViewMenu } from '../../trackView.jsx';
import { PlayButtons } from './PlayButtons.jsx';
import { TrackList } from './TrackList.jsx';

// Die Favoriten als Playlist: eigene Seite mit Verlauf, Suche, Sortierung und Herunterladen wie jede andere. Nur was an
// einer Playlist selbst hängt (umbenennen, löschen, teilen, Titel hinzufügen), gibt es nicht: Der Inhalt sind die Herzen.
export const FAVORITES_ENTRY = { type: 'favorites', id: 'favorites', name: 'Favoriten' };
export const FAVORITES_DOWNLOAD = { type: 'favorites', id: null, name: 'Favoriten', sub: 'Favoriten' };
const FAVORITE_SORTS = Object.keys(PLAYLIST_SORTS).filter((by) => by !== 'custom');
// Am Handy und Touch-Tablet fliegt die Kachel mit dem Herz in den Kopf (konzept/platte.js): Dort bleibt es das Herz, und die
// Farbe passt dazu. Ein Mosaik, das erst mit den Titeln kommt, sah aus, als blitze eine andere Playlist auf.
const HEART_TINT = 'hsl(250 55% 38%)';
export function FavoritesDetail() {
  const { toggleFavorite } = usePlayerActions();
  // Die Seite lädt bei jedem Öffnen; geändert wird sie auch durch jedes Herz und durch andere Geräte
  const changes = usePlaylistsVersion((e) => Boolean(e.detail?.favorites));
  const returns = useReturns(true);
  const { data, error } = useLoad(loadFavorites, [], peekFavorites, changes + returns);
  const [headRef, headPast] = useHeadPast();
  const [titleRef, titlePast] = useHeadPast();
  const narrow = useNarrow();
  const past = narrow ? titlePast : headPast;
  const [query, setQuery] = useState('');
  // Jellyfin merkt sich nicht, wann ein Herz dazukam: Statt einer eigenen Reihenfolge gilt „Titel“
  const [stored, setSort] = useState(() => readPlaylistSort('favorites'));
  const sort = stored.by === 'custom' ? { by: 'title', desc: false } : stored;
  const chooseSort = (by) => {
    const next = { id: 'favorites', by, desc: sort.by === by ? !sort.desc : false };
    setSort(next);
    try {
      localStorage.setItem(playlistSortKey('favorites'), JSON.stringify({ by: next.by, desc: next.desc }));
    } catch {
      // Ohne Speicher gilt die Wahl nur, bis die Seite schließt
    }
  };
  const rows = useMemo(() => (data ? sortPlaylistRows(data.Items, { by: sort.by, desc: sort.desc }) : null), [data, sort.by, sort.desc]);
  // Mosaik aus den Titeln, die oben in der Liste stehen: Jellyfins Reihenfolge (sortBy=SortName) ist nicht die
  // angezeigte, sonst zeigt das Bild Alben, die weiter unten liegen
  const heart = narrow || touchWide();
  const art = useMemo(() => (heart ? [] : artOf(rows)), [rows, heart]);
  const measured = useTint(art);
  const tint = heart ? HEART_TINT : measured;
  const face = <span className="mix-art list-art liked-art"><Icon name="heart-full" size={64} /></span>;
  const listItems = useMemo(() => (rows ? (query ? rows.filter((item) => matchesQuery(item, query)) : rows) : null), [rows, query]);
  if (!rows) return pendingHead({ name: 'Favoriten', art, tint, error, face: heart || error ? face : null });
  const remove = async (item) => {
    const track = toTrack(item);
    await toggleFavorite(track, false);
    noticeAction(`„${item.Name}“ entfernt`, 'Rückgängig', () => toggleFavorite(track, true));
  };
  return (
    <>
      <DetailBar title="Favoriten" tint={tint} past={past} items={rows} from={FAVORITES_FROM} />
      <header ref={headRef} className={rows.length ? 'detail tinted dd-head' : 'detail tinted dd-head bib-empty-head'} style={{ ...tintStyle(tint), ...ddStyle(tint, art) }}>
        {art.length > 0 ? <ListArt ids={art} /> : face}
        <div>
          <h1 ref={titleRef} className={titleStep('Favoriten')}>Favoriten</h1>
          {null}
          <p className="dd-meta">
            Playlist · {rows.length} Titel{rows.length > 0 && ` · ${lengthText(rows)}`}
          </p>
          <p className="detail-meta">
            Playlist · {rows.length} Titel{rows.length > 0 && ` · ${lengthText(rows)}`}
          </p>
          <PlayButtons items={rows} from={FAVORITES_FROM} download={FAVORITES_DOWNLOAD} extra={<TrackViewMenu kind="favorites" />} />
          {rows.length > 1 && (
            <div className="chip-actions bib-tools">
              {rows.length > 8 && <ListFilter query={query} onQuery={setQuery} />}
              <SortMenu sort={sort} onSort={chooseSort} sorts={FAVORITE_SORTS} />
            </div>
          )}
        </div>
      </header>
      {rows.length === 0 ? (
        <div className="pm-empty">
          <h2>Noch keine Favoriten</h2>
          <p>Das Herz neben einem Titel legt ihn hier ab.</p>
        </div>
      ) : (
        <ListFade k={`${sort.by}|${sort.desc}`}>
          <TrackList items={listItems} showAlbum table view="favorites" onRemove={remove} from={FAVORITES_FROM} />
          {query && !listItems.length && <NoHits query={query} />}
        </ListFade>
      )}
    </>
  );
}
