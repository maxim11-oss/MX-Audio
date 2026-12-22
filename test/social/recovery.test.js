import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../../social/store.js';
import { createWishlists } from '../../social/wishlists.js';
import { USERS, PLAYLISTS } from './helpers.js';

const { alice } = USERS;
const log = { error() {} };
const directory = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('nach Wiederherstellung gilt die letzte Änderung der Hörfreigabe desselben Tages', (t) => {
  const dir = directory(t);
  const now = () => new Date(2026, 11, 22, 12).getTime();
  const open = () => createStore(dir, { now, log }).open('sharing', { strict: true });
  const sharing = open();
  sharing.data.hidden = [];
  sharing.save();
  sharing.data.hidden = [alice.id];
  sharing.save();
  // Die Hauptdatei ist nach einem Absturz unlesbar.
  fs.writeFileSync(path.join(dir, 'sharing.json'), '');
  assert.deepEqual(open().data.hidden, [alice.id]);
});

function failedSharingBackup(t) {
  const dir = directory(t);
  let day = 21;
  const now = () => new Date(2026, 11, day, 12).getTime();
  const open = () => createStore(dir, { now, log }).open('sharing', { strict: true });
  const sharing = open();
  sharing.data.hidden = [];
  sharing.save();
  day++;
  sharing.save();
  const backupDir = path.join(dir, 'backup');
  // Ein Verzeichnis am Ort der temporären Datei blockiert nur die Sicherung.
  fs.mkdirSync(path.join(backupDir, 'sharing-2026-12-22.json.tmp'));
  sharing.data.hidden = [alice.id];
  sharing.save();
  return { dir, backupDir, open };
}

test('eine fehlgeschlagene Sicherung der Hörfreigabe entfernt alle alten Tageskopien', (t) => {
  const { backupDir, open } = failedSharingBackup(t);
  assert.deepEqual(open().data.hidden, [alice.id]);
  assert.deepEqual(fs.readdirSync(backupDir), ['sharing-2026-12-22.json.tmp']);
});

test('nach fehlgeschlagener Sicherung und beschädigter Hörfreigabe bricht das Laden ab', (t) => {
  const { dir, open } = failedSharingBackup(t);
  fs.writeFileSync(path.join(dir, 'sharing.json'), '');
  assert.throws(open, /sharing\.json ist beschädigt/);
});

test('eine beschädigte Wunschliste wird aus ihrer gespeicherten Kopie wiederhergestellt', async (t) => {
  const dir = directory(t);
  const jf = { user: async () => new Response(null, { status: 200 }) };
  const make = () => createWishlists({ dir, store: createStore(dir, { log }), jf });
  const [id] = PLAYLISTS;
  const items = [{ title: 'Fehlt', artist: 'Band', album: 'Album', id: null }];
  await make().write(alice, id, { at: 1000, items });
  fs.writeFileSync(path.join(dir, 'wishlists.json'), '');
  assert.deepEqual(await make().read(alice, id), { at: 1000, items, canEdit: true });
});
