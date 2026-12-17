import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevices } from '../../social/devices.js';

test('Geraetemeldung behaelt die Kennungen des Titels und verwirft Unsinn', () => {
  const devices = createDevices();
  const state = (track) => ({ state: { track, playing: true, position: 1, duration: 2, volume: 1 } });
  devices.report('u', 'geraet000001', { name: 'PC', ...state({ name: 'A', artist: 'B', id: 'abc', albumId: 'def', artistId: '../x', favorite: true, extra: 1 }) });
  assert.deepEqual(devices.list('u', null)[0].track, { name: 'A', artist: 'B', album: '', imageId: null, id: 'abc', albumId: 'def', artistId: null, favorite: true });
  devices.report('u', 'geraet000001', { name: 'PC', ...state({ name: 'A', artist: 'B' }) });
  assert.equal('id' in devices.list('u', null)[0].track, false);
});

const track = (id, extra = {}) => ({ id, name: `Titel ${id}`, artist: 'A', ...extra });
const body = (extra = {}) => ({ name: 'PC', state: { track: { name: 'A', artist: 'B', id: 'abc' }, playing: true, position: 1, duration: 2, volume: 1, ...extra } });

test('Meldung nimmt Zufall, Wiederholen und kommende Titel geprueft durch', () => {
  const devices = createDevices();
  devices.report('u', 'geraet000001', body({ shuffle: true, repeat: 'one', upcoming: [track('t1'), track('t2', { spotify: true }), track('t3')] }));
  const [device] = devices.list('u', null);
  assert.equal(device.shuffle, true);
  assert.equal(device.repeat, 'one');
  // Beim ersten unbrauchbaren Titel ist Schluss, damit die Abstaende stimmen
  assert.deepEqual(device.upcoming.map((t) => t.id), ['t1']);
  devices.report('u', 'geraet000001', body({ shuffle: 'ja', repeat: 'x', upcoming: 'nein' }));
  const [plain] = devices.list('u', null);
  assert.equal('shuffle' in plain, false);
  assert.equal('repeat' in plain, false);
  assert.equal('upcoming' in plain, false);
  devices.report('u', 'geraet000001', body({ upcoming: Array.from({ length: 50 }, (_, i) => track(`t${i}`)) }));
  assert.equal(devices.list('u', null)[0].upcoming.length, 30);
  // Ohne Kennung (altes Verhalten, Spotify) gibt es keine Warteschlange
  devices.report('u', 'geraet000001', { name: 'PC', state: { track: { name: 'A', artist: 'B' }, playing: true, upcoming: [track('t1')], shuffle: true } });
  assert.equal('upcoming' in devices.list('u', null)[0], false);
});

test('playedAgo: null ohne Spielen, sonst Zeit seit dem letzten Spielen', async () => {
  const devices = createDevices();
  devices.report('u', 'geraet000001', body({ playing: false }));
  assert.equal(devices.list('u', null)[0].playedAgo, null);
  devices.report('u', 'geraet000001', body({ playing: true }));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(devices.list('u', null)[0].playedAgo >= 25);
  // Die Pause-Meldung zählt noch als Spielen und setzt die Zeit auf jetzt
  devices.report('u', 'geraet000001', body({ playing: false }));
  assert.ok(devices.list('u', null)[0].playedAgo < 25);
  await new Promise((resolve) => setTimeout(resolve, 30));
  devices.report('u', 'geraet000001', body({ playing: false }));
  assert.ok(devices.list('u', null)[0].playedAgo >= 25);
});

async function pending(devices, id) {
  return devices.wait('u', id, () => {});
}

