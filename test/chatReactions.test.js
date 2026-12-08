import { test } from 'node:test';
import assert from 'node:assert/strict';

// reactionsOf steht in pages/Chat.jsx (JSX): hier dieselbe Regel über einen schlanken Import des Moduls ist nicht
// möglich, darum wird die Funktion aus dem Quelltext gelesen und geprüft
import fs from 'node:fs';
const source = fs.readFileSync(new URL('../web/src/pages/Chat.jsx', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('export function reactionsOf'), source.indexOf('const time = '));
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
