// Aufruf: node --test test/packageFiles.test.js
// Das fertige Programm enthält nur die Dateien aus build.files in package.json. Lädt der Server eine Datei, die dort
// fehlt, startet die App gar nicht (0.9.92: server/music.js lud web/src/sameSong.js, das nicht im Paket war).
// Hier wird von main.js aus jedem relativen import/require gefolgt und geprüft, dass jede Datei ins Paket kommt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const files = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).build.files;

// Reicht für die Muster in build.files: genaue Namen, „ordner/**/*“ und „ordner/*.endung“
function packaged(rel) {
  return files.some((pattern) => {
    if (pattern.endsWith('/**/*')) return rel.startsWith(pattern.slice(0, -4));
    if (pattern.includes('*')) {
      const [dir, ext] = pattern.split('/*');
      return path.dirname(rel) === dir && rel.endsWith(ext);
    }
    return rel === pattern;
  });
}

const IMPORT = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|^\s*import\s*)['"](\.{1,2}\/[^'"]+)['"]/gm;

function reachable(start) {
  const seen = new Set();
  const todo = [start];
  while (todo.length) {
    const rel = todo.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const source = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const [, spec] of source.matchAll(IMPORT)) {
      const target = path.relative(root, path.resolve(root, path.dirname(rel), spec)).split(path.sep).join('/');
      if (fs.existsSync(path.join(root, target))) todo.push(target);
    }
  }
  return [...seen];
}

test('alles, was main.js und preload.cjs laden, kommt ins Paket', () => {
  const missing = [...reachable('main.js'), ...reachable('preload.cjs')].filter((rel) => !packaged(rel));
  assert.deepEqual(missing, []);
});

test('der Test erkennt eine fehlende Datei', () => {
  assert.equal(packaged('web/src/sameSong.js'), true);
  assert.equal(packaged('web/src/player.jsx'), false);
  assert.equal(packaged('server/music.js'), true);
});
