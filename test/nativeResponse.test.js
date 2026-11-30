// Aufruf: node --test test/nativeResponse.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createResponse } from '../web/src/native/node/express.js';

const answer = (prepare) =>
  new Promise((resolve) => {
    const res = createResponse(resolve);
    prepare(res);
  });

test('Antwort am Handy: gemerkte Daten kommen als Kopie an', async () => {
  const kept = { Items: [{ Id: 'a', Artists: ['X'] }] };
  const { status, data } = await answer((res) => res.status(201).json(kept));
  assert.equal(status, 201);
  assert.deepEqual(data, kept);
  assert.notEqual(data, kept);
  data.Items[0].Artists.push('Y');
  assert.deepEqual(kept.Items[0].Artists, ['X']);
});

test('Antwort am Handy: frische Daten (locals.fresh) gehen ohne Kopie durch', async () => {
  const fresh = { Items: [{ Id: 'a' }] };
  const { data } = await answer((res) => {
    res.locals.fresh = true;
    res.json(fresh);
  });
  assert.equal(data, fresh);
});

test('Antwort am Handy: ohne Inhalt null, zweite Antwort zählt nicht', async () => {
  const { data } = await answer((res) => {
    res.end();
    res.json({ late: true });
  });
  assert.equal(data, null);
});
