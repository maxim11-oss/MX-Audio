import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { beforeEach, test } from 'node:test';

// Kein Test spricht mit dem echten Server: fetch ist durch ein nachgestelltes Gitea ersetzt, das Release-Dateien im
// Speicher hält. trouble enthält Störungen, die nacheinander auf passende Anfragen wirken.
process.env.GITEA_TOKEN = 'nur-fuer-den-test';
const gitea = createRequire(import.meta.url)('../scripts/gitea.cjs');

let assets, releases, calls, trouble, waits, nextId;
const reply = (status, data) => new Response(status === 204 ? null : JSON.stringify(data ?? {}), { status });
const size = (name) => assets.filter((asset) => asset.name === name).map((asset) => asset.data);
const seed = (name, data) => assets.push({ id: nextId++, name, data, size: data.length });

async function handle(url, { method, body }) {
  const { pathname } = new URL(url);
  if (pathname.startsWith('/datei/')) return new Response(assets.find((asset) => pathname.endsWith(`/${asset.name}`)).data);
  const id = Number(/\/assets\/(\d+)$/.exec(pathname)?.[1]);
  if (id) {
    const asset = assets.find((one) => one.id === id);
    if (!asset) return reply(404);
    if (method === 'DELETE') {
      assets = assets.filter((one) => one !== asset);
      return reply(204);
    }
    asset.name = JSON.parse(body).name;
    return reply(200, asset);
  }
  if (pathname.endsWith('/assets')) {
    const file = body.get('attachment');
    seed(file.name, await file.text());
    return reply(201, assets.at(-1));
  }
  if (method === 'POST' && pathname.endsWith('/releases')) {
    releases.push({ id: 7, ...JSON.parse(body) });
    return reply(201, releases.at(-1));
  }
  if (pathname.endsWith('/releases')) return reply(200, releases);
  if (pathname.includes('/releases/tags/')) return reply(404);
  return reply(200, { id: 7, assets });
}

globalThis.fetch = async (url, options) => {
  calls.push(`${options.method} ${new URL(url).pathname.replace('/api/v1/repos/r', '')}`);
  const index = trouble.findIndex((one) => !one.when || one.when.test(calls.at(-1)));
  const problem = index < 0 ? null : trouble.splice(index, 1)[0];
  if (problem?.act) await problem.act(url, options);
  if (problem?.status) return reply(problem.status, { message: 'Störung' });
  if (problem) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
  return handle(url, options);
};

beforeEach(() => {
  [assets, releases, calls, trouble, waits, nextId] = [[], [], [], [], [], 1];
  gitea.retry.wait = async (ms) => waits.push(ms / 1000);
  gitea.retry.log = () => {};
});

const release = { id: 7, assets: [] };
const UPLOAD = /^POST .*\/assets$/;

test('kurzes 401 beim Hochladen: neuer Versuch statt Abbruch', async () => {
  trouble = [{ when: UPLOAD, status: 401 }, { when: UPLOAD, status: 401 }];
  await gitea.putAsset('r', release, 'app.exe', 'neu!');
  assert.deepEqual(size('app.exe'), ['neu!']);
  assert.deepEqual(waits, [2, 5]);
});

test('dauerhaftes 401 bricht nach gut zwei Minuten ab und nennt den Token', async () => {
  trouble = Array.from({ length: 20 }, () => ({ status: 401 }));
  await assert.rejects(gitea.api('/repos/r'), /401.*Token abgelaufen/s);
  assert.deepEqual(waits, [2, 5, 10, 20, 40, 60]);
});

test('andere Fehler brechen sofort ab, fehlendes GET ergibt null', async () => {
  trouble = [{ status: 422 }];
  await assert.rejects(gitea.api('/repos/r', { method: 'POST', body: {} }), /422/);
  trouble = [{ status: 404 }];
  assert.equal(await gitea.api('/repos/r'), null);
  assert.deepEqual(waits, []);
});

