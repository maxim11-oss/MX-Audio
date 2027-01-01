// Öffentliche Links (social/links.js, linkPage.js): anlegen, ohne Konto ansehen, zurückziehen, und was dabei nie nach
// außen darf. Der letzte Teil prüft, dass jede andere Route des Dienstes weiter eine Anmeldung verlangt.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { API_KEY, USERS, assertNoPlayback, dispose, startService } from './helpers.js';
import { ALBUM, LIST, PUBLIC, SECRET_TAG, SONG, jpeg, startLinkMock } from './linkMock.js';
import { tintOf } from '../../social/links.js';
import { visitorKey } from '../../social/linkPage.js';
import { cleanJpeg } from '../../social/jpeg.js';
import { publicAddress } from '../../social/linkAddress.js';

let mock;
let service;
before(async () => {
  mock = await startLinkMock();
  service = await startService(mock, { env: { TRUSTED_PROXY: '127.0.0.1' } });
});
after(async () => {
  await dispose(service);
  await mock.close();
});

const share = (who, type, id, address = PUBLIC) => service.post(who, '/v1/links', { type, id, address });
const made = async (who, type, id) => {
  const res = await share(who, type, id);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.link;
};
// Jeder Test kommt von einer eigenen Adresse, sonst zählten alle in dieselbe Begrenzung
const visit = (path, ip = '198.51.100.1', method = 'GET') => service.req(null, method, path, undefined, { headers: { 'X-Forwarded-For': ip } });
const raw = async (path) => {
  const res = await fetch(service.base + path, { headers: { Connection: 'close', 'X-Forwarded-For': '198.51.100.2' } });
  return { status: res.status, headers: res.headers, data: Buffer.from(await res.arrayBuffer()) };
};

