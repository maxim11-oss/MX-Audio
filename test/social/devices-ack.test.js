// Aufruf: node --test test/social/devices-ack.test.js
// MX Connect: Befehle an ein Gerät (PC steuert Handy) gehen nicht mehr verloren, wenn die wartende Anfrage still abreißt
// (Funkwechsel, eingefrorene App). Neuere Apps quittieren die zuletzt ausgeführte Nummer mit der nächsten Anfrage.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createDevices } from '../../social/devices.js';

const PHONE = 'handy0000001';
const phone = { name: 'Handy', kind: 'phone', state: { track: { name: 'A', artist: 'B', id: 'abc' }, playing: true, position: 10, duration: 300, volume: 1 } };
const settled = async (promise) => {
  let done = false;
  promise.then(() => (done = true));
  await new Promise((resolve) => setImmediate(resolve));
  return done;
};
const fresh = () => {
  const devices = createDevices();
  devices.report('u', PHONE, phone);
  return devices;
};

test('Mit Quittung: Ging die Antwort verloren, kommt der Befehl mit der nächsten Anfrage noch einmal', async () => {
  const devices = fresh();
  const lost = devices.wait('u', PHONE, () => {}, 0);
  assert.equal(devices.push('u', PHONE, { name: 'pause' }), true);
  const [pause] = await lost;
  assert.equal(pause.name, 'pause');
  assert.ok(Number.isSafeInteger(pause.seq));
  // Die Antwort kam nie an: Das Handy fragt mit der alten Quittung und bekommt denselben Befehl sofort
  assert.deepEqual(await devices.wait('u', PHONE, () => {}, 0), [pause]);
  // Quittiert, wartet die Anfrage
  assert.equal(await settled(devices.wait('u', PHONE, () => {}, pause.seq)), false);
});

test('Ohne Quittung (ältere App): Ausgeliefert heißt erledigt, wie bisher', async () => {
  const devices = fresh();
  const first = devices.wait('u', PHONE, () => {});
  devices.push('u', PHONE, { name: 'pause' });
  assert.deepEqual((await first).map((c) => c.name), ['pause']);
  assert.equal(await settled(devices.wait('u', PHONE, () => {})), false);
});

test('Ohne wartende Anfrage aufgehoben, der Reihe nach und mit wachsender Nummer', async () => {
  const devices = fresh();
  devices.push('u', PHONE, { name: 'pause' });
  devices.push('u', PHONE, { name: 'next' });
  const commands = await devices.wait('u', PHONE, () => {}, 0);
  assert.deepEqual(commands.map((c) => c.name), ['pause', 'next']);
  assert.ok(commands[1].seq > commands[0].seq);
  // Nur der erste quittiert: Der zweite kommt noch einmal
  assert.deepEqual((await devices.wait('u', PHONE, () => {}, commands[0].seq)).map((c) => c.name), ['next']);
});

test('Ein Regler-Wert ersetzt den nicht quittierten vorigen', async () => {
  const devices = fresh();
  devices.push('u', PHONE, { name: 'setVolume', arg: 0.2 });
  devices.push('u', PHONE, { name: 'setVolume', arg: 0.6 });
  assert.deepEqual((await devices.wait('u', PHONE, () => {}, 0)).map((c) => c.arg), [0.6]);
});

test('Befehle älter als eine Minute wirken nicht mehr', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  try {
    const devices = fresh();
    devices.push('u', PHONE, { name: 'pause' });
    mock.timers.tick(30_000);
    devices.report('u', PHONE, phone); // bleibt gemeldet
    devices.push('u', PHONE, { name: 'next' });
    mock.timers.tick(31_000);
    devices.report('u', PHONE, phone);
    assert.deepEqual((await devices.wait('u', PHONE, () => {}, 0)).map((c) => c.name), ['next']);
  } finally {
    mock.timers.reset();
  }
});