test('queueNext und queueAdd: Titel werden geprueft, hoechstens 100, kein Spotify', async () => {
  const devices = createDevices();
  devices.report('u', 'geraet000001', body());
  for (const name of ['queueNext', 'queueAdd']) {
    assert.equal(devices.push('u', 'geraet000001', { name, arg: { tracks: [track('t1')] } }), true);
    assert.equal(devices.push('u', 'geraet000001', { name }), null);
    assert.equal(devices.push('u', 'geraet000001', { name, arg: { tracks: [] } }), null);
    assert.equal(devices.push('u', 'geraet000001', { name, arg: { tracks: [track('t1', { spotify: true })] } }), null);
    assert.equal(devices.push('u', 'geraet000001', { name, arg: { tracks: [{ id: '../x', name: 'x' }] } }), null);
    assert.equal(devices.push('u', 'geraet000001', { name, arg: { tracks: Array.from({ length: 101 }, (_, i) => track(`t${i}`)) } }), null);
  }
  assert.equal(devices.push('u', 'geraet000001', { name: 'queueAdd', arg: { tracks: Array.from({ length: 100 }, (_, i) => track(`t${i}`)) } }), true);
  const commands = await pending(devices, 'geraet000001');
  // Mehrere Einreihungen ersetzen einander nicht
  assert.deepEqual(commands.map((c) => c.name), ['queueNext', 'queueAdd', 'queueAdd']);
  assert.equal(commands[0].arg.tracks[0].id, 't1');
  assert.equal(commands[0].arg.tracks[0].extra, undefined);
});

test('setRepeat, jumpTo und removeFromQueue pruefen ihr Argument', async () => {
  const devices = createDevices();
  devices.report('u', 'geraet000001', body());
  const push = (name, arg) => devices.push('u', 'geraet000001', { name, arg });
  assert.equal(push('setRepeat', 'all'), true);
  assert.equal(push('setRepeat', 'immer'), null);
  assert.equal(push('setRepeat', undefined), null);
  assert.equal(push('toggleShuffle'), true);
  assert.equal(push('jumpTo', { id: 't1', offset: 3 }), true);
  assert.equal(push('jumpTo', { id: 't1' }), null);
  assert.equal(push('jumpTo', { id: 't1', offset: 1.5 }), null);
  assert.equal(push('jumpTo', { id: 't1', offset: 500 }), null);
  assert.equal(push('jumpTo', { id: '../x', offset: 1 }), null);
  assert.equal(push('removeFromQueue', { id: 't2', offset: 2 }), true);
  assert.equal(push('removeFromQueue', 'x'), null);
  assert.deepEqual((await pending(devices, 'geraet000001')).map((c) => [c.name, c.arg]), [
    ['setRepeat', 'all'],
    ['toggleShuffle', null],
    ['jumpTo', { id: 't1', offset: 3 }],
    ['removeFromQueue', { id: 't2', offset: 2 }],
  ]);
});

test('Regler ersetzen einander weiterhin, setRepeat auch', async () => {
  const devices = createDevices();
  devices.report('u', 'geraet000001', body());
  for (const value of [0.1, 0.2, 0.3]) devices.push('u', 'geraet000001', { name: 'setVolume', arg: value });
  devices.push('u', 'geraet000001', { name: 'setRepeat', arg: 'all' });
  devices.push('u', 'geraet000001', { name: 'setRepeat', arg: 'one' });
  assert.deepEqual((await pending(devices, 'geraet000001')).map((c) => c.arg), [0.3, 'one']);
});

test('moveInQueue und clearQueue: nur unter den kommenden Titeln; queueEdit wird weitergereicht', async () => {
  const devices = createDevices();
  const state = { track: { name: 'A', artist: 'B', id: 't1' }, playing: true, position: 1, duration: 100, volume: 1, upcoming: [], queueEdit: true };
  devices.report('konto', 'geraet-0001', { name: 'PC', kind: 'computer', state });
  assert.equal(devices.list('konto', 'x')[0].queueEdit, true);
  const push = (name, arg) => devices.push('konto', 'geraet-0001', { name, arg });
  assert.equal(push('moveInQueue', { id: 't2', offset: 2, to: 1 }), true);
  assert.equal(push('moveInQueue', { id: 't2', offset: 2 }), null);
  assert.equal(push('moveInQueue', { id: 't2', offset: 2, to: 0 }), null);
  assert.equal(push('moveInQueue', { id: 't2', offset: -1, to: 2 }), null);
  assert.equal(push('clearQueue'), true);
  const commands = await devices.wait('konto', 'geraet-0001', () => {});
  // Die Nummer (seq) gehört zur Quittung, hier zählen Name und Argument
  assert.deepEqual(commands.map(({ name, arg }) => ({ name, arg })), [
    { name: 'moveInQueue', arg: { id: 't2', offset: 2, to: 1 } },
    { name: 'clearQueue', arg: null },
  ]);
});
