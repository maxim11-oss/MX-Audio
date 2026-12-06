// Last.fm verlangt seit 1.12.2026 ein Pro-Konto für Hördaten (Fehler 33): verständliche Meldung, und die App
// fragt danach eine Weile nicht erneut.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createLastfm } from '../server/lastfm.js';

test('Fehler 33: deutsche Meldung, danach keine weiteren Anfragen an Last.fm', async (t) => {
  const realFetch = globalThis.fetch;
  let lastfmCalls = 0;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://ws.audioscrobbler.com/')) {
      lastfmCalls += 1;
      return new Response(JSON.stringify({ error: 33, message: 'Pro Required - The owner of this API key must have an active Pro subscription to call this method' }));
    }
    return realFetch(url, opts);
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const store = { data: { lastfm: { apiKey: 'a'.repeat(32), username: 'test' }, lastfmShared: 'test' }, save() {} };
  const { router } = createLastfm(store, { suggestedUser: '', libraryArtists: () => [], social: null });
  const app = express().use(router);
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const first = await realFetch(`${base}/overview?days=7`);
  assert.equal(first.status, 502);
  const body = await first.json();
  assert.match(body.error, /Pro-Konto/);
  assert.doesNotMatch(body.error, /subscription/);
  const afterFirst = lastfmCalls;
  assert.ok(afterFirst >= 1);

  // Zweites Öffnen: dieselbe Meldung, aber Last.fm wird nicht mehr gefragt
  const second = await realFetch(`${base}/overview?days=30`);
  assert.match((await second.json()).error, /Pro-Konto/);
  assert.equal(lastfmCalls, afterFirst);
});
