import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createWishlists } from '../server/wishlists.js';

const ID = 'a'.repeat(32);
const missing = { title: 'Fehlt', artist: 'Band', album: 'Eins', id: null };

// Ein Server für mehrere Geräte; welcher Stand gewinnt, spielt hier keine Rolle (nur der erste wird gemerkt)
function service(canEdit = true) {
  const lists = {};
  const calls = [];
  return {
    lists,
    calls,
    call: async (path, { method = 'GET', body } = {}) => {
      calls.push(method);
      const id = path.split('/').pop();
      if (method === 'PUT') lists[id] ||= body;
      return { at: 0, items: [], ...lists[id], canEdit };
    },
  };
}
const device = (imports = {}) => ({ data: { imports }, save() {} });

async function ask(wishlists, id) {
  const app = express();
  app.use('/', wishlists.router);
  const server = await new Promise((resolve) => {
    const started = app.listen(0, '127.0.0.1', () => resolve(started));
  });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/${id}`, { headers: { Connection: 'close' } });
  const body = await res.json();
  server.close();
  return body;
}

test('Wunschliste: vom Import-Gerät zum Server und von dort auf ein zweites Gerät', async () => {
  const server = service();
  await createWishlists(device({ [ID]: { at: 1000, items: [missing] } }), server).syncAll();
  assert.deepEqual(server.lists[ID].items, [missing]);

  const second = device();
  assert.deepEqual(await ask(createWishlists(second, server), ID), { items: [missing], canEdit: true });
  assert.deepEqual(second.data.imports[ID].items, [missing]);
});

test('Wunschliste: wer nur lesen darf, schickt nie etwas hoch', async () => {
  const server = service(false);
  server.lists[ID] = { at: 1000, items: [missing] };
  const mine = device({ [ID]: { at: 2000, items: [] } });
  const answer = await ask(createWishlists(mine, server), ID);
  assert.equal(answer.canEdit, false);
  assert.deepEqual(answer.items, [missing]);
  assert.deepEqual(server.calls, ['GET']);
});

test('Wunschliste: ohne Dienst gilt, was auf dem Gerät liegt', async () => {
  for (const call of [async () => null, async () => Promise.reject(new Error('weg'))]) {
    const answer = await ask(createWishlists(device({ [ID]: { at: 1, items: [missing] } }), { call }), ID);
    assert.deepEqual(answer, { items: [missing], canEdit: true });
  }
});
