// Aufruf: node --test test/devicesFlow.test.js
// MX Connect mit mehreren Geräten: echte App-Seite (web/src/devices.js) gegen den echten Dienst-Teil, Netz und Dienst
// gestört (Prüfstand in devicesBench.mjs). Jede Prüfung hat ihr eigenes Konto; sie laufen nebeneinander.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBench, sleep, song, until } from './devicesBench.mjs';

const songs = (...ids) => ids.map((id) => song(id));
const bench = async (t, ...names) => {
  const b = createBench();
  t.after(() => b.stop());
  return [b, ...(await Promise.all(names.map((name) => b.gear(name))))];
};
const target = (gear) => gear.m.steered()?.id ?? null;

describe('MX Connect', { concurrency: true }, () => {
  test('Umziehen reihum über drei Geräte: Es spielt immer genau eines', async (t) => {
    const [, pc, phone, tablet] = await bench(t, 'PC', 'Handy', 'Tablet');
    pc.play(songs('a', 'b', 'c'), 1);
    const ring = [pc, phone, tablet];
    for (let i = 0; i < 4; i++) {
      const [from, to] = [ring[i % 3], ring[(i + 1) % 3]];
      await sleep(1200);
      await from.m.refreshDevices();
      await from.m.castTo(to.id);
      assert.deepEqual(ring.map((gear) => gear.player.playing), ring.map((gear) => gear === to), `Runde ${i + 1}`);
      assert.equal(to.player.index, 1);
    }
    // Auch danach hält keines ein anderes nachträglich an
    await sleep(2500);
    assert.deepEqual(ring.map((gear) => gear.player.playing), [false, true, false]);
  });

  test('Fast gleichzeitig Play auf zwei Geräten: Eines spielt weiter, nicht keines', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    phone.play(songs('b'));
    await sleep(3000);
    assert.equal([pc, phone].filter((gear) => gear.player.playing).length, 1);
  });

  test('Setzt ein Gerät nach kurzem Puffern wieder ein, während ein anderes beginnt, spielen nicht beide weiter', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await sleep(1500);
    // Für den Dienst lang genug für einen neuen Beginn, für das Gerät selbst nicht (GAP in devicesClaim.js)
    pc.pause();
    await sleep(1700);
    phone.play(songs('b'));
    await sleep(200);
    pc.play(songs('a'));
    await sleep(6000);
    assert.equal([pc, phone].filter((gear) => gear.player.playing).length, 1);
  });

  test('Ziel ohne Netz: Die Musik läuft hier weiter und startet dort nicht verspätet', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    phone.goOffline(true);
    await assert.rejects(pc.m.castTo(phone.id), /Die Musik läuft hier weiter/);
    assert.equal(pc.player.playing, true);
    await sleep(500);
    phone.calls.length = 0;
    phone.goOffline(false);
    // Sobald das Handy wieder nach Befehlen fragt, käme ein liegengebliebener sofort an
    await until(() => phone.calls.some((call) => call.startsWith('GET ich/wait')), 'Handy fragt wieder', 20000);
    await sleep(400);
    assert.equal(phone.player.playing, false);
    assert.equal(pc.player.playing, true);
  });

  test('Ziel meldet sich mitten im Umziehen ab: gleich eine klare Meldung, keine 8 s Warten', async (t) => {
    const [b, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    phone.goOffline(true);
    const began = Date.now();
    const cast = pc.m.castTo(phone.id);
    setTimeout(() => b.service.report('u', phone.id, { leave: true }), 300);
    await assert.rejects(cast, /Handy ist nicht mehr da\. Die Musik läuft hier weiter/);
    assert.ok(Date.now() - began < 2500);
    assert.equal(pc.player.playing, true);
  });

  test('Eigenes Netz bricht beim Umziehen weg: Hier wird es nicht still', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    phone.goOffline(true);
    const cast = pc.m.castTo(phone.id);
    setTimeout(() => pc.goOffline(true), 60);
    await assert.rejects(cast);
    assert.equal(pc.player.playing, true);
  });

  test('Langsames Netz: Der Vorgriff in der Anzeige gilt nicht als Bestätigung des Ziels', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    phone.goOffline(true);
    pc.lag = 250;
    const began = Date.now();
    await assert.rejects(pc.m.castTo(phone.id), /Handy hat noch nicht geantwortet/);
    // Vorher zählten nur die Versuche: Hier dauerte es über eine halbe Minute bis zur Meldung
    assert.ok(Date.now() - began < 12000);
    assert.equal(pc.player.playing, true);
  });

  test('Ziel darf ohne Tipp nicht abspielen: Die Meldung sagt, was zu tun ist', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    phone.player.blocked = true;
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    await assert.rejects(pc.m.castTo(phone.id), /Tippe auf Handy einmal auf Abspielen/);
    assert.equal(pc.player.playing, true);
  });

  test('Eine verlorene Abfrage leert die Geräteliste nicht und trennt nicht', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await until(() => target(phone) === pc.id, 'Handy folgt dem PC');
    phone.goOffline(true);
    await phone.m.refreshDevices();
    assert.equal(target(phone), pc.id);
  });

  test('Dienst startet neu: Geräte finden sich in wenigen Sekunden wieder, die Verbindung bleibt', async (t) => {
    const [b, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await phone.m.refreshDevices();
    phone.m.connectDevice(pc.id);
    pc.pause();
    await sleep(300);
    b.restart(1000);
    await until(() => b.names().length === 2, 'beide wieder gemeldet', 6000);
    await phone.m.refreshDevices();
    assert.equal(target(phone), pc.id);
    await phone.m.sendToDevice(pc.id, 'play');
    await until(() => pc.player.playing, 'PC gehorcht wieder', 4000);
  });

  test('Nach langem Schlaf: Ein alter Startbefehl startet nichts mehr, ein neuer schon', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    pc.pause();
    await sleep(300);
    await phone.m.refreshDevices();
    const wake = pc.sleep();
    await phone.m.sendToDevice(pc.id, 'play', undefined, 1000);
    await sleep(1300);
    wake(3 * 3600_000);
    await sleep(1000);
    assert.equal(pc.player.playing, false);
    await phone.m.sendToDevice(pc.id, 'play');
    await until(() => pc.player.playing, 'neuer Befehl wirkt');
  });

  test('Uhren gehen Stunden auseinander: Umziehen und Zurückholen klappen trotzdem', async (t) => {
    const b = createBench();
    t.after(() => b.stop());
    const [pc, phone] = await Promise.all([b.gear('PC', { skew: 3 * 3600_000 }), b.gear('Handy', { skew: -5 * 3600_000 })]);
    pc.play(songs('a', 'b'));
    await pc.m.refreshDevices();
    await pc.m.castTo(phone.id);
    assert.deepEqual([pc.player.playing, phone.player.playing], [false, true]);
    await sleep(1500);
    await pc.m.refreshDevices();
    await pc.m.pullFrom(phone.id);
    await until(() => pc.player.playing && !phone.player.playing, 'zurück am PC', 2000);
    await sleep(2500);
    assert.equal(pc.player.playing, true);
  });

  test('Ein Gerät mit Spotify-Titel gibt nichts her: Meldung nach 3 statt 9 s', async (t) => {
    const b = createBench();
    t.after(() => b.stop());
    const [pc, phone] = await Promise.all([b.gear('PC', { spotify: true }), b.gear('Handy')]);
    pc.play([{ ...song('a'), id: undefined }]);
    await until(() => target(phone) === pc.id, 'Handy zeigt den PC');
    const began = Date.now();
    await assert.rejects(phone.m.pullFrom(pc.id), /lässt sich nicht mitnehmen/);
    assert.ok(Date.now() - began < 5000);
  });

  test('Befehle von zwei Geräten zugleich kommen beide genau einmal an', async (t) => {
    const [, pc, phone, tablet] = await bench(t, 'PC', 'Handy', 'Tablet');
    pc.play(songs('a', 'b', 'c', 'd'));
    await Promise.all([phone.m.refreshDevices(), tablet.m.refreshDevices()]);
    pc.ran.length = 0;
    await Promise.all([phone.m.sendToDevice(pc.id, 'next'), tablet.m.sendToDevice(pc.id, 'next'), tablet.m.sendToDevice(pc.id, 'setVolume', 0.4)]);
    await until(() => pc.player.volume === 0.4 && pc.player.index === 2, 'alles ausgeführt');
    await sleep(600);
    assert.deepEqual([...pc.ran].sort(), ['next', 'next', 'setVolume']);
  });

  test('Neuer Name: nach Sekundenbruchteilen auf dem anderen Gerät, gekürzt, leer heißt Standardname', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await until(() => target(phone) === pc.id, 'Handy zeigt den PC');
    await sleep(500);
    // Kein eigenes Nachsehen hier: Der Dienst weckt das wartende Handy
    pc.m.setDeviceName('  Mein   Schreibtisch ');
    await until(() => phone.m.steered().name === 'Mein Schreibtisch', 'neuer Name am Handy', 1000);
    pc.m.setDeviceName('x'.repeat(60));
    assert.equal(pc.m.getDeviceName().length, pc.m.NAME_MAX);
    pc.m.setDeviceName(' ');
    assert.equal(pc.m.getDeviceName(), pc.m.defaultDeviceName);
    assert.equal(pc.storage.has('musikapp.deviceName'), false);
  });
});
