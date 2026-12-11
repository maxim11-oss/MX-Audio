// Aufruf: node --test test/snapshot.test.js
// Abbild der Startseite: das Skript in web/index.html (zeichnet es vor dem Modul) und die Hilfen in web/src/snapshot.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { buildId, lookKey, coveredOrTyped, MAX_CHARS } from '../web/src/snapshot.js';

const page = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const inline = page.match(/<script>([\s\S]*?)<\/script>/)[1];

// Eine kleine Nachbildung von document/localStorage, genug für das Skript
function run({ store = {}, width = 1440, height = 900, ratio = 1 } = {}) {
  const timers = [];
  const appended = [];
  const make = (tag) => ({ tag, style: {}, attrs: {}, dataset: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.removed = true; } });
  const assets = [{ getAttribute: (k) => (k === 'src' ? '/assets/index-A.js' : null) }, { getAttribute: (k) => (k === 'href' ? '/assets/index-A.css' : null) }];
  const documentElement = { className: '', dataset: {} };
  const document = {
    documentElement,
    head: { appendChild: (e) => appended.push(e) },
    body: { appendChild: (e) => appended.push(e) },
    querySelectorAll: () => assets,
    createElement: make,
  };
  const localStorage = { getItem: (k) => (k in store ? store[k] : null) };
  const listeners = [];
  const context = { localStorage, document, innerWidth: width, innerHeight: height, devicePixelRatio: ratio, setTimeout: (fn, ms) => timers.push([fn, ms]), addEventListener: (...a) => listeners.push(a) };
  vm.runInNewContext(inline, context);
  return { appended, timers, listeners, documentElement };
}

const good = () => ({
  'musikapp.snap': JSON.stringify({ b: '/assets/index-A.js,/assets/index-A.css', w: 1440, h: 900, r: 1, k: '|||', c: 'touch', t: 'wald', a: ':root{--accent:#fff}' }),
  'musikapp.snap.html': '<div class="shell"></div>',
});

test('passendes Abbild wird gezeichnet: Container, Farbschema, Sicherung nach 3 s', () => {
  const r = run({ store: good() });
  const snap = r.appended.find((e) => e.id === 'mx-snap');
  assert.ok(snap);
  assert.equal(snap.innerHTML, '<div class="shell"></div>');
  assert.equal(snap.inert, true);
  assert.equal(snap.attrs['aria-hidden'], 'true');
  assert.match(snap.style.cssText, /pointer-events:none/);
  assert.equal(r.documentElement.className, 'touch');
  assert.equal(r.documentElement.dataset.theme, 'wald');
  assert.ok(r.appended.some((e) => e.id === 'mx-accent'));
  assert.ok(r.timers.some(([, ms]) => ms === 3000));
  r.timers.find(([, ms]) => ms === 3000)[0]();
  assert.equal(snap.removed, true);
});

test('kein Abbild bei anderem Build, anderer Breite, höherem Fenster, Farbschema oder Reiter', () => {
  const none = (opts) => assert.equal(run(opts).appended.length, 0);
  none({ store: {} });
  none({ store: { ...good(), 'musikapp.snap': JSON.stringify({ ...JSON.parse(good()['musikapp.snap']), b: 'alt' }) } });
  none({ store: good(), width: 1441 });
  none({ store: good(), height: 901 });
  none({ store: good(), ratio: 2 });
  none({ store: { ...good(), 'musikapp.theme': 'wald' } });
  none({ store: { ...good(), 'musikapp.tab': 'stats' } });
  none({ store: { ...good(), 'musikapp.snap': '{kaputt' } });
  // kleineres Fenster und gemerkte Startseite genügen
  assert.equal(run({ store: { ...good(), 'musikapp.tab': 'discover' }, height: 700 }).appended.length > 0, true);
});

test('Kennung und Look-Schlüssel stimmen mit dem Skript in index.html überein', () => {
  const doc = { querySelectorAll: () => [{ getAttribute: (k) => (k === 'src' ? '/assets/index-A.js' : null) }, { getAttribute: (k) => (k === 'href' ? '/assets/index-A.css' : null) }] };
  assert.equal(buildId(doc), '/assets/index-A.js,/assets/index-A.css');
  const store = { 'musikapp.theme': 'wald', 'musikapp.accent': '#ff6fae', 'musikapp.sidebar': 'hidden' };
  const storage = { getItem: (k) => (k in store ? store[k] : null) };
  assert.equal(lookKey(storage), 'wald|#ff6fae||hidden');
  // dasselbe Rezept im Skript: leere Werte werden zu leeren Teilen
  const withStore = run({ store: { ...good(), 'musikapp.snap': JSON.stringify({ ...JSON.parse(good()['musikapp.snap']), k: lookKey(storage) }), ...store } });
  assert.equal(withStore.appended.length > 0, true);
});

test('Überlagerndes oder Eingegebenes verhindert das Abbild', () => {
  const base = { activeElement: null, documentElement: { classList: { contains: () => false } }, body: { children: [] }, querySelector: () => null, querySelectorAll: () => [] };
  assert.equal(coveredOrTyped(base), false);
  assert.equal(coveredOrTyped({ ...base, querySelector: () => ({}) }), true);
  assert.equal(coveredOrTyped({ ...base, documentElement: { classList: { contains: (c) => c === 'np-open' } } }), true);
  assert.equal(coveredOrTyped({ ...base, activeElement: { tagName: 'INPUT' } }), true);
  assert.equal(coveredOrTyped({ ...base, querySelectorAll: () => [{ type: 'search', value: 'abc' }] }), true);
  assert.equal(coveredOrTyped({ ...base, querySelectorAll: () => [{ type: 'search', value: '' }] }), false);
  // Schieberegler der Player-Leiste (Lautstärke, Stelle) haben immer einen Wert: Sie verhindern das Abbild nicht
  assert.equal(coveredOrTyped({ ...base, querySelectorAll: () => [{ tagName: 'INPUT', type: 'range', value: '0.8' }, { tagName: 'INPUT', type: 'range', value: '42' }] }), false);
  assert.equal(coveredOrTyped({ ...base, querySelectorAll: () => [{ tagName: 'TEXTAREA', type: 'textarea', value: 'Hallo' }] }), true);
  const portal = { id: '', tagName: 'DIV', classList: { contains: () => false } };
  assert.equal(coveredOrTyped({ ...base, body: { children: [portal] } }), true);
});

test('Größengrenze liegt unter 300 KB', () => {
  assert.ok(MAX_CHARS <= 300000);
});
