import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Steht hinter :has(…) ein Ziel ohne Klasse, Kennung, Attribut oder Elementnamen (.a:has(.b) > *, … > :not(.c)), rechnet
// Chromium bei fast jedem eingefügten Element die Stile der ganzen Seite neu, auch wenn .a gar nicht da ist. So war es
// vom 21. bis 22.12.2026: achtmal beim Öffnen des Players. Stattdessen eine Klasse dort setzen, wo der Zustand entsteht.
const SRC = path.join(import.meta.dirname, '..', 'web', 'src');

// Teilt an Trennern der obersten Ebene (nicht in Klammern)
function split(text, isBreak) {
  const parts = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (!depth && isBreak(c)) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}
// Der Teil ohne :not(…): Was ausgeschlossen ist, grenzt das Ziel nicht ein
function withoutNot(compound) {
  const at = compound.indexOf(':not(');
  if (at < 0) return compound;
  let depth = 0;
  for (let i = at + 4; i < compound.length; i++) {
    if (compound[i] === '(') depth++;
    if (compound[i] === ')' && !--depth) return withoutNot(compound.slice(0, at) + compound.slice(i + 1));
  }
  return compound;
}
function broadHas(css) {
  const bad = [];
  for (const [, prelude] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)) {
    if (!prelude.includes(':has(') || prelude.trim().startsWith('@')) continue;
    for (const selector of split(prelude, (c) => c === ',')) {
      const compounds = split(selector, (c) => /[\s>+~]/.test(c));
      const target = compounds.pop();
      if (!compounds.some((c) => c.includes(':has('))) continue;
      const plain = withoutNot(target).replace(/::?[\w-]+$/, '');
      if (!/[.#[]/.test(plain) && !/^[a-z]/i.test(plain)) bad.push(selector);
    }
  }
  return bad;
}

test('Prüfung erkennt :has mit allgemeinem Ziel', () => {
  assert.deepEqual(broadHas('.a:has(> .b) > :not(.c, .d), .a:has(.b) .e > * { x: y }'), ['.a:has(> .b) > :not(.c, .d)', '.a:has(.b) .e > *']);
  assert.deepEqual(broadHas('@media (x) { .a:not(:has(.b)) > ::before { x: y } }'), ['.a:not(:has(.b)) > ::before']);
  assert.deepEqual(broadHas('.a:has(.b) .c, .a:has(.b)::before, .a:has(.b) > :is(.c, .d), .a > *, .a:has(.b) li { x: y }'), []);
});

test('Kein Stylesheet der App hat :has mit allgemeinem Ziel', () => {
  const found = fs
    .readdirSync(SRC, { recursive: true })
    .filter((file) => file.endsWith('.css'))
    .flatMap((file) => broadHas(fs.readFileSync(path.join(SRC, file), 'utf8')).map((selector) => `${file}: ${selector}`));
  assert.deepEqual(found, []);
});
