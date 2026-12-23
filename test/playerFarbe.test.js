// Aufruf: node --test test/playerFarbe.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (name) => readFileSync(new URL(`../web/src/konzept/${name}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Der große Player blendet --np-top und --np-glow beim Titelwechsel über. Wird ein daraus abgeleiteter Wert vererbt,
// rechnet der ganze Player eine Sekunde lang jedes Bild neu
test('Übergangsfarben des Players werden nicht vererbt', () => {
  const derived = [...css('licht.css').matchAll(/^[ \t]*(--[\w-]+)[ \t]*:([^;]+);/gm)].filter(([, , value]) => /var\(\s*--np-(top|glow)\s*[,)]/.test(value)).map(([, name]) => name);
  assert.ok(derived.length > 0, 'Keine Ableitung aus --np-top oder --np-glow gefunden');
  const blocks = new Map([...css('plus.css').matchAll(/@property\s+(--[\w-]+)\s*\{([^}]*)\}/g)].map(([, name, block]) => [name, block]));
  for (const name of new Set(['--np-top', '--np-glow', ...derived])) assert.match(blocks.get(name) || '', /inherits:\s*false/, `${name}: @property mit inherits: false fehlt`);
});
