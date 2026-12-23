// Jellyfin-Einträge und Titel im Format des Players, dazu die gekürzte Form für andere Geräte (MX Connect)
import { artistsFromItem, tidyArtists } from '../artistNames.js';

// Umziehen auf ein anderes Gerät (social/devices.js): höchstens so viele Titel, nur diese Felder, alles gekürzt.
// Spotify-Titel und lokale Dateien dieses PCs gehen nicht mit, weil das andere Gerät sie nicht spielen könnte.
export const CAST_LIMIT = 100;
const castText = (value, max) => String(value ?? '').slice(0, max);
export function castTrack(t) {
  if (!t || t.spotify || t.local || typeof t.id !== 'string' || typeof t.name !== 'string') return null;
  return {
    id: t.id,
    name: castText(t.name, 150),
    artist: castText(t.artist, 150),
    mainArtist: castText(t.mainArtist, 100),
    album: castText(t.album, 150),
    albumId: t.albumId || null,
    artistId: t.artistId || null,
    imageId: t.imageId || null,
    durationMs: Number.isFinite(t.durationMs) ? t.durationMs : 0,
    favorite: Boolean(t.favorite),
    hasLyrics: Boolean(t.hasLyrics),
    gainDb: Number.isFinite(t.gainDb) ? t.gainDb : null,
    albumGainDb: Number.isFinite(t.albumGainDb) ? t.albumGainDb : null,
    // Von der App ausgesucht (weiterspielen.js, smartShuffle.js): zählt auch am anderen Gerät nicht als selbst angemacht.
    // Ältere Dienste und Apps lassen die Felder weg.
    ...(typeof t.radioFrom === 'string' && t.radioFrom && { radioFrom: castText(t.radioFrom, 100) }),
    ...(t.suggested === true && { suggested: true }),
  };
}

// Jellyfin-Eintrag → das, was der Player braucht
export function toTrack(item) {
  // Spotify-Titel bringen die Felder des Players schon mit (siehe toItem in spotify.js)
  if (item.spotify) return item;
  const artists = artistsFromItem(item);
  const names = (artists.length ? artists : tidyArtists((item.Artists || []).map((name) => ({ id: null, name })))).map((a) => a.name);
  return {
    id: item.Id,
    name: item.Name,
    artist: names.join(', ') || item.AlbumArtist || '',
    // Nur der erste Name: Windows, Android und damit Scrobbler sehen sonst "A, B" als einen einzigen Künstler
    mainArtist: names[0] || item.AlbumArtist || '',
    album: item.Album || '',
    albumId: item.AlbumId || null,
    // Gehört immer zu mainArtist; ein aus einem Sammelnamen gelöster Künstler ohne Id wird beim Klick über den Namen gesucht
    artistId: artists.length ? artists[0].id : item.ArtistItems?.[0]?.Id || item.AlbumArtists?.[0]?.Id || null,
    // Alle Künstler einzeln mit Id, in der Reihenfolge von Jellyfin (für die Links im Player, siehe ArtistLinks.jsx).
    // Fehlt das Feld (Jellyfin ohne ArtistItems, gemerkte Sitzung), gilt der Weg über artist und artistId.
    ...(artists.length ? { artists } : {}),
    imageId: item.AlbumPrimaryImageTag ? item.AlbumId : item.ImageTags?.Primary ? item.Id : null,
    durationMs: item.RunTimeTicks ? item.RunTimeTicks / 10000 : 0,
    favorite: Boolean(item.UserData?.IsFavorite),
    hasLyrics: Boolean(item.HasLyrics),
    // Jellyfins Messwert: um so viele Dezibel müsste der Titel lauter (+) oder leiser (−) werden
    gainDb: typeof item.NormalizationGain === 'number' ? item.NormalizationGain : null,
    // Der Messwert des ganzen Albums (Jellyfin: AlbumNormalizationGain), gilt beim Hören eines Albums in Reihenfolge
    albumGainDb: typeof item.AlbumNormalizationGain === 'number' ? item.AlbumNormalizationGain : null,
    // Aus einem Ordner auf diesem PC (localMusic.js): Jellyfin kennt ihn nicht
    ...(item.local && { local: true }),
  };
}