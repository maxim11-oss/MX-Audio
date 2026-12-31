import { test } from 'node:test';
import assert from 'node:assert/strict';

// reactionsOf steht in pages/Chat.jsx (JSX): hier dieselbe Regel über einen schlanken Import des Moduls ist nicht
// möglich, darum wird die Funktion aus dem Quelltext gelesen und geprüft
import fs from 'node:fs';
import { arrivals, createOutbox } from '../web/src/chatOutbox.js';
import { dayLabel, sameGroup } from '../web/src/pages/chatTime.js';
const source = fs.readFileSync(new URL('../web/src/pages/Chat.jsx', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('export function reactionsOf'), source.indexOf('export default function Chat'));
const reactionsOf = new Function(`${body.replace('export ', '')}; return reactionsOf;`)();

test('Reaktionen: je Person die letzte, leeres Zeichen nimmt zurück', () => {
  const list = [
    { id: 1, type: 'text', from: 'a' },
    { id: 2, type: 'reaction', from: 'b', target: 1, emoji: '❤️' },
    { id: 3, type: 'reaction', from: 'a', target: 1, emoji: '🔥' },
    { id: 4, type: 'reaction', from: 'b', target: 1, emoji: '😂' },
    { id: 5, type: 'reaction', from: 'a', target: 1, emoji: '' },
    { id: 6, type: 'reaction', from: 'a', target: 9, emoji: '👍' },
    { id: 7, type: 'reaction', from: 'a', target: 9, emoji: '' },
  ];
  const out = reactionsOf(list);
  assert.deepEqual(out.get(1), [{ from: 'b', emoji: '😂' }]);
  assert.equal(out.has(9), false, 'ganz zurückgenommen: kein Eintrag');
});

// ── Postausgang (chatOutbox.js) ──
const texts = (list) => list.map((e) => `${e.text}:${e.state}`);
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('Postausgang: Text steht sofort da, geht der Reihe nach raus und verschwindet nach der Antwort', async () => {
  const calls = [];
  const box = createOutbox((friend, text) => new Promise((resolve) => calls.push({ friend, text, resolve })));
  const done = box.add('a:bob', 'bob', 'eins');
  box.add('a:bob', 'bob', 'zwei');
  assert.deepEqual(texts(box.get('a:bob')), ['eins:sending', 'zwei:sending']);
  assert.deepEqual(calls.map((c) => c.text), ['eins'], 'nie zwei gleichzeitig');
  calls[0].resolve();
  await tick();
  assert.deepEqual(calls.map((c) => c.text), ['eins', 'zwei']);
  assert.deepEqual(texts(box.get('a:bob')), ['zwei:sending']);
  calls[1].resolve();
  await done;
  assert.deepEqual(box.get('a:bob'), []);
  assert.equal(box.get('a:bob'), box.get('b:bob'), 'leer ist immer dieselbe Liste (useSyncExternalStore)');
});

test('Postausgang: Nach einem Fehler warten alle, „Erneut senden“ hält die Reihenfolge, Verwerfen räumt auf', async () => {
  let broken = true;
  const sent = [];
  const box = createOutbox(async (friend, text) => {
    await tick();
    if (broken) throw new Error('weg');
    sent.push(text);
  });
  const first = box.add('k', 'bob', 'eins');
  box.add('k', 'bob', 'zwei');
  await first;
  assert.deepEqual(texts(box.get('k')), ['eins:failed', 'zwei:failed']);
  assert.equal(box.get('k')[0].error.message, 'weg');
  broken = false;
  await box.retry('k', 'bob');
  assert.deepEqual(sent, ['eins', 'zwei']);
  assert.deepEqual(box.get('k'), []);
  broken = true;
  await box.add('k', 'bob', 'drei');
  box.drop('k');
  assert.deepEqual(box.get('k'), []);
});

test('Postausgang: Kommt die eigene Nachricht über den Verlauf zuerst an, wird sie erkannt (und nur sie)', () => {
  const entries = [{ id: 'neu-1', text: 'ja', after: 5 }, { id: 'neu-2', text: 'ja', after: 5 }, { id: 'neu-3', text: 'nein', after: 5 }];
  const messages = [
    { id: 4, from: 'ich', type: 'text', text: 'ja' },
    { id: 6, from: 'bob', type: 'text', text: 'ja' },
    { id: 7, from: 'ich', type: 'text', text: 'ja' },
    { id: 8, from: 'ich', type: 'text', text: 'ja' },
    { id: 9, from: 'ich', type: 'text', text: 'nein', wrapped: true },
  ];
  assert.deepEqual([...arrivals(entries, messages, 'bob')], [[7, 'neu-1'], [8, 'neu-2']]);
});

test('Postausgang: Doch angekommen (nur die Antwort ging verloren) wird nicht noch einmal gesendet', async () => {
  const sent = [];
  const box = createOutbox(async (friend, text) => {
    sent.push(text);
    throw new Error('Antwort verloren');
  });
  await box.add('k', 'bob', 'ja', 5);
  const ids = new Set(arrivals(box.get('k'), [{ id: 6, from: 'ich', type: 'text', text: 'ja' }], 'bob').values());
  box.arrived('k', ids);
  assert.deepEqual(box.get('k'), []);
  await box.retry('k', 'bob');
  assert.deepEqual(sent, ['ja']);
});

test('Postausgang: Zweimal derselbe Text, nur der erste kam an: Der zweite bleibt zum erneuten Senden stehen', async () => {
  let count = 0;
  const box = createOutbox(async () => {
    if (++count === 2) throw new Error('weg');
    return { id: 6 };
  });
  const first = box.add('k', 'bob', 'ja', 5);
  box.add('k', 'bob', 'ja', 5);
  await first;
  const ids = new Set(arrivals(box.get('k'), [{ id: 6, from: 'ich', type: 'text', text: 'ja' }], 'bob').values());
  box.arrived('k', ids);
  assert.deepEqual(texts(box.get('k')), ['ja:failed']);
});

test('Chat-Zeiten: Tage beim Namen, Gruppen nur innerhalb von fünf Minuten und eines Tages', () => {
  const now = new Date(2026, 11, 21, 12).getTime(); // Montag
  const at = (...parts) => new Date(...parts).getTime();
  assert.equal(dayLabel(at(2026, 11, 21, 0, 1), now), 'Heute');
  assert.equal(dayLabel(at(2026, 11, 20, 23, 59), now), 'Gestern');
  assert.equal(dayLabel(at(2026, 11, 18, 9), now), 'Freitag');
  assert.equal(dayLabel(at(2026, 11, 15, 0, 1), now), 'Dienstag');
  assert.equal(dayLabel(at(2026, 11, 14, 9), now), '14. Dezember');
  assert.equal(dayLabel(at(2025, 11, 30, 9), now), '30. Dezember 2025');
  const m = (from, time) => ({ from, at: time });
  const t = at(2026, 11, 21, 23, 58);
  assert.equal(sameGroup(m('a', t), m('a', t + 60_000)), true);
  assert.equal(sameGroup(m('a', t), m('b', t + 60_000)), false);
  assert.equal(sameGroup(m('a', t), m('a', t + 3 * 60_000)), false, 'Mitternacht dazwischen');
  assert.equal(sameGroup(m('a', t - 6 * 60_000), m('a', t)), false);
  assert.equal(sameGroup(undefined, m('a', t)), false);
});
