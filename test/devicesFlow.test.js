// Aufruf: node --test test/devicesFlow.test.js
// MX Connect mit mehreren Geräten: echte App-Seite (web/src/devices.js) gegen den echten Dienst-Teil, Netz und Dienst
// gestört (Prüfstand in devicesBench.mjs). Jede Prüfung hat ihr eigenes Konto; sie laufen nebeneinander.
import { describe, test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { createBench, sleep, song, until } from './devicesBench.mjs';

// Hängt etwas, endet nur dieser eine Test
const test = (name, fn) => nodeTest(name, { timeout: 25000 }, fn);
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

  test('Verbindung stirbt still und das Netz kommt wieder: Das Handy meldet sich weiter und nimmt Befehle an', async (t) => {
    const b = createBench();
    t.after(() => b.stop());
    const [pc, phone] = await Promise.all([b.gear('PC'), b.gear('Handy', { native: true })]);
    pc.play(songs('a', 'b'));
    phone.stall(true);
    // Diese Meldung bekommt nie eine Antwort
    phone.m.setDeviceName('Neuer Name');
    await sleep(500);
    phone.stall(false);
    phone.window.dispatchEvent(new Event('online'));
    await until(() => b.names(pc.id).includes('Neuer Name'), 'Handy meldet sich wieder', 9000);
    await pc.m.refreshDevices();
    await pc.m.castTo(phone.id);
    assert.deepEqual([pc.player.playing, phone.player.playing], [false, true]);
  });

  test('Befehl ohne Antwort: Das Umziehen endet mit einer Meldung, statt ewig zu warten', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    pc.stall(true);
    const began = Date.now();
    await assert.rejects(pc.m.castTo(phone.id));
    assert.ok(Date.now() - began < 20000);
    assert.equal(pc.player.playing, true);
  });

  test('Holen: Die offene Dauer-Anfrage ist still abgerissen, der Titel kommt trotzdem gleich an', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a', 'b'));
    await until(() => target(phone) === pc.id, 'Handy zeigt den PC');
    phone.stall(true);
    phone.stall(false);
    const began = Date.now();
    await phone.m.pullFrom(pc.id);
    assert.ok(Date.now() - began < 3000);
    await until(() => phone.player.playing && !pc.player.playing, 'nur das Handy spielt', 3000);
    assert.equal(phone.player.queue.length, 2);
  });

  test('Holen: Antwortet die Quelle nicht, spielt es hier mit ihrem gemeldeten Stand weiter', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a', 'b', 'c'), 1);
    await until(() => target(phone) === pc.id, 'Handy zeigt den PC');
    await phone.m.refreshDevices();
    const wake = pc.sleep();
    await phone.m.pullFrom(pc.id);
    assert.deepEqual([phone.player.playing, phone.player.queue.map((track) => track.id)], [true, ['b', 'c']]);
    assert.equal(phone.player.queue[0].durationMs, 200_000);
    // An der Stelle, an der es dort inzwischen wäre
    assert.ok(Math.abs(phone.window.musikapp.state().position - pc.window.musikapp.state().position) < 1);
    // Wacht der PC danach auf, spielt nur noch das Handy, und es fängt nicht noch einmal an
    phone.ran.length = 0;
    wake(0);
    await until(() => !pc.player.playing, 'PC ist still', 4000);
    await sleep(500);
    assert.equal(phone.player.playing, true);
    assert.equal(phone.ran.includes('load'), false);
  });

  test('Holen ohne eigenes Netz: Hier beginnt nichts, die Quelle spielt allein weiter', async (t) => {
    const [, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a', 'b'));
    await until(() => target(phone) === pc.id, 'Handy zeigt den PC');
    phone.goOffline(true);
    await assert.rejects(phone.m.pullFrom(pc.id));
    assert.deepEqual([pc.player.playing, phone.player.playing], [true, false]);
  });

  test('Von einem Gerät auf ein drittes: Antwortet die Quelle nicht, bekommt das Ziel ihren gemeldeten Stand', async (t) => {
    const [, pc, phone, tablet] = await bench(t, 'PC', 'Handy', 'Tablet');
    pc.play(songs('a', 'b'));
    await until(() => target(phone) === pc.id, 'Handy zeigt den PC');
    pc.sleep();
    await phone.m.handoffTo(pc.id, tablet.id);
    assert.deepEqual([tablet.player.playing, tablet.player.queue[tablet.player.index].id], [true, 'a']);
    assert.equal(target(phone), tablet.id);
  });

  test('Schicken, während der Dienst neu startet: Es klappt trotzdem', async (t) => {
    const [b, pc, phone] = await bench(t, 'PC', 'Handy');
    pc.play(songs('a'));
    await pc.m.refreshDevices();
    b.restart(700);
    await pc.m.castTo(phone.id);
    assert.deepEqual([pc.player.playing, phone.player.playing], [false, true]);
  });

  test('Handy im Hintergrund: Beginnt der PC von sich aus, folgt die Benachrichtigung ihm', async (t) => {
    const b = createBench();
    t.after(() => b.stop());
    const [pc, phone] = await Promise.all([b.gear('PC'), b.gear('Handy', { native: true })]);
    phone.play(songs('a'));
    await sleep(600);
    phone.document.hidden = true;
    phone.document.dispatchEvent(new Event('visibilitychange'));
    await sleep(600);
    pc.play(songs('b', 'c'));
    await until(() => !phone.player.playing, 'Handy hält an', 4000);
    await until(() => phone.m.followed()?.track?.id === 'b', 'Handy folgt dem PC', 3000);
    // Auch pausiert im Hintergrund, ohne dass das Handy eben noch gespielt hat
    pc.play(songs('b', 'c'), 1);
    await until(() => phone.m.followed()?.track?.id === 'c', 'Handy folgt dem nächsten Titel', 3000);
  });
});
