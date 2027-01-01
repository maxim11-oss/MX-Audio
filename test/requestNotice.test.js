// Was die Oberfläche zu eigenen Anfragen sagt, die Meldung „jetzt da“ und das Video als Ersatz (web/src/requests/).
// Aufruf: node --test test/requestNotice.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrivalNotice, arrived, requestFor, stateLabel } from '../web/src/requests/states.js';
import { createNotices } from '../web/src/requests/notices.js';
import { findStandIn } from '../web/src/requests/standIn.js';

const neu = { id: 'a', kind: 'album', title: 'Neu', artist: 'Band', state: 'here', itemId: 'j1', seen: false };

test('Beschriftung: eine Zahl nur, wenn der Fortschritt bekannt ist', () => {
  assert.equal(stateLabel({ state: 'loading', progress: 0.426 }), 'Lädt, 43 %');
  assert.equal(stateLabel({ state: 'loading', progress: null }), 'Lädt');
  assert.deepEqual(['requested', 'importing', 'here', 'problem'].map((state) => stateLabel({ state })), ['Angefragt', 'Wird einsortiert', 'Da', 'Problem']);
});

test('Anfrage zum Album: über die Kennung, sonst über Künstler und Name', () => {
  const list = [neu, { ...neu, id: 'b', title: 'Alt (Deluxe)' }, { ...neu, id: 'c', kind: 'artist', title: 'Band', artist: '' }];
  assert.equal(requestFor(list, { id: 'b' }).id, 'b');
  assert.equal(requestFor(list, { artist: 'Band', title: 'Alt' }).id, 'b');
  assert.equal(requestFor(list, { artist: 'Andere', title: 'Neu' }), null);
  assert.equal(requestFor(list, { id: 'x' }), null);
});

test('Meldung: einzeln mit Weg zum Album, mehrere zusammen zu den Anfragen, Gesehenes gar nicht', () => {
  assert.deepEqual(arrived([neu, { ...neu, seen: true }, { ...neu, state: 'importing' }]), [neu]);
  assert.deepEqual(arrivalNotice([neu]), { text: '„Neu“ von Band ist jetzt da.', view: { type: 'album', id: 'j1', name: 'Neu' } });
  assert.equal(arrivalNotice([{ ...neu, kind: 'artist', title: 'Band' }]).text, 'Neue Musik von Band ist jetzt da.');
  assert.deepEqual(arrivalNotice([neu, neu]), { text: '2 Anfragen von dir sind jetzt da.', view: null });
  assert.equal(arrivalNotice([]), null);
});

test('Hinweise: nacheinander, und erst gesehen, wenn sie wirklich stehen', () => {
  let visible = false;
  const shown = [];
  const timers = [];
  const notices = createNotices({ visible: () => visible, show: (one) => shown.push(one.text), ms: 10, later: (run) => timers.push(run) });
  let seen = 0;
  notices.add({ text: 'eins', shown: () => (seen += 1) });
  notices.add({ text: 'zwei' });
  assert.deepEqual([shown.length, seen], [0, 0]);
  visible = true;
  notices.wake();
  notices.wake();
  assert.deepEqual([shown, seen], [['eins'], 1]);
  timers.shift()();
  assert.deepEqual(shown, ['eins', 'zwei']);
});

test('Video: zum gewünschten Titel, sonst zum ersten Titel des Albums mit Video, ohne Titelliste zum Albumnamen', async () => {
  const asked = [];
  const api = (tracks, has) => async (route) => {
    const query = new URL(route, 'http://x').searchParams;
    if (route.startsWith('/requests/lookup')) return { tracks };
    asked.push(query.get('title'));
    return { videos: has === query.get('title') ? [{ id: 'v' }] : [] };
  };
  const tracks = [{ name: 'A', ms: 1000 }, { name: 'B', ms: 1000 }];
  assert.equal((await findStandIn(api(tracks, 'B'), { artist: 'Band', album: 'Neu' })).song, 'B');
  assert.equal((await findStandIn(api(tracks, 'Wunsch'), { artist: 'Band', title: 'Wunsch', album: 'Neu' })).song, 'Wunsch');
  assert.equal((await findStandIn(api([], 'Neu'), { artist: 'Band', album: 'Neu' })).song, 'Neu');
  assert.equal(await findStandIn(api(tracks, 'x'), { artist: 'Band', album: 'Neu' }), null);
  assert.deepEqual(asked, ['A', 'B', 'Wunsch', 'Neu', 'A', 'B']);
});
