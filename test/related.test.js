// Aufruf: node --test test/related.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createRelated } from '../server/related.js';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mx-related-'));
const json = (body) => ({ ok: true, json: async () => body });
// Deezer als Attrappe: search = Treffer der Suche, related = Künstlernummer → Namen; asked zählt die Suchen
function deezer(search, related) {
  const asked = [];
  const fetchImpl = async (url) => {
    if (url.includes('/search/artist?')) {
      asked.push(url);
      return json({ data: search });
    }
    return json({ data: (related[url.match(/artist\/(\d+)\/related/)[1]] || []).map((name) => ({ name })) });
  };
  return { asked, fetchImpl };
}

test('Verwandte: nur genau dieser Name zählt, bei gleichen Namen der bekannteste', async () => {
  const { fetchImpl } = deezer(
    [{ id: 1, name: 'Yeat', nb_fan: 900000 }, { id: 2, name: 'Ye', nb_fan: 10 }, { id: 3, name: 'YE', nb_fan: 500 }],
    { 1: ['falsch'], 2: ['unbekannt'], 3: ['Kid Cudi', 'ye'] }
  );
  assert.deepEqual(await createRelated(folder(), { fetchImpl }).find('Ye'), ['Kid Cudi']);
});

test('Verwandte: einen Monat gemerkt, danach neu gefragt; ein Ausfall lässt den alten Stand stehen', async () => {
  let time = Date.parse('2026-12-01');
  const { asked, fetchImpl } = deezer([{ id: 1, name: 'fakemink', nb_fan: 5 }], { 1: ['Feng'] });
  let down = false;
  const related = createRelated(folder(), { now: () => time, fetchImpl: (url) => (down ? Promise.reject(new Error('weg')) : fetchImpl(url)) });
  assert.deepEqual(await related.find('fakemink'), ['Feng']);
  assert.deepEqual(await related.find('Fakemink'), ['Feng']);
  assert.equal(asked.length, 1);
  time += 31 * 24 * 3600 * 1000;
  down = true;
  assert.deepEqual(await related.find('fakemink'), ['Feng']);
  down = false;
  await related.find('fakemink');
  assert.equal(asked.length, 2);
});

test('Verwandte: „zu viele Anfragen“ (Status 200 mit error) wird nicht als „keine“ gemerkt', async () => {
  const { fetchImpl } = deezer([{ id: 1, name: 'Feng', nb_fan: 5 }], { 1: ['fakemink'] });
  let busy = true;
  const related = createRelated(folder(), { fetchImpl: async (url) => (busy ? json({ error: { message: 'Quota limit exceeded' } }) : fetchImpl(url)) });
  await assert.rejects(related.find('Feng'), /Quota/);
  busy = false;
  assert.deepEqual(await related.find('Feng'), ['fakemink']);
});

test('Verwandte: mit wait kommt, was schon da ist; der Rest wird fertig geholt und gemerkt', async (t) => {
  const { fetchImpl } = deezer([{ id: 1, name: 'Feng', nb_fan: 5 }, { id: 2, name: 'Yeat', nb_fan: 5 }], { 1: ['fakemink'], 2: ['Ken Carson'] });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const related = createRelated(folder(), { fetchImpl: async (url) => {
    if (url.includes('q=Yeat')) await held;
    return fetchImpl(url);
  } });
  const server = express().use('/', related.router).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const get = async (query) => (await (await fetch(`http://127.0.0.1:${server.address().port}/?${query}`, { signal: AbortSignal.timeout(3000) })).json()).related;
  assert.deepEqual(await get('artist=Feng&artist=Yeat&wait=50'), [['fakemink'], []]);
  release();
  assert.deepEqual(await get('artist=Feng&artist=Yeat'), [['fakemink'], ['Ken Carson']]);
});
