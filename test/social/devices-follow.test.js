import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevices } from '../../social/devices.js';

const PC = 'pc0000000001';
const PHONE = 'handy0000001';
const body = (state = {}) => ({ name: 'PC', kind: 'computer', state: { track: { name: 'A', artist: 'B', id: 'abc' }, playing: true, position: 10, duration: 300, volume: 1, ...state } });
const idle = { name: 'Handy', kind: 'phone', state: { track: null, volume: 1 } };
const settled = async (promise) => {
  let done = false;
  promise.then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 10));
  return done;
};

test('Wechselt am PC Titel oder Pause, kommt die wartende Anfrage des Handys leer zurück', async () => {
  const devices = createDevices();
  devices.report('u', PC, body());
  devices.report('u', PHONE, idle);
  let waiting = devices.wait('u', PHONE, () => {});
  // Nur die Stelle oder die Lautstärke: kein Wecken
  devices.report('u', PC, body({ position: 40, volume: 0.5 }));
  assert.equal(await settled(waiting), false);
  devices.report('u', PC, body({ track: { name: 'C', artist: 'B', id: 'def' } }));
  assert.deepEqual(await waiting, []);
  waiting = devices.wait('u', PHONE, () => {});
  devices.report('u', PC, body({ track: { name: 'C', artist: 'B', id: 'def' }, playing: false }));
  assert.deepEqual(await waiting, []);
});

test('fremde Konten und das Gerät selbst werden nicht geweckt', async () => {
  const devices = createDevices();
  devices.report('u', PC, body());
  devices.report('anderer', PHONE, idle);
  const own = devices.wait('u', PC, () => {});
  const foreign = devices.wait('anderer', PHONE, () => {});
  devices.report('u', PC, body({ playing: false }));
  assert.equal(await settled(own), false);
  assert.equal(await settled(foreign), false);
  // Aufräumen: die Anfragen beenden
  devices.report('u', PC, { leave: true });
  devices.report('anderer', PHONE, { leave: true });
});

test('Herkunft der Wiedergabe geht mit, geprüft und gekürzt', async () => {
  const devices = createDevices();
  const origin = { type: 'playlist', id: 'p1', label: 'Aus der Playlist', name: 'RAP', fremd: 1 };
  const clean = { type: 'playlist', id: 'p1', label: 'Aus der Playlist', name: 'RAP' };
  devices.report('u', PC, body({ origin }));
  devices.report('u', PHONE, idle);
  assert.deepEqual(devices.list('u', PHONE)[0].origin, clean);
  devices.report('u', PC, body({ origin: { type: 'boese', id: 'p1', label: 'x', name: 'y'.repeat(500) } }));
  assert.deepEqual(devices.list('u', PHONE)[0].origin, { label: 'x', name: 'y'.repeat(150) });
  devices.report('u', PC, body({ origin: 'nein' }));
  assert.equal(devices.list('u', PHONE)[0].origin, undefined);
  const waiting = devices.wait('u', PC, () => {});
  devices.push('u', PC, { name: 'load', arg: { queue: [{ id: 'abc', name: 'A' }], index: 0, position: 0, playing: true, origin } });
  assert.deepEqual((await waiting)[0].arg.origin, clean);
});
