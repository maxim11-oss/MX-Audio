// Versionskennung (ImageTag) von Playlist- und Albumcovern. Die Bildadresse bleibt sonst bei einem neuen Cover gleich, und
// Browser, WebView und die heruntergeladene Kopie zeigen weiter das alte Bild.
const tags = new Map();
export const IMAGE_TAG_CHANGED = 'app:image-tag';
export const imageTag = (id) => tags.get(id) || null;

// Merkt sich die Kennungen aus einer Jellyfin-Antwort (Liste oder einzelner Eintrag) und liefert die Einträge,
// deren Kennung neu ist. old: Antwort aus dem Zwischenspeicher; sie füllt nur Lücken.
export function noteImageTags(data, { old = false } = {}) {
  const changed = [];
  for (const item of Array.isArray(data?.Items) ? data.Items : [data]) {
    if (item?.Type !== 'Playlist' && item?.Type !== 'MusicAlbum') continue;
    const tag = item.ImageTags?.Primary;
    if (!tag || tags.get(item.Id) === tag || (old && tags.has(item.Id))) continue;
    tags.set(item.Id, tag);
    changed.push(item.Id);
  }
  return changed;
}

// Muss das heruntergeladene Cover neu geholt werden?
// storedTag: Kennung beim Herunterladen (undefined bei Bildern, die vor dieser Änderung geladen wurden)
// currentTag: Kennung laut Jellyfin (null, solange die App sie nicht kennt)
export function offlineCoverOutdated(storedTag, currentTag) {
  // Ohne aktuelle Kennung (offline oder noch nicht geladen) bleibt die Kopie gültig. Kennt die App
  // die Kennung, gilt jede Abweichung als neues Cover, auch eine fehlende: Ältere Downloads werden so einmal
  // nachgeholt und merken sich danach ihre Kennung.
  if (!currentTag) return false;
  return storedTag !== currentTag;
}
