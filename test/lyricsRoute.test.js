// Aufruf: node --test test/lyricsRoute.test.js
// Songtexte (server/music.js): kein fremder Text, kein langes Warten auf die Gegenprobe, keine doppelten Anfragen.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusic } from '../server/music.js';
import { fitsSong } from '../server/lyricsPick.js';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const lrc = (word, offset = 0) => Array.from({ length: 12 }, (_, i) => `[00:${String(10 + i * 3 + offset).padStart(2, '0')}.00]${word} singt zeile nummer${'abcdefghijkl'[i]}`).join('\n');
const entry = (trackName, artistName, word, extra = {}) => ({ trackName, artistName, duration: 200, syncedLyrics: lrc(word), ...extra });
const SONG = 'b'.repeat(32);

// lrclib: { get, search } liefern die Antwort (null = 404); own: Text aus Jellyfin; slow: Verzögerung von Jellyfin
async function stage({ get = () => null, search = () => [], own = null, slow = 0 }, run) {
  const original = globalThis.fetch;
  const asked = { get: 0, search: 0 };
  globalThis.fetch = async (url, init) => {
    const kind = /^https:\/\/lrclib\.net\/api\/(get|search)\?/.exec(String(url))?.[1];
    if (!kind) return original(url, init);
    asked[kind]++;
    const data = await (kind === 'get' ? get : search)(asked[kind]);
    return data ? Response.json(data) : new Response('', { status: 404 });
  };
  const jellyfin = await listen(async (req, res) => {
    await wait(slow);
    if (req.url.includes('/Lyrics') && !own) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(req.url.includes('/Lyrics') ? { Lyrics: own } : { Name: 'Home', Artists: ['Drake'], Album: 'X', RunTimeTicks: 200e7 }));
  });
  const url = `http://127.0.0.1:${jellyfin.address().port}`;
  const store = { data: { server: url, jellyfin: { token: 't', userId: 'a'.repeat(32), userName: 'x' }, deviceId: 'd' }, save() {} };
  const app = express();
  app.use('/music', createMusic(store, url, { enrichAll: (data) => data, start() {} }).router);
  const server = await listen(app);
  try {
    await run(async () => (await (await original(`http://127.0.0.1:${server.address().port}/music/lyrics/${SONG}`)).json()).Lyrics, asked);
  } finally {
    globalThis.fetch = original;
    for (const one of [server, jellyfin]) {
      one.close();
      one.closeAllConnections();
    }
  }
}

test('Ein gleich langer Song mit ähnlichem Namen liefert keinen Text', async () => {
  await stage({ search: () => [entry('Take Me Home', 'Drake Bell', 'fremd')] }, async (ask) => assert.deepEqual(await ask(), []));
  await stage({ search: () => [entry('Take Me Home', 'Drake Bell', 'fremd'), entry('Home', 'Drake', 'richtig')] }, async (ask) => {
    assert.match((await ask())[0].Text, /^richtig/);
  });
});

test('fitsSong: Schreibweisen und Zusätze zählen, andere Songs nicht', () => {
  const same = [
    ['Monster', 'Kanye West', 'Monster (feat. JAY-Z)', 'Kanye West feat. JAY-Z'],
    ['Let It Be - Remastered 2009', 'The Beatles', 'Let It Be', 'Beatles'],
    ['Home', 'Drake', 'Drake - Home', 'Drake'],
    ['See You Again', 'Tyler, The Creator', 'See You Again (feat. Kali Uchis)', 'Tyler, The Creator'],
    ['Palmen aus Plastik', 'Bonez MC; RAF Camora', 'Palmen aus Plastik', 'RAF Camora & Bonez MC'],
    ['Halo', 'Beyoncé', 'HALO', 'Beyonce'],
    ['September', 'Earth, Wind & Fire', 'September', 'Earth Wind & Fire'],
  ];
  for (const [name, artist, trackName, artistName] of same) assert.equal(fitsSong({ trackName, artistName }, { name, artist }), true, `${trackName} / ${artistName}`);
  const other = [
    ['Home', 'Drake', 'Take Me Home', 'Drake'],
    ['Home', 'Drake', 'Home', 'Drake Bell'],
    ['Intro', 'Drake', 'Intro', 'Karaoke Drake Stars'],
    ['Song Pt. 1', 'Drake', 'Song Pt. 2', 'Drake'],
  ];
  for (const [name, artist, trackName, artistName] of other) assert.equal(fitsSong({ trackName, artistName }, { name, artist }), false, `${trackName} / ${artistName}`);
});

test('Der Text aus Jellyfin wartet höchstens 2 s auf die Gegenprobe; die gilt dann ab dem nächsten Öffnen', { timeout: 15000 }, async () => {
  const own = lrc('selbe', 9).split('\n').map((line) => ({ Start: (Number(line.slice(4, 6)) + 0) * 1e7, Text: line.slice(10) }));
  const right = [entry('Home', 'Drake', 'selbe'), entry('Home', 'Drake', 'selbe', { syncedLyrics: `${lrc('selbe')}\n[00:55.00]noch eine zeile` }), entry('Home', 'Drake', 'selbe', { syncedLyrics: `${lrc('selbe')}\n[00:58.00]ganz anderer schluss` })];
  await stage({ own, search: () => wait(3000).then(() => right) }, async (ask, asked) => {
    const started = Date.now();
    assert.equal((await ask())[0].Start, own[0].Start);
    assert.ok(Date.now() - started < 2800, `${Date.now() - started} ms`);
    await wait(1500);
    // Drei Fassungen sind sich einig, dass unsere 9 s zu spät ist
    assert.equal((await ask())[0].Start, 10e7);
    assert.equal(asked.search, 1);
  });
});

test('Zweimal zugleich gefragt: eine Suche. Und die beiden Anfragen an LrcLib laufen nebeneinander', async () => {
  const slow = (data) => () => wait(400).then(() => data);
  await stage({ get: slow(entry('Home', 'Drake', 'richtig')), search: slow([]) }, async (ask, asked) => {
    const started = Date.now();
    const [a, b] = await Promise.all([ask(), ask()]);
    assert.deepEqual(a, b);
    assert.deepEqual(asked, { get: 1, search: 1 });
    assert.ok(Date.now() - started < 750, `${Date.now() - started} ms`);
  });
});

test('LrcLib fällt aus: nichts merken, beim nächsten Öffnen neu fragen', async () => {
  const flaky = (n) => (n <= 2 ? Promise.reject(new TypeError('Netz weg')) : [entry('Home', 'Drake', 'richtig')]);
  await stage({ search: flaky }, async (ask) => {
    assert.deepEqual(await ask(), []);
    assert.match((await ask())[0].Text, /^richtig/);
  });
});
