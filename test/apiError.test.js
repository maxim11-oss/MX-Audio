// Aufruf: node --test test/apiError.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { apiError } from '../server/index.js';

async function ask(route, { body, type = 'application/json' } = {}) {
  const app = express();
  app.use(express.json({ limit: '1kb' }));
  app.post('/api/x', route);
  app.use('/api', apiError);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const error = console.error;
  console.error = () => {};
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/x`, { method: 'POST', headers: { 'Content-Type': type }, body: body ?? '{}' });
    return { status: res.status, data: await res.json() };
  } finally {
    console.error = error;
    server.close();
  }
}
const fail = (extra) => () => {
  throw Object.assign(new Error('/home/geheim/pfad'), extra);
};

test('Fehler einer Route kommen als kurzer Text an, ohne Programmzeilen', async () => {
  const { status, data } = await ask(fail({}));
  assert.equal(status, 500);
  assert.equal(JSON.stringify(data).includes('geheim'), false);
});

test('voller Datenträger und Schreibschutz werden benannt', async () => {
  assert.match((await ask(fail({ code: 'ENOSPC' }))).data.error, /kein Platz/);
  assert.match((await ask(fail({ code: 'EACCES' }))).data.error, /schreibgeschützt/);
});

test('zu große und kaputte Anfragen', async () => {
  const big = await ask((req, res) => res.json({}), { body: JSON.stringify({ a: 'x'.repeat(5000) }) });
  assert.equal(big.status, 413);
  const broken = await ask((req, res) => res.json({}), { body: '{"a":' });
  assert.equal(broken.status, 400);
  assert.ok(broken.data.error);
});
