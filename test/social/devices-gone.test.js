import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createDevices } from '../../social/devices.js';

// Geistergerät: Eine spielende App verschwindet ohne Abmelden (abgeschossen, abgestürzt). Die anderen Geräte sollen
// sie nicht mehr bis zu einer Minute als spielend sehen.

const body = (extra = {}) => ({ name: 'Handy', kind: 'phone', state: { track: { name: 'A', artist: 'B', id: 'abc' }, playing: true, position: 10, duration: 300, volume: 1, ...extra } });

function withClock(fn) {
  return async () => {
    mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
    try {
      await fn();
    } finally {
      mock.timers.reset();
    }
  };
}

// Eine wartende Anfrage, deren Verbindung der Test abreißen lassen kann
function waitWithClose(devices, id) {
  let close;
  const result = devices.wait('u', id, (stop) => (close = stop));
  return { result, close: () => close() };
}

test('Abgerissene Verbindung: nach kurzer Frist nicht mehr spielend, Stelle bleibt stehen', withClock(async () => {
  const devices = createDevices();
  devices.report('u', 'handy0000001', body());
  const waiting = waitWithClose(devices, 'handy0000001');
  mock.timers.tick(2000);
  waiting.close();
  // Ein kurzer Aussetzer zählt noch nicht
  mock.timers.tick(5000);
  assert.equal(devices.list('u', 'pc0000000001')[0].playing, true);
  mock.timers.tick(5000);
  const [device] = devices.list('u', 'pc0000000001');
  assert.equal(device.playing, false);
  // Stand beim Abreißen: 10 s + 2 s
  assert.equal(device.position, 12);
  // Das Gerät bleibt als Ziel in der Liste, mit seinem Titel
  assert.equal(device.track.id, 'abc');
  mock.timers.tick(20000);
  assert.equal(devices.list('u', 'pc0000000001')[0].position, 12);
}));

test('Kommt das Gerät zurück, spielt es wieder', withClock(async () => {
  const devices = createDevices();
  devices.report('u', 'handy0000001', body());
  waitWithClose(devices, 'handy0000001').close();
  mock.timers.tick(10000);
  assert.equal(devices.list('u', null)[0].playing, false);
  // Neue wartende Anfrage nach einem Funkloch
  devices.wait('u', 'handy0000001', () => {});
  assert.equal(devices.list('u', null)[0].playing, true);
  waitWithClose(devices, 'handy0000001');
  devices.report('u', 'handy0000001', body({ position: 40 }));
  assert.equal(devices.list('u', null)[0].playing, true);
}));

test('Normales Ende einer wartenden Anfrage zählt nicht als Abriss', withClock(async () => {
  const devices = createDevices();
  devices.report('u', 'handy0000001', body());
  const waiting = waitWithClose(devices, 'handy0000001');
  // Nach 25 s kommt sie leer zurück, danach meldet close nur das Ende der Antwort
  mock.timers.tick(25000);
  assert.deepEqual(await waiting.result, []);
  waiting.close();
  devices.report('u', 'handy0000001', body());
  mock.timers.tick(15000);
  assert.equal(devices.list('u', null)[0].playing, true);
}));

test('Ohne Meldung über 45 s gilt ein spielendes Gerät als weg; Pausiertes bleibt wie es ist', withClock(async () => {
  const devices = createDevices();
  devices.report('u', 'handy0000001', body());
  devices.report('u', 'pc0000000001', { ...body({ playing: false, position: 5 }), name: 'PC', kind: 'computer' });
  mock.timers.tick(40000);
  const byName = () => Object.fromEntries(devices.list('u', null).map((device) => [device.name, device]));
  assert.equal(byName().Handy.playing, true);
  mock.timers.tick(10000);
  assert.equal(byName().Handy.playing, false);
  assert.equal(byName().Handy.position, 10);
  assert.equal(byName().PC.playing, false);
  assert.equal(byName().PC.position, 5);
}));
