// Aufruf: node --test test/recentFill.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { missingIds, fillRecent } from '../web/src/recentFill.js';

const a = 'a'.repeat(32);
const b = 'b'.repeat(32);
const c = 'c'.repeat(32);

test('missingIds: nur Jellyfin-Kennungen ohne Name oder Bild, keine Suchbegriffe und Spotify-Kennungen', () => {
  const list = [{ type: 'album', id: a, name: 'Fertig', imageId: a }, { term: 'kanye' }, { type: 'album', id: b }, { type: 'artist', id: c, name: 'Ohne Bild' }, { type: 'artist', id: 'spotify:artist:xyz' }];
  assert.deepEqual(missingIds(list), [b, c]);
});

test('fillRecent: fehlender Name und Bild werden ergänzt, vorhandener Name bleibt', () => {
  const list = [{ type: 'album', id: b }, { type: 'artist', id: c, name: 'Mein Name' }, { term: 'kanye' }];
  const items = [{ Id: b, Name: 'Back in Black', ImageTags: { Primary: 't1' } }, { Id: c, Name: 'Anderer Name', ImageTags: {} }];
  assert.deepEqual(fillRecent(list, items), [{ type: 'album', id: b, name: 'Back in Black', imageId: b }, { type: 'artist', id: c, name: 'Mein Name', imageId: null }, { term: 'kanye' }]);
});

test('fillRecent: unbekannter Eintrag ohne Namen fliegt raus, mit Namen bleibt er', () => {
  const list = [{ type: 'album', id: a }, { type: 'artist', id: b, name: 'Bleibt' }];
  assert.deepEqual(fillRecent(list, []), [{ type: 'artist', id: b, name: 'Bleibt' }]);
});

test('fillRecent: Spotify-Einträge bleiben unverändert', () => {
  const list = [{ type: 'artist', id: 'spotify:artist:xyz', name: 'Yuno Miles' }];
  assert.deepEqual(fillRecent(list, []), list);
});
