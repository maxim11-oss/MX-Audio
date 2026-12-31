import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= { location: { search: '' }, addEventListener() {} };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { forgetExtras, storyExtras } = await import('../web/src/wrapped/special.js');

const answer = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });

test('Langsame Antwort: Die vom Einstieg springt ein, nach dem Abmelden nicht mehr', async (t) => {
  const before = globalThis.fetch;
  t.after(() => { globalThis.fetch = before; });
  let reply = async () => answer({ range: 'year', server: { seconds: 5 } });
  globalThis.fetch = (...args) => reply(...args);
  assert.equal((await storyExtras('year')).server.seconds, 5);
  // Hängendes Netz
  let release;
  reply = () => new Promise((resolve) => { release = () => resolve(answer({ range: 'year', server: { seconds: 6 } })); });
  assert.equal((await storyExtras('year')).server.seconds, 5);
  // Eine Antwort von vor dem Abmelden darf danach nicht wieder auftauchen
  forgetExtras();
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  reply = async () => new Response('{}', { status: 404 });
  assert.deepEqual(await storyExtras('year'), {});
  // Ein älterer Dienst antwortet mit einem anderen Zeitraum
  reply = async () => answer({ range: '30', server: { seconds: 7 } });
  assert.deepEqual(await storyExtras('year'), {});
});
