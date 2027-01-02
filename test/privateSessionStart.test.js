// Aufruf: node --test test/privateSessionStart.test.js
// Private Sitzung (web/src/privateSession.js): Sie gilt erst, wenn der Dienst das Verbergen bestätigt hat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

const KEY = 'musikapp.privateSession';
// profile: was der Dienst gespeichert hat; fail(call): wirft vor oder nach dem Speichern
async function stage(t, { profile = { showNow: true, showRecent: true }, saved = {} } = {}) {
  const storage = new Map(Object.entries(saved));
  const service = (globalThis.__dienst = {
    profile,
    down: false, // antwortet gar nicht
    lost: false, // speichert, aber die Antwort geht verloren
    answer: null, // antwortet etwas anderes
    saves: 0,
    async loadMe() {
      if (service.down) throw new Error('weg');
      return { ...service.profile };
    },
    async saveMe(patch) {
      service.saves += 1;
      if (service.down) throw new Error('weg');
      if (service.answer) return service.answer;
      service.profile = { ...service.profile, ...patch };
      if (service.lost) throw new Error('Antwort verloren');
      return { ...service.profile };
    },
  });
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
  const session = await loadWith('privateSession.js', {
    'social.js': 'export const loadMe = (...a) => globalThis.__dienst.loadMe(...a); export const saveMe = (...a) => globalThis.__dienst.saveMe(...a);',
  });
  t.after(async () => {
    await session.endPrivateSession();
    delete globalThis.__dienst;
    delete globalThis.localStorage;
  });
  return { service, storage, ...session };
}

test('Dienst antwortet nicht: keine Sitzung, klare Meldung', async (t) => {
  const s = await stage(t);
  s.service.down = true;
  await assert.rejects(s.startPrivateSession(), /Private Sitzung nicht gestartet.*Freunde können weiter sehen/);
  assert.equal(s.isPrivate(), false);
  assert.equal(s.storage.has(KEY), false);
});

test('Privat erst nach der Bestätigung, am Ende stehen die Werte von vorher', async (t) => {
  const s = await stage(t);
  const starting = s.startPrivateSession();
  assert.equal(s.isPrivate(), false);
  await starting;
  assert.equal(s.isPrivate(), true);
  assert.deepEqual(s.service.profile, { showNow: false, showRecent: false });
  await s.endPrivateSession();
  assert.equal(s.isPrivate(), false);
  assert.deepEqual(s.service.profile, { showNow: true, showRecent: true });
});

test('Antwort ohne bestätigtes Verbergen ist kein Erfolg', async (t) => {
  for (const answer of [{}, { showNow: true, showRecent: false }, { showNow: false, showRecent: true }]) {
    const s = await stage(t);
    s.service.answer = answer;
    await assert.rejects(s.startPrivateSession(), /nicht gestartet/, JSON.stringify(answer));
    assert.equal(s.isPrivate(), false);
  }
});

test('Gespeichert, aber die Antwort ging verloren: Der nächste Versuch kennt die Werte von vorher noch', async (t) => {
  const s = await stage(t);
  s.service.lost = true;
  // Auch das Zurückstellen bleibt ohne Antwort, und danach steht im Profil wieder „verborgen“
  await assert.rejects(s.startPrivateSession(), /nicht gestartet/);
  assert.equal(JSON.parse(s.storage.get(KEY)).until, 0);
  s.service.profile = { showNow: false, showRecent: false };
  s.service.lost = false;
  await s.startPrivateSession();
  await s.endPrivateSession();
  assert.deepEqual(s.service.profile, { showNow: true, showRecent: true });
});

test('Eine Sitzung, die eine frühere Fassung ohne Dienst begann, wird beim Verlängern wirklich verborgen', async (t) => {
  const s = await stage(t, { profile: { showNow: true, showRecent: false }, saved: { [KEY]: JSON.stringify({ until: Date.now() + 60000, showNow: true, showRecent: true, restore: false }) } });
  await s.startPrivateSession();
  assert.equal(s.service.profile.showNow, false);
  await s.endPrivateSession();
  assert.deepEqual(s.service.profile, { showNow: true, showRecent: false });
});
