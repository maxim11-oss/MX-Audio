// Favoriten (eine Playlist, die sich als Ebene öffnet)
import { useMemo, useState } from 'react';
import { FAVORITES_FROM } from '../../playsFrom.js';
import { Icon } from '../../icons.jsx';
import Menu from '../../Menu.jsx';
import { toTrack, usePlayerActions } from '../../player.jsx';
import { noticeAction } from '../../toast.js';
import { ListArt, artOf } from '../../playlistArt.jsx';
import { useTint } from '../../tint.js';
import { loadFavorites, peekFavorites } from '../../offline.js';
import { useLoad, usePlaylistsVersion, useReturns } from './loading.jsx';
import { matchesQuery, tintStyle, ddStyle, titleStep, lengthText, useHeadPast, DetailBar } from './DetailHead.jsx';
import { PLAYLIST_SORTS, playlistSortKey, readPlaylistSort, sortPlaylistRows } from './playlistSort.js';
import { TrackViewMenu } from '../../trackView.jsx';
import { Status } from './shared.jsx';
import { PlayButtons } from './PlayButtons.jsx';
import { TrackList } from './TrackList.jsx';

// Die Favoriten als Playlist: eigene Seite mit Verlauf, Suche, Sortierung und Herunterladen wie jede andere. Nur was an
// einer Playlist selbst hängt (umbenennen, löschen, teilen, Titel hinzufügen), gibt es nicht: Der Inhalt sind die Herzen.
export const FAVORITES_ENTRY = { type: 'favorites', id: 'favorites', name: 'Favoriten' };
export const FAVORITES_DOWNLOAD = { type: 'favorites', id: null, name: 'Favoriten', sub: 'Favoriten' };
export function FavoritesDetail() {
  const { toggleFavorite } = usePlayerActions();
  // Die Seite lädt bei jedem Öffnen; geändert wird sie auch durch jedes Herz und durch andere Geräte
  const changes = usePlaylistsVersion((e) => Boolean(e.detail?.favorites));
  const returns = useReturns(true);
  const { data, error } = useLoad(loadFavorites, [], peekFavorites, changes + returns);
  const [headRef, past] = useHeadPast();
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
  const art = useMemo(() => artOf(rows), [rows]);
  const tint = useTint(art);
  const listItems = useMemo(() => (rows ? (query ? rows.filter((item) => matchesQuery(item, query)) : rows) : null), [rows, query]);
  if (!rows) return <Status error={error} />;
  const remove = async (item) => {
    const track = toTrack(item);
    await toggleFavorite(track, false);
    noticeAction(`„${item.Name}“ entfernt`, 'Rückgängig', () => toggleFavorite(track, true));
  };
  return (
    <>
      <DetailBar title="Favoriten" tint={tint} past={past} items={rows} from={FAVORITES_FROM} />
      <header ref={headRef} className="detail tinted dd-head" style={{ ...tintStyle(tint), ...ddStyle(tint, art) }}>
        {rows.length > 8 && (
          <label className="list-filter">
            <Icon name="search" size={18} />
            <input className="bare" type="search" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="In Playlist suchen" aria-label="In Playlist suchen" />
          </label>
        )}
        {art.length > 0 ? <ListArt ids={art} /> : <span className="mix-art list-art liked-art"><Icon name="heart-full" size={64} /></span>}
        <div>
          <h1 className={titleStep('Favoriten')}>Favoriten</h1>
          <p className="dd-meta">
            Playlist · {rows.length} Titel{rows.length > 0 && ` · ${lengthText(rows)}`}
          </p>
          <p className="detail-meta">
            Playlist · {rows.length} Titel{rows.length > 0 && ` · ${lengthText(rows)}`}
          </p>
          <PlayButtons items={rows} from={FAVORITES_FROM} download={FAVORITES_DOWNLOAD} extra={<TrackViewMenu kind="favorites" />} />
          {rows.length > 1 && (
            <div className="chip-actions">
              <div className="pl-sort">
                <Menu label="Sortieren" icon="sort" text={`Sortieren: ${PLAYLIST_SORTS[sort.by].label}`} className="chip-action">
                  {Object.entries(PLAYLIST_SORTS)
                    .filter(([by]) => by !== 'custom')
                    .map(([by, { label }]) => (
                      <button key={by} role="menuitem" className={sort.by === by ? 'pl-sort-on' : undefined} aria-current={sort.by === by || undefined} onClick={() => chooseSort(by)}>
                        <span>{label}</span>
                        {sort.by === by && <Icon name={sort.desc ? 'chevron-down' : 'chevron-up'} size={14} />}
                      </button>
                    ))}
                </Menu>
              </div>
            </div>
          )}
        </div>
      </header>
      {rows.length === 0 ? <Status empty="Noch keine Favoriten. Das Herz neben einem Titel merkt ihn hier vor." /> : <TrackList items={listItems} showAlbum table view="favorites" onRemove={remove} from={FAVORITES_FROM} />}
    </>
  );
}
