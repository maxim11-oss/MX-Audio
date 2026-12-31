// Uhr eines anderen Geräts (Ticking in web/src/RemotePlayer.jsx): ruht im Hintergrund und stimmt bei der Rückkehr sofort.
// Aufruf: node --test test/remoteClock.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { REACT, runHook } from './hookRun.mjs';

const { RemoteMirror } = await loadWith('RemotePlayer.jsx', {
  react: REACT,
  'react/jsx-runtime': 'export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx;',
  'player.jsx': 'export const castTrack = (track) => track; export const MirrorProgress = "stelle"; export const PlayerMirror = "spiegel";',
  'devices.js': 'export const queueOnDevice = () => {}; export const steer = () => {};',
  'toast.js': 'export const notice = () => {};',
  'remote-player.css': '',
});

test('Verborgen steht die Uhr, bei der Rückkehr stimmt die Stelle sofort', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const listeners = new Set();
  const document = (globalThis.document = {
    hidden: false,
    body: { classList: { add() {}, remove() {}, toggle() {} } },
    addEventListener: (type, run) => type === 'visibilitychange' && listeners.add(run),
    removeEventListener: (type, run) => listeners.delete(run),
  });
  const show = (on) => {
    document.hidden = !on;
    listeners.forEach((run) => run());
  };
  const device = { id: 'pc', name: 'PC', track: { id: 'a', name: 'Titel', artist: 'Künstler' }, playing: true, position: 10, duration: 200, volume: 1 };
  const mirror = runHook((props) => RemoteMirror(props));
  const { type: Ticking, props } = mirror.render({ device }).props.children;
  const run = runHook(Ticking);
  const position = () => run.value.props.position;
  run.render(props);
  assert.equal(position(), 10);
  t.mock.timers.tick(500);
  assert.equal(position(), 10.5);

  show(false);
  const renders = run.renders;
  t.mock.timers.tick(60_000);
  assert.equal(run.renders, renders);
  show(true);
  assert.equal(position(), 70.5);

  run.stop();
  assert.equal(listeners.size, 0);
  mirror.stop();
});
