// Öffentliche Links auf der App-Seite: Welche Adresse an den Dienst geht (server/friends.js) und wie sich die Oberfläche
// mit einem älteren Dienst verhält (web/src/links.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountFriends } from '../server/friends.js';
import { loadWith } from './hooks.mjs';

async function post(server, path, body) {
  const routes = {};
  const router = Object.fromEntries(['get', 'post', 'put', 'delete'].map((method) => [method, (_, __, handler) => (routes[method] = handler)]));
  const sent = [];
  mountFriends(router, { requireJellyfin: null, base: () => server, social: { forward: async (to, options) => (sent.push([to, options.body]), { status: 201, data: {} }) } });
  const res = { set() {}, status: () => res, json() {} };
  await routes.post({ path: `/social${path}`, query: {}, body }, res);
  return sent[0];
}

test('Die App nennt dem Dienst nur eine öffentliche Adresse, nie eine aus dem Heimnetz', async () => {
  const body = { type: 'track', id: 'a', address: 'https://untergeschoben.example' };
  assert.deepEqual(await post('https://musik.example.org/', '/links', body), ['/v1/links', { type: 'track', id: 'a', address: 'https://musik.example.org' }]);
  for (const lan of ['http://192.168.1.5:8096', 'http://jellyfin.local', undefined]) assert.equal((await post(lan, '/links', body))[1].address, null);
  // Andere Routen bekommen ihren Inhalt unverändert
  assert.deepEqual(await post('https://musik.example.org', '/friends/requests', { userId: 'b' }), ['/v1/friends/requests', { userId: 'b' }]);
});

const world = (globalThis.__links = { calls: [], answer: null });
const links = await loadWith('links.js', {
  'social.js': `export const socialAct = async (path, options = {}) => {
  globalThis.__links.calls.push([options.method || 'GET', path, options.body]);
  return globalThis.__links.answer(path, options);
};`,
});
const failing = (status) => () => Promise.reject(Object.assign(new Error('x'), { status }));

test('Links gibt es nur, wenn der Dienst sie kennt', async () => {
  world.answer = failing(404);
  await links.loadLinks();
  assert.equal(links.linksSupported(), false);
  links.resetLinks();
  world.answer = failing(503);
  await links.loadLinks();
  assert.equal(links.linksSupported(), false);
  world.answer = () => ({ links: [] });
  await links.loadLinks();
  assert.equal(links.linksSupported(), true);
});

test('Anlegen schickt nur Art und Kennung; schon zurückgezogen zählt als zurückgezogen', async () => {
  world.calls = [];
  world.answer = () => ({ link: { id: 'L', url: 'u' } });
  assert.equal((await links.createLink({ type: 'album', id: 'x', name: 'Name' })).url, 'u');
  assert.deepEqual(world.calls[0], ['POST', '/links', { type: 'album', id: 'x' }]);
  world.answer = failing(404);
  await links.removeLink('L');
  world.answer = failing(503);
  await assert.rejects(links.removeLink('M'));
});
