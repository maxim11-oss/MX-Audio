import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaFocus, createPosition } from '../web/src/native/mediaFocus.js';

function stand() {
  const log = [];
  const at = { hidden: false };
  const focus = createMediaFocus({
    showTrack: (track) => log.push(`titel ${track.name}`),
    showState: ({ state, remote }) => log.push(`${state}${remote ? ' dort' : ''}`),
    hidden: () => at.hidden,
  });
  return { focus, log, at, take: () => log.splice(0) };
}
const own = (playing, name = 'Eigener') => ({ track: { name }, playing, position: 1, duration: 100 });
const there = (name, playing = true, actions = {}) => ({ key: name, track: { name }, artwork: null, playing, position: 5, duration: 100, actions });

test('die eigene Wiedergabe wie bisher', () => {
  const { focus, take } = stand();
  focus.setTrack({ name: 'Eigener' }, null);
  focus.setState(own(true));
  focus.setState(own(false));
  focus.setState({ track: null, playing: false, position: 0, duration: 0 });
  assert.deepEqual(take(), ['titel Eigener', 'playing', 'paused', 'none']);
});

test('läuft es woanders, geht das vor; danach steht der eigene Titel wieder da', () => {
  const { focus, take } = stand();
  focus.setTrack({ name: 'Eigener' }, null);
  focus.setState(own(false));
  take();
  focus.setRemote(there('Vom PC'));
  assert.deepEqual(take(), ['titel Vom PC', 'playing dort']);
  // Was hier passiert, ändert nichts an der Anzeige
  focus.setTrack({ name: 'Anderer' }, null);
  focus.setState(own(false, 'Anderer'));
  assert.deepEqual(take(), []);
  // Neue Stelle, gleicher Titel: kein neues Cover
  focus.setRemote(there('Vom PC', false));
  assert.deepEqual(take(), ['paused dort']);
  focus.setRemote(there('Nächster'));
  assert.deepEqual(take(), ['titel Nächster', 'playing dort']);
  focus.setRemote(null);
  assert.deepEqual(take(), ['titel Anderer', 'paused']);
  focus.setRemote(null);
  assert.deepEqual(take(), []);
});

test('die Knöpfe gehen an das, was gezeigt wird', () => {
  const { focus, log } = stand();
  focus.setActions({ pause: () => log.push('hier') });
  focus.run('pause');
  focus.setRemote(there('Vom PC', true, { pause: () => log.push('am PC') }));
  log.length = 0;
  focus.run('pause');
  focus.run('seekto', { seekTime: 3 });
  assert.deepEqual(log, ['am PC']);
  focus.setRemote(null);
  log.length = 0;
  focus.run('pause');
  assert.deepEqual(log, ['hier']);
});

test('im Hintergrund wird nur weitergeführt, nie neu gestartet', () => {
  const { focus, at, take } = stand();
  at.hidden = true;
  focus.setRemote(there('Vom PC'));
  assert.deepEqual(take(), ['titel Vom PC']);
  at.hidden = false;
  focus.setRemote(there('Vom PC'));
  assert.deepEqual(take(), ['playing dort']);
  at.hidden = true;
  focus.setRemote(there('Vom PC', false));
  assert.deepEqual(take(), ['paused dort']);
  // Dort zu Ende, hier nichts geladen: weg, und im Hintergrund kommt sie nicht von selbst zurück
  focus.setRemote(null);
  assert.deepEqual(take(), ['none']);
  focus.setRemote(there('Vom PC'));
  assert.deepEqual(take(), ['titel Vom PC']);
});

test('Kopfhörer abgezogen: hält nur an, was hier spielt', () => {
  const { focus, log, take } = stand();
  focus.setActions({ pause: () => log.push('pause hier') });
  focus.setTrack({ name: 'Eigener' }, null);
  focus.setState(own(false));
  take();
  focus.pauseOwn();
  assert.deepEqual(take(), []);
  focus.setState(own(true));
  focus.setRemote(there('Vom PC', true, { pause: () => log.push('pause dort') }));
  take();
  focus.pauseOwn();
  assert.deepEqual(take(), ['pause hier']);
});

test('im Hintergrund abgelehnte Benachrichtigung kommt beim Öffnen, an der richtigen Stelle', () => {
  const shown = [];
  let time = 1000;
  const focus = createMediaFocus({ showTrack() {}, showState: (s) => shown.push(s), hidden: () => true, now: () => time });
  focus.setState(own(true));
  focus.reopened();
  assert.equal(shown.length, 1);
  focus.refused();
  time += 30_000;
  focus.reopened();
  assert.equal(shown.length, 2);
  assert.equal(shown[1].state, 'playing');
  assert.equal(shown[1].position, 31);
});

test('neuer Titel wieder bei 0: gleiche Stellen unterscheiden sich um höchstens 2 ms und bleiben im Bereich', () => {
  const duration = 30;
  for (const position of [0, 12, duration]) {
    const report = createPosition();
    const [first, second, third] = [1, 2, 3].map(() => report(position, duration));
    assert.notEqual(first, second);
    assert.notEqual(second, third);
    assert.ok(Math.abs(first - second) <= 0.002);
    assert.ok(Math.abs(second - third) <= 0.002);
    for (const value of [first, second, third]) assert.ok(value >= 0 && value <= duration);
  }
});

test('geänderte Stellen kommen unverändert an, Werte außerhalb werden begrenzt', () => {
  const report = createPosition();
  const duration = 30;
  assert.equal(report(12.345, duration), 12.345);
  assert.equal(report(5.678, duration), 5.678);
  assert.equal(report(-1, duration), 0);
  assert.equal(report(31, duration), duration);
});
