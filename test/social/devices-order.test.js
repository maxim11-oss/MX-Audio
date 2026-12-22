// Aufruf: node --test test/social/devices-order.test.js
// MX Connect im Dienst: wer zuletzt begann, verschlafene Startbefehle, verpasste Änderungen, Name und Zufall
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createDevices } from '../../social/devices.js';

const PC = 'pc0000000001';
const PHONE = 'handy0000001';
const track = { name: 'A', artist: 'B', id: 'abc' };
const body = (playing, name = 'Gerät') => ({ name, kind: 'computer', state: { track, playing, position: 0, duration: 300, volume: 1 } });
const load = { queue: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], index: 0, position: 0, playing: true };
const settled = async (promise) => {
  let done = false;
  promise.then(() => (done = true));
  await new Promise((resolve) => setImmediate(resolve));
  return done;
};
const both = () => {
  const devices = createDevices();
  devices.report('u', PC, body(false));
  devices.report('u', PHONE, body(false));
  return devices;
};
const names = async (promise) => (await promise).map((command) => command.name);

test('Beginnen zwei Geräte fast zugleich, gilt nur das spätere als neuer', () => {
  const devices = both();
  devices.report('u', PC, body(true));
  devices.report('u', PHONE, body(true));
  assert.equal(devices.list('u', PC)[0].newer, true);
  assert.equal('newer' in devices.list('u', PHONE)[0], false);
});

test('Ein kurzer Aussetzer beim Titelwechsel macht ein Gerät nicht zum neueren', (t) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  t.after(() => mock.timers.reset());
  const devices = both();
  devices.report('u', PC, body(true));
  mock.timers.tick(5000);
  devices.report('u', PHONE, body(true));
  devices.report('u', PC, body(false));
  mock.timers.tick(400);
  devices.report('u', PC, body(true));
  assert.equal('newer' in devices.list('u', PHONE)[0], false);
  // Nach einer echten Pause schon
  devices.report('u', PC, body(false));
  mock.timers.tick(4000);
  devices.report('u', PC, body(true));
  assert.equal(devices.list('u', PHONE)[0].newer, true);
});

test('Was Musik startet, verfällt nach 20 s, mit ttl früher; Pause gilt weiter 60 s', async (t) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  t.after(() => mock.timers.reset());
  const devices = both();
  devices.push('u', PHONE, { name: 'pause' });
  devices.push('u', PHONE, { name: 'play' });
  devices.push('u', PHONE, { name: 'load', arg: load, ttl: 8000 });
  mock.timers.tick(7000);
  assert.deepEqual(await names(devices.wait('u', PHONE, () => {}, 0)), ['pause', 'play', 'load']);
  mock.timers.tick(2000);
  assert.deepEqual(await names(devices.wait('u', PHONE, () => {}, 0)), ['pause', 'play']);
  mock.timers.tick(12000);
  assert.deepEqual(await names(devices.wait('u', PHONE, () => {}, 0)), ['pause']);
});

test('Eine Änderung, während das andere Gerät gerade nicht wartet, kommt mit seiner nächsten Anfrage an', async () => {
  const devices = createDevices();
  devices.report('u', PC, body(false));
  devices.report('u', PHONE, body(false));
  if (await settled(devices.wait('u', PC, () => {}, 0))) devices.wait('u', PC, () => {}, 0);
  // Die wartende Anfrage des PCs kommt leer zurück; bis zur nächsten ändert sich am Handy wieder etwas
  devices.report('u', PHONE, body(true));
  devices.report('u', PHONE, body(false));
  const next = devices.wait('u', PC, () => {}, 0);
  assert.equal(await settled(next), true);
  assert.deepEqual(await next, []);
  assert.equal(await settled(devices.wait('u', PC, () => {}, 0)), false);
});

test('Ein neuer Gerätename weckt die anderen, ein gleicher nicht', async () => {
  const devices = createDevices();
  devices.report('u', PC, body(false, 'PC'));
  const waiting = devices.wait('u', PC, () => {}, 0);
  devices.report('u', PHONE, body(false, 'Handy'));
  await waiting;
  const next = devices.wait('u', PC, () => {}, 0);
  devices.report('u', PHONE, body(false, 'Handy'));
  assert.equal(await settled(next), false);
  devices.report('u', PHONE, body(false, 'Küche'));
  assert.equal(await settled(next), true);
  assert.equal(devices.list('u', PC)[0].name, 'Küche');
});

test('Meldet sich ein Gerät ab, erfahren es die anderen sofort', async () => {
  const devices = createDevices();
  devices.report('u', PHONE, body(true));
  devices.report('u', PC, body(false));
  const waiting = devices.wait('u', PC, () => {}, 0);
  devices.report('u', PHONE, { leave: true });
  assert.equal(await settled(waiting), true);
});

test('Ist die Verbindung eines Geräts seit über 8 s abgerissen, sagt Umziehen gleich Bescheid', (t) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  t.after(() => mock.timers.reset());
  const devices = createDevices();
  devices.report('u', PHONE, body(false));
  let cut;
  devices.wait('u', PHONE, (fn) => (cut = fn), 0);
  cut();
  mock.timers.tick(5000);
  assert.equal(devices.push('u', PHONE, { name: 'load', arg: load }), true);
  mock.timers.tick(4000);
  assert.equal(devices.push('u', PHONE, { name: 'load', arg: load }), false);
  // Pause bleibt liegen: Kommt es doch zurück, hält es an
  assert.equal(devices.push('u', PHONE, { name: 'pause' }), true);
});

test('Zufall, Wiederholen und Reihenfolge gehen geprüft mit; Unsinn fällt weg, der Rest gilt', async () => {
  const devices = createDevices();
  devices.report('u', PHONE, body(false));
  const sent = async (extra) => {
    devices.push('u', PHONE, { name: 'load', arg: { ...load, ...extra } });
    return (await devices.wait('u', PHONE, () => {}, 0))[0].arg;
  };
  const good = await sent({ shuffle: true, repeat: 'all', order: [1, 0] });
  assert.deepEqual([good.shuffle, good.repeat, good.order], [true, 'all', [1, 0]]);
  for (const order of [[0, 0], [0], [0, 2], [0, 0.5], 'x']) {
    const bad = await sent({ shuffle: 'ja', repeat: 'immer', order });
    assert.equal(bad.queue.length, 2);
    assert.deepEqual(['shuffle', 'repeat', 'order'].filter((key) => key in bad), []);
  }
});
