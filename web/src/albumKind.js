// Album, EP oder Single (getestet in test/albumKind.test.js). Jellyfin kennt das Feld nicht immer: Ist
// AlbumType/ReleaseType (z. B. aus MusicBrainz) vorhanden, gilt es. Sonst zählen Titelzahl UND Laufzeit, denn
// allein die Titelzahl macht aus einem kurzen 3-Titel-Album ohne Zusatz eine "Single" und aus einer Single mit
// vier Remixes ein Album: Single höchstens 3 Titel und unter 15 Minuten, EP höchstens 6 Titel und unter 30 Minuten.
// Ohne bekannte Titelzahl bleibt es ein Album. Ohne bekannte Laufzeit entscheidet die Titelzahl allein.
const TICKS_PER_MINUTE = 600000000;

export function albumKind(album) {
  const given = String(album?.AlbumType || album?.ReleaseType || album?.Type || '').toLowerCase();
  if (given === 'single') return 'single';
  if (given === 'ep') return 'ep';
  if (given === 'album') return 'album';
  const count = album?.ChildCount;
  if (!Number.isFinite(count) || count <= 0) return 'album';
  const ticks = album?.RunTimeTicks;
  const minutes = Number.isFinite(ticks) && ticks > 0 ? ticks / TICKS_PER_MINUTE : null;
  if (count <= 3 && (minutes === null || minutes < 15)) return 'single';
  if (count <= 6 && (minutes === null || minutes < 30)) return 'ep';
  return 'album';
}

export const isSingleOrEp = (album) => albumKind(album) !== 'album';

// Sammel-Eintrag statt Künstler ("Various Artists"): gehört nicht in die Künstlerliste, die Alben bleiben erreichbar
const VARIOUS = /^(various artists?|verschiedene(?: interpreten| künstler)?|v\.?\s?a\.?|diverse(?: interpreten| künstler)?|sampler)$/i;
export const isVariousArtists = (name) => VARIOUS.test(String(name ?? '').normalize('NFC').trim());
