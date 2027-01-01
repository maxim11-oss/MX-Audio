import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Schriftgrößen und Ecken nur aus den Leitern in styles.css (DESIGN.md, Typography und Shapes). Der Rückblick hat eine
// eigene Bildsprache, die Fehlerseite braucht Rückfallwerte, back-motion.css ahmt die Ecken des Bildschirms nach.
const SRC = fileURLToPath(new URL('../web/src/', import.meta.url));
const SKIP_FILES = new Set(['stat-story.css', 'stats-recap.css', 'error-boundary.css', 'back-motion.css']);

const FONT_SIZES = new Set([
  '0.6875rem', '0.7rem', '11px', '0.72rem', '0.75rem', '12px', '0.78rem', '0.8rem', '0.8125rem', '0.82rem', '13px',
  '0.85rem', '0.86rem', '0.875rem', '0.88rem', '0.9rem', '14px', '0.92rem', '0.9375rem', '0.95rem', '15px',
  '1rem', '1.05rem', '1.0625rem', '16px', '1.1rem', '1.125rem', '1.15rem', '18px', '1.2rem', '1.25rem', '20px',
]);
const RADII = new Set(['2px', '4px', '6px', '8px', '12px', '999px']);

// [Name, Text] aller geprüften Stylesheets; in styles.css ohne den ersten :root-Block, dort stehen die Tokens
function sheets() {
  return fs.readdirSync(SRC, { recursive: true })
    .filter((file) => file.endsWith('.css') && file.split(path.sep)[0] !== 'wrapped' && !SKIP_FILES.has(path.basename(file)))
    .map((file) => {
      const text = fs.readFileSync(path.join(SRC, file), 'utf8');
      return [file, file === 'styles.css' ? text.replace(/:root\s*\{[^}]*\}/, '') : text];
    });
}

function found(pattern, bad) {
  const hits = [];
  for (const [file, text] of sheets()) {
    for (const match of text.matchAll(pattern)) if (bad(match[1])) hits.push(`${file}: ${match[0].trim()}`);
  }
  return hits;
}

test('Schriftgrößen nur aus der Leiter', () => {
  const hits = found(/font-size:\s*([0-9.]+(?:rem|px))\s*(?:!important)?\s*;/g, (value) => FONT_SIZES.has(value));
  assert.deepEqual(hits.slice(0, 20), [], `Statt fester Werte var(--fs-…) nehmen (${hits.length} Stellen)`);
});

test('Ecken nur aus der Leiter', () => {
  const hits = found(/border(?:-(?:top|bottom)-(?:left|right))?-radius:\s*([^;]+);/g, (value) => value.split(/\s+/).some((part) => RADII.has(part)));
  assert.deepEqual(hits.slice(0, 20), [], `Statt fester Werte var(--r-…) oder var(--radius) nehmen (${hits.length} Stellen)`);
});
