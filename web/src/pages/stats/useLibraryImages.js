import { useEffect, useState } from 'react';
import { api, jf } from '../../api.js';
import { coverKey, fold } from './coverKey.js';

// Was nur Last.fm gezählt hat, kommt ohne Bild (bei Titeln gibt Last.fm gar keins). Erst in der eigenen
// Bibliothek nach dem Namen suchen, sonst in öffentlichen Katalogen (dieselbe Suche wie für Discord)
export function useLibraryImages(kind, entries) {
  const [found, setFound] = useState({});
  useEffect(() => {
    let alive = true;
    const keep = (entry, patch) => alive && setFound((known) => ({ ...known, [coverKey(kind, entry)]: patch }));
    const contains = (whole, part) => fold(whole).includes(fold(part));
    const publicCover = (entry, album) =>
      api(`/covers/find?${new URLSearchParams({ artist: entry.artist || '', album: album || '', title: kind === 'tracks' ? entry.name : '' })}`)
        .then((answer) => answer.url && keep(entry, { image: answer.url }))
        .catch(() => {});
    for (const entry of entries) {
      if (kind === 'artists' && !entry.id) {
        jf('Artists/AlbumArtists', { searchTerm: entry.name, limit: 3 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name));
            if (hit) keep(entry, { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) });
          })
          .catch(() => {});
      } else if (kind === 'tracks' && !entry.item && !entry.image) {
        jf('Items', { searchTerm: entry.name, includeItemTypes: 'Audio', recursive: true, limit: 8 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name) && contains((item.Artists || [item.AlbumArtist]).join(' '), entry.artist));
            if (hit?.AlbumPrimaryImageTag) keep(entry, { item: hit });
            else publicCover(entry);
          })
          .catch(() => publicCover(entry));
      } else if (kind === 'albums' && !entry.id && !entry.image) {
        jf('Items', { searchTerm: entry.name, includeItemTypes: 'MusicAlbum', recursive: true, limit: 5 })
          .then((data) => {
            const hit = data.Items.find((item) => fold(item.Name) === fold(entry.name) && contains(item.AlbumArtist || '', entry.artist));
            if (hit) keep(entry, { id: hit.Id, hasImage: Boolean(hit.ImageTags?.Primary) });
            else publicCover(entry, entry.name);
          })
          .catch(() => publicCover(entry, entry.name));
      }
    }
    return () => {
      alive = false;
    };
  }, [kind, entries]);
  return (entry) => {
    const patch = found[coverKey(kind, entry)];
    return patch ? { ...entry, ...patch } : entry;
  };
}