test('Verbindung reißt vor dem Upload ab: Die Datei wird erneut gesendet', async () => {
  trouble = [{ when: UPLOAD }];
  await gitea.putAsset('r', release, 'app.exe', 'neu!');
  assert.deepEqual(size('app.exe'), ['neu!']);
  assert.equal(calls.filter((call) => UPLOAD.test(call)).length, 2);
});

test('Upload kam an, nur die Antwort riss ab: Die Datei liegt nicht doppelt da', async () => {
  trouble = [{ when: UPLOAD, act: handle }];
  await gitea.putAsset('r', release, 'app.exe', 'neu!');
  assert.deepEqual(size('app.exe'), ['neu!']);
  assert.equal(calls.filter((call) => UPLOAD.test(call)).length, 1);
});

test('halb angekommener Upload wird entfernt und wiederholt', async () => {
  trouble = [{ when: UPLOAD, status: 500, act: async () => seed('app.exe', 'ne') }];
  await gitea.putAsset('r', release, 'app.exe', 'neu!');
  assert.deepEqual(size('app.exe'), ['neu!']);
});

test('Ersetzen: Die alte Datei bleibt bis zum vollständigen Upload abrufbar', async () => {
  seed('latest.yml', 'alt');
  const current = { ...release, assets: [...assets] };
  trouble = Array.from({ length: 20 }, () => ({ when: UPLOAD, status: 401 }));
  await assert.rejects(gitea.putAsset('r', current, 'latest.yml', 'neuer'), /401/);
  assert.deepEqual(size('latest.yml'), ['alt']);

  seed('neu-latest.yml', 'Rest');
  const duringUpload = [];
  trouble = [{
    when: UPLOAD,
    status: 500,
    act: async (_url, { body }) => {
      seed(body.get('attachment').name, 'ne');
      duringUpload.push(size('latest.yml'));
    },
  }, {
    when: UPLOAD,
    act: async (url, options) => {
      duringUpload.push(size('latest.yml'));
      await handle(url, options);
    },
  }];
  await gitea.putAsset('r', current, 'latest.yml', 'neuer');
  assert.deepEqual(duringUpload, [['alt'], ['alt']]);
  assert.deepEqual(assets.map(({ name, data }) => [name, data]), [['latest.yml', 'neuer']]);
});

test('Löschen, das trotz Fehlermeldung geklappt hat, gilt als erledigt', async () => {
  seed('alt.bin', 'x');
  trouble = [{ when: /^DELETE/, status: 502, act: handle }];
  assert.equal(await gitea.api('/repos/r/releases/7/assets/1', { method: 'DELETE' }), null);
  await assert.rejects(gitea.api('/repos/r/releases/7/assets/99', { method: 'DELETE' }), /404/, 'von Anfang an nicht da ist ein Fehler');
});

test('Release wird nach abgerissener Antwort nicht zweimal angelegt', async () => {
  trouble = [{ when: /^POST/, act: handle }];
  const made = await gitea.createRelease('r', { tag_name: 'v1' });
  assert.equal(made.id, 7);
  assert.equal(releases.length, 1);
});

test('unklarer Ausgang bei einem anderen POST: kein blinder zweiter Versuch', async () => {
  trouble = [{ status: 500 }];
  await assert.rejects(gitea.api('/repos/r/releases', { method: 'POST', body: {} }), /500/);
  assert.equal(calls.length, 1);
});

test('unvollständig geladene oder kurz verweigerte Datei wird neu geladen', async () => {
  seed('app.apk', 'ganz');
  trouble = [{ status: 404 }];
  const asset = { name: 'app.apk', size: 4, browser_download_url: 'https://gitea.test/datei/app.apk' };
  assert.equal(String(await gitea.getAsset(asset)), 'ganz');
  await assert.rejects(gitea.getAsset({ ...asset, size: 9 }), /nicht vollständig/);
});
