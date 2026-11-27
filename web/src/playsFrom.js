// Wird gerade aus diesem festen Eintrag der Bibliothek gehört? Dann steht er dort grün, wie eine laufende Playlist.
//   id      'favorites' (Favoriten) oder 'downloads' (Heruntergeladen)
//   origin  woher die Wiedergabe gestartet wurde: { label, name } oder undefined, z. B.
//           { label: 'Aus deinen Favoriten', name: 'Favoriten' }
//           { label: 'Offline', name: 'Heruntergeladen' }
//           { label: 'Aus der Playlist', name: 'RAP' }
const FIXED = {
  favorites: { label: 'Aus deinen Favoriten', name: 'Favoriten' },
  downloads: { label: 'Offline', name: 'Heruntergeladen' },
};

export function playsFrom(id, origin) {
  // Herkunft und Name zusammen: Eine eigene Playlist namens „Favoriten“ (label „Aus der Playlist“) zählt so nicht
  const own = FIXED[id];
  return Boolean(own && origin?.label === own.label && origin.name === own.name);
}
