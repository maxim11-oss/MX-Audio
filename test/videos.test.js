// Aufruf: node --test test/videos.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as warten } from 'node:timers/promises';
import { createVideos } from '../server/videos.js';

const track = { artist: 'Yeat', title: 'Breathe', length: 170 };
const key = '2|yeat|breathe';
const tag = 24 * 60 * 60 * 1000;
const video = {
  id: 'abcdefghijk',
  kind: 'official',
  title: 'Yeat - Breathe (Official Music Video)',
  channel: 'Yeat',
  seconds: 170,
};

const html = `<script>var ytInitialData = ${JSON.stringify({
  contents: [{
    videoRenderer: {
      videoId: video.id,
      title: { runs: [{ text: video.title }] },
      ownerText: { runs: [{ text: video.channel }] },
      lengthText: { simpleText: '2:50' },
      ownerBadges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_VERIFIED_ARTIST' } }],
    },
  }],
})};</script>`;

function vorbereiten(t, vorFetch = async () => {}) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-videos-'));
  const datei = path.join(ordner, 'videos.json');
  const originalFetch = globalThis.fetch;
  const anfragen = [];

  t.after(() => {
    globalThis.fetch = originalFetch;
    fs.rmSync(ordner, { recursive: true, force: true });
  });

  globalThis.fetch = async (url) => {
    anfragen.push(url);
    await vorFetch();
    return { ok: true, text: async () => html };
  };

  return { ordner, datei, anfragen };
}

function leerenTrefferSchreiben(datei, alter) {
  fs.writeFileSync(datei, JSON.stringify({
    [key]: { at: Date.now() - alter, videos: [] },
  }));
}

test('Videos: findet das offizielle Video und merkt sich den Treffer', async (t) => {
  const { ordner, anfragen } = vorbereiten(t);
  const { find } = createVideos(ordner);

  assert.deepEqual(await find(track), [video]);
  assert.equal(anfragen.length, 1);
  assert.equal(new URL(anfragen[0]).searchParams.get('search_query'), 'Yeat Breathe official video');

  assert.deepEqual(await find(track), [video]);
  assert.equal(anfragen.length, 1);
});

test('Videos: zwei gleichzeitige Aufrufe teilen sich eine Suche', async (t) => {
  let freigeben;
  const freigabe = new Promise((resolve) => {
    freigeben = resolve;
  });
  const { ordner, anfragen } = vorbereiten(t, () => freigabe);
  const { find } = createVideos(ordner);

  const ersteSuche = find(track);
  const zweiteSuche = find(track);
  freigeben();

  assert.deepEqual(await Promise.all([ersteSuche, zweiteSuche]), [[video], [video]]);
  assert.equal(anfragen.length, 1);
});

test('Videos: speichert den Treffer nach gut zwei Sekunden und lädt ihn beim Neustart', async (t) => {
  const { ordner, datei, anfragen } = vorbereiten(t);
  const vorher = Date.now();

  assert.deepEqual(await createVideos(ordner).find(track), [video]);
  const nachher = Date.now();
  await warten(2100);

  const gespeichert = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const at = gespeichert[key]?.at;
  assert.ok(Number.isInteger(at) && at >= vorher && at <= nachher);
  assert.deepEqual(gespeichert, { [key]: { at, videos: [video] } });

  assert.deepEqual(await createVideos(ordner).find(track), [video]);
  assert.equal(anfragen.length, 1);
});

test('Videos: sucht bei einem leeren Treffer erneut, wenn er älter als 14 Tage ist', async (t) => {
  const { ordner, datei, anfragen } = vorbereiten(t);
  leerenTrefferSchreiben(datei, 15 * tag);

  assert.deepEqual(await createVideos(ordner).find(track), [video]);
  assert.equal(anfragen.length, 1);
});

test('Videos: übernimmt einen frischen leeren Treffer ohne neue Suche', async (t) => {
  const { ordner, datei, anfragen } = vorbereiten(t);
  leerenTrefferSchreiben(datei, tag);

  assert.deepEqual(await createVideos(ordner).find(track), []);
  assert.equal(anfragen.length, 0);
});

test('Videos: meldet einen YouTube-Ausfall trotz altem leerem Treffer und sucht danach wieder', async (t) => {
  const ausfall = new Error('YouTube ist nicht erreichbar');
  let ausgefallen = true;
  const { ordner, datei, anfragen } = vorbereiten(t, () => {
    if (ausgefallen) throw ausfall;
  });
  leerenTrefferSchreiben(datei, 15 * tag);
  const { find } = createVideos(ordner);

  await assert.rejects(find(track), { message: ausfall.message });
  assert.equal(anfragen.length, 2);

  ausgefallen = false;
  assert.deepEqual(await find(track), [video]);
  assert.equal(anfragen.length, 3);
});