test('Song: anlegen, ohne Konto ansehen, zurückziehen', async () => {
  const link = await made('alice', 'track', SONG);
  assert.match(link.id, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(link.url, `${PUBLIC}/musikapp-social/l/${link.id}`);
  assert.deepEqual([link.type, link.title, link.artist], ['track', 'Nachtfahrt', 'Band A']);

  for (const path of [`/l/${link.id}`, `/musikapp-social/l/${link.id}`]) {
    const page = await visit(path);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.match(page.body, /<h1>Nachtfahrt<\/h1>/);
    assert.ok(page.body.includes(`<meta property="og:title" content="Nachtfahrt">`));
    assert.ok(page.body.includes(`<meta property="og:image" content="${link.url}/cover.jpg">`));
    assert.ok(page.body.includes('https://www.youtube.com/results?search_query=Band%20A%20Nachtfahrt'));
    assert.ok(page.body.includes('https://open.spotify.com/search/Band%20A%20Nachtfahrt'));
    assert.ok(page.body.includes('https://music.apple.com/de/search?term=Band%20A%20Nachtfahrt'));
  }
  const head = await visit(`/l/${link.id}`, undefined, 'HEAD');
  assert.deepEqual([head.status, head.body], [200, null]);

  const cover = service.file(`links/${link.id}.jpg`);
  assert.ok(fs.existsSync(cover));
  assert.deepEqual((await service.del('alice', `/v1/links/${link.id}`)).body, { ok: true });
  assert.equal(fs.existsSync(cover), false);
  assert.equal((await visit(`/l/${link.id}`)).status, 404);
  assert.equal((await visit(`/l/${link.id}/cover.jpg`)).status, 404);
  assert.ok(!fs.readFileSync(service.file('links.json'), 'utf8').includes('Nachtfahrt'));
  assert.ok(!fs.existsSync(service.file('backup')) || !fs.readdirSync(service.file('backup')).some((name) => name.startsWith('links')), 'keine Kopie im Backup');
});

test('Album und Playlist zeigen ihre Titel, die Playlist das Cover des ersten Titels', async () => {
  const album = await made('alice', 'album', ALBUM);
  const page = (await visit(`/l/${album.id}`)).body;
  assert.match(page, /Album · 2019 · 2 Titel/);
  assert.match(page, /<b>Titel 2<\/b><small>Band A, Gast<\/small>/);
  assert.match(page, /3:05/);
  const list = await made('alice', 'playlist', LIST);
  const body = (await visit(`/l/${list.id}`)).body;
  assert.match(body, /Playlist · 2 Titel/);
  assert.ok(!body.includes('search_query=Sommer'), 'der Name der Playlist ist keine Suche');
  assert.equal((await visit(`/l/${list.id}/cover.jpg`)).status, 200);
});

test('Derselbe Inhalt ergibt denselben Link, nach dem Zurückziehen einen neuen', async () => {
  const first = (await share('carol', 'track', SONG)).body.link;
  const again = await share('carol', 'track', SONG);
  assert.deepEqual([again.status, again.body.link.id], [200, first.id]);
  await service.del('carol', `/v1/links/${first.id}`);
  assert.notEqual((await made('carol', 'track', SONG)).id, first.id);
});

test('Fester Auszug: Spätere Änderungen werden nicht öffentlich, ein Aufruf fragt Jellyfin nie', async () => {
  const link = (await share('bob', 'playlist', LIST)).body.link;
  const old = mock.state.list;
  mock.state.list = [...old, { ...old[0], Name: 'Später dazugelegt' }];
  const asked = mock.state.requests;
  const page = await visit(`/l/${link.id}`);
  await visit(`/l/${link.id}/cover.jpg`);
  assert.equal(mock.state.requests, asked);
  assert.ok(!page.body.includes('Später dazugelegt'));
  const next = (await share('bob', 'playlist', LIST)).body.link;
  mock.state.list = old;
  assert.notEqual(next.id, link.id);
  assert.ok((await visit(`/l/${next.id}`)).body.includes('Später dazugelegt'));
});

test('Nur angemeldet und nur, was das Konto selbst sehen darf', async () => {
  assert.equal((await share(null, 'track', SONG)).status, 401);
  assert.equal((await share('dave', 'track', SONG)).status, 401);
  mock.state.hidden = new Set([SONG, ALBUM, LIST]);
  for (const [type, id] of [['track', SONG], ['album', ALBUM], ['playlist', LIST]]) assert.equal((await share('bob', type, id)).status, 404, type);
  mock.state.hidden = new Set();
  // Falsche Art, unbekannte Kennung, unbrauchbare Angaben
  assert.equal((await share('bob', 'track', ALBUM)).status, 404);
  assert.equal((await share('bob', 'track', 'ee'.repeat(16))).status, 404);
  for (const [type, id] of [['artist', SONG], ['constructor', SONG], ['track', '../Users'], ['track', null]]) assert.equal((await share('bob', type, id)).status, 400);
});

test('Nur der Ersteller sieht den Link in seiner Liste und zieht ihn zurück', async () => {
  const link = (await share('alice', 'album', ALBUM)).body.link;
  const listOf = async (who) => (await service.get(who, '/v1/links')).body.links.map((one) => one.id);
  assert.ok((await listOf('alice')).includes(link.id));
  assert.ok(!(await listOf('bob')).includes(link.id));
  const foreign = await service.del('bob', `/v1/links/${link.id}`);
  const unknown = await service.del('bob', `/v1/links/${'A'.repeat(22)}`);
  assert.deepEqual([foreign.status, foreign.body], [404, unknown.body]);
  assert.equal((await service.del(null, `/v1/links/${link.id}`)).status, 401);
  assert.equal((await visit(`/l/${link.id}`)).status, 200);
});

test('Zurückgezogene, unbekannte und unsinnige Links sehen gleich aus', async () => {
  const link = (await share('bob', 'album', ALBUM)).body.link;
  await service.del('bob', `/v1/links/${link.id}`);
  const seen = async (path, method) => {
    const res = await visit(path, '198.51.100.3', method);
    return [res.status, res.body, [...res.headers].filter(([name]) => name !== 'date')];
  };
  const gone = await seen(`/l/${link.id}`);
  assert.equal(gone[0], 404);
  for (const path of [`/l/${'A'.repeat(22)}`, `/l/${link.id}/cover.jpg`, '/l', '/l/', '/l/x', '/l/__proto__', '/l/constructor', `/l/${link.id}/mehr`, '/l/%00']) assert.deepEqual(await seen(path), gone, path);
  assert.deepEqual(await seen('/l/x', 'DELETE'), gone);
});

test('Nichts Internes in Seite, Link und Kopfzeilen', async () => {
  for (const [type, id] of [['track', SONG], ['album', ALBUM], ['playlist', LIST]]) {
    const { link } = (await share('alice', type, id)).body;
    const page = await raw(`/l/${link.id}`);
    const cover = await raw(`/l/${link.id}/cover.jpg`);
    const all = [link.url, page.data.toString(), cover.data.toString('latin1'), JSON.stringify([...page.headers, ...cover.headers])].join('\n');
    for (const secret of [USERS.alice.id, USERS.alice.name, USERS.alice.token, API_KEY, SONG, ALBUM, LIST, mock.url, '127.0.0.1', service.dir, 'd3000000', SECRET_TAG]) assert.ok(!all.includes(secret), `${type}: ${secret}`);
    assert.ok(!/[0-9a-f]{32}/.test(all), 'keine Jellyfin-Kennung');
    assert.ok(!/<script|<audio|<iframe|javascript:/i.test(page.data.toString()));
  }
});

test('Kopfzeilen: strenge CSP, nicht für Suchmaschinen, kein Verweis nach außen', async () => {
  const { link } = (await share('alice', 'track', SONG)).body;
  const { headers, data } = await raw(`/l/${link.id}`);
  const csp = headers.get('content-security-policy');
  assert.match(csp, /^default-src 'none'; img-src 'self' data:; style-src 'sha256-[\w+/=]+'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
  assert.equal(headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.match(data.toString(), /<meta name="robots" content="noindex,nofollow">/);
  assert.equal((await raw(`/l/${link.id}/cover.jpg`)).headers.get('content-type'), 'image/jpeg');
});

test('Namen werden maskiert, Steuer- und Schreibrichtungszeichen fallen weg', async () => {
  const song = mock.state.items.get(SONG);
  const evil = '"><script>alert(1)</script>\u202e\u0000';
  mock.state.items.set(SONG, { ...song, Name: `${evil}${'x'.repeat(163)}😀😀`, Artists: [`' onload='x${evil}`] });
  const link = (await share('bob', 'track', SONG)).body.link;
  mock.state.items.set(SONG, song);
  const { status, body } = await visit(`/l/${link.id}`);
  assert.equal(status, 200);
  assert.ok(!body.includes('<script'));
  assert.ok(!body.includes("' onload="));
  for (const char of ['\u202e', '\u0000']) assert.ok(!body.includes(char));
  assert.ok(body.includes('&#34;&#62;&#60;script&#62;'));
  assert.ok(link.title.length <= 200 && link.title.isWellFormed());
});

test('Größen: höchstens 300 Titel, zu große oder kaputte Cover bleiben weg, leere Listen gehen nicht', async () => {
  const { list, image } = mock.state;
  mock.state.list = Array.from({ length: 420 }, (_, i) => ({ ...list[0], Name: `Nummer ${i + 1}` }));
  const big = (await share('carol', 'playlist', LIST)).body.link;
  assert.equal(big.count, 420);
  const page = (await visit(`/l/${big.id}`)).body;
  assert.ok(page.includes('Nummer 300<') && !page.includes('Nummer 301<'));
  assert.match(page, /und 120 weitere Titel/);
  mock.state.list = [];
  assert.equal((await share('carol', 'playlist', LIST)).status, 400);
  mock.state.list = list;
  for (const bad of [Buffer.concat([image, Buffer.alloc(1_100_000)]), Buffer.from('<svg onload="x">'), null]) {
    mock.state.image = bad;
    const link = (await share('carol', 'album', ALBUM)).body.link;
    assert.ok(!(await visit(`/l/${link.id}`, '198.51.100.4')).body.includes('og:image'));
    assert.equal((await visit(`/l/${link.id}/cover.jpg`, '198.51.100.4')).status, 404);
  }
  mock.state.image = image;
});

test('Heimnetz-Adresse: kein Link, sondern eine Erklärung', async () => {
  for (const address of ['http://192.168.1.5:8096', 'http://jellyfin.local', 'http://100.101.1.1', 'http://fritz.box', '', null, 'ftp://musik.example.org', 'https://a:b@musik.example.org']) {
    const res = await share('bob', 'track', SONG, address);
    assert.equal(res.status, 409, String(address));
    assert.match(res.body.error, /Heimnetz/);
  }
});

test('Begrenzung der Aufrufe je Adresse, andere Adressen sind nicht betroffen', async () => {
  const { link } = (await share('alice', 'track', SONG)).body;
  const codes = (await Promise.all(Array.from({ length: 125 }, () => visit(`/l/${link.id}`, '203.0.113.9')))).map((res) => res.status);
  assert.equal(codes.filter((code) => code === 200).length, 120);
  const late = await visit(`/l/${link.id}`, '203.0.113.9');
  assert.equal(late.status, 429);
  assert.ok(Number(late.headers.get('retry-after')) > 0);
  assert.equal((await visit(`/l/${link.id}`, '203.0.113.10')).status, 200);
});

test('Jede andere Route verlangt weiter eine Anmeldung', async () => {
  // Aus dem Quelltext gelesen, damit auch künftige Routen geprüft werden
  const source = fs.readFileSync(new URL('../../social/service.js', import.meta.url), 'utf8');
  const fill = (pattern) => pattern.replaceAll('\\/', '/').replaceAll('([^/]+)', 'a'.repeat(32)).replaceAll('(\\d+)', '1');
  const table = [...source.matchAll(/'(GET|POST|PUT|DELETE)',\s*\/\^(\\\/.+?)\$\//g)].map(([, method, pattern]) => [method, `/v1${fill(pattern)}`]);
  const plain = [...source.matchAll(/route === '(GET|POST|PUT|DELETE) (\/[^']*)'/g)].map(([, method, path]) => [method, path]).filter(([, path]) => path !== '/health');
  const more = [['GET', '/upload'], ['POST', '/upload'], ['GET', `/wishlists/${LIST}`], ['PUT', `/wishlists/${LIST}`], ['GET', '/devices/abc/wait'], ['POST', '/devices/abc/cmd'], ['PUT', '/devices/abc'], ['GET', '/lidarr/queue'], ['GET', '/'], ['GET', '/links'], ['GET', '/link'], ['GET', '/l/../v1/me'], ['GET', '/l/%2e%2e/v1/me'], ['GET', '/L/x']];
  assert.ok(table.length >= 40 && plain.length >= 15, `${table.length} und ${plain.length} Routen gefunden`);
  assert.ok(table.some(([, path]) => path === '/v1/links'));
  for (const [method, path] of [...table, ...plain, ...more]) {
    for (const prefix of ['', '/musikapp-social']) {
      const res = await visit(prefix + path, '203.0.113.20', method);
      assert.equal(res.status, 401, `${method} ${prefix}${path}`);
      assert.deepEqual(res.body, { error: 'Jellyfin kennt diesen Zugang nicht.' });
    }
  }
  assertNoPlayback(mock, assert);
});

test('PUBLIC_URL gilt vor der Adresse der App; 30 neue Links je Stunde; Neustart behält Links und räumt Reste weg', async () => {
  const own = await startLinkMock();
  let second = await startService(own, { env: { PUBLIC_URL: 'https://fest.example.org/' } });
  try {
    const add = () => second.post('alice', '/v1/links', { type: 'track', id: SONG, address: null });
    const { link } = (await add()).body;
    assert.ok(link.url.startsWith('https://fest.example.org/musikapp-social/l/'));
    for (let i = 1; i < 30; i++) assert.equal((await add()).status, 200);
    assert.equal((await add()).status, 429);
    await second.stop();
    fs.writeFileSync(second.file('links/rest.jpg'), 'x');
    second = await startService(own, { dir: second.dir, env: { PUBLIC_URL: 'http://192.168.1.5' } });
    assert.equal((await second.get(null, `/l/${link.id}`)).status, 200);
    assert.deepEqual(fs.readdirSync(second.file('links')), [`${link.id}.jpg`]);
    assert.match(second.logs.join(''), /PUBLIC_URL ist keine öffentliche Adresse/);
  } finally {
    await dispose(second);
    await own.close();
  }
});

test('Bausteine: Adresse, JPEG, Coverfarbe, Besucher', () => {
  assert.equal(publicAddress('https://musik.example.org/'), 'https://musik.example.org');
  assert.equal(publicAddress('https://musik.example.org:8920/jf/'), 'https://musik.example.org:8920/jf');
  for (const bad of ['http://10.0.0.1', 'http://[::1]', 'http://[::ffff:192.168.1.5]', 'http://[fd00::1]', 'http://nas', 'http://nas.local.', 'http://0.0.0.0', 'https://x.example/?a=1', 'kein Link']) assert.equal(publicAddress(bad), null, bad);

  const clean = cleanJpeg(jpeg());
  assert.deepEqual([clean.width, clean.height], [64, 32]);
  assert.ok(!clean.data.includes(SECRET_TAG));
  assert.ok(clean.data.includes('ICC_PROFILE') && clean.data.includes(Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 0xff, 0xd9])));
  for (let end = 0; end < 90; end++) assert.equal(cleanJpeg(jpeg().subarray(0, end)), null);

  assert.match(tintOf('L6PZfSjE.AyE_3t7t7R**0o#DgR4'), /^#[0-9a-f]{6}$/);
  for (const bad of [undefined, 'kurz', 'L6"<>&xx']) assert.equal(tintOf(bad), null);

  assert.equal(visitorKey('203.0.113.9'), '203.0.113.9');
  assert.equal(visitorKey('2001:db8::1'), '2001:db8:0:0');
  assert.equal(visitorKey('2001:0db8:0:0:aaaa::1'), visitorKey('2001:db8:0:0:bbbb:1:2:3'));
  assert.notEqual(visitorKey('2001:db8:1::1'), visitorKey('2001:db8:2::1'));
});
