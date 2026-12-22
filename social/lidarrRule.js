import { fail } from './store.js';

// Was Konten über den Dienst bei Lidarr anstoßen dürfen: ein Album oder einen Künstler anfragen. Der Zugang des Dienstes
// kann mehr, deshalb kommt der Inhalt nur in der Form durch, die die App schickt (server/requests.js).

const no = () => fail(403, 'Das darf die App bei Lidarr nicht.');
const IDS_MAX = 100;
const LISTS_MS = 60 * 1000;
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const folderOf = (value) => String(value || '').replace(/[/\\]+$/, '');

function albumIds(body) {
  const ids = body.albumIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > IDS_MAX || !ids.every((id) => Number.isInteger(id) && id > 0)) throw fail(400, 'Ungültige Anfrage.');
  return ids;
}

// lidarr(pfad): fragt Lidarr. Liefert (ziel, body) → der geprüfte Inhalt, oder wirft 400/403
export function createLidarrRule(lidarr) {
  let lists = null; // { at, folders, quality, metadata }
  async function allowed(fresh) {
    if (!lists || fresh || Date.now() - lists.at >= LISTS_MS) {
      const [folders, quality, metadata] = await Promise.all([lidarr('rootfolder'), lidarr('qualityprofile'), lidarr('metadataprofile')]);
      lists = { at: Date.now(), folders: folders.map((entry) => folderOf(entry.path)), quality: quality.map((entry) => entry.id), metadata: metadata.map((entry) => entry.id) };
    }
    return lists;
  }

  // Künstler nur in einen Musikordner und mit Profilen, die Lidarr selbst führt. path und folder fallen weg:
  // Ein eigener Pfad hätte Vorrang vor dem Musikordner, ohne ihn bildet Lidarr ihn selbst.
  async function artist(value) {
    if (!isObject(value)) throw fail(400, 'Ungültige Anfrage.');
    const { path: _path, folder: _folder, ...rest } = value;
    const fits = (list) => list.folders.includes(folderOf(rest.rootFolderPath)) && list.quality.includes(rest.qualityProfileId) && list.metadata.includes(rest.metadataProfileId);
    // Gerade erst in Lidarr angelegt: einmal frisch nachsehen
    if (!fits(await allowed()) && !fits(await allowed(true))) throw no();
    return rest;
  }

  return async function check(target, body) {
    if (!isObject(body)) throw fail(400, 'Ungültige Anfrage.');
    if (target === 'album/monitor') {
      if (body.monitored !== true) throw no();
      return { albumIds: albumIds(body), monitored: true };
    }
    if (target === 'command') {
      if (body.name !== 'AlbumSearch') throw no();
      return { name: 'AlbumSearch', albumIds: albumIds(body) };
    }
    if (target === 'artist') return artist(body);
    if (target === 'album') return { ...body, artist: await artist(body.artist) };
    throw no();
  };
}
