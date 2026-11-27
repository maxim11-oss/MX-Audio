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
