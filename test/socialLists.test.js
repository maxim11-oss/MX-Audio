// Aufruf: node --test test/socialLists.test.js
// Freundeslisten (web/src/social.js): Alle 30 s kommt eine Antwort; gleicher Inhalt behält sein Objekt, damit niemand neu zeichnet
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';

test('refreshLists: gleicher Inhalt, gleiches Objekt; nur die geänderte Liste ist neu', async () => {
  const answers = { friends: { friends: [{ id: 'a', name: 'A' }] }, threads: [{ friendId: 'a', unread: 0 }], shares: { incoming: [] } };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.document = { hidden: false };
  globalThis.fetch = async (url) => Response.json(answers[url.split('/').at(-1)]);
  const social = await loadWith('social.js', { 'api.js': 'export const isNative = false, reachability = () => true;' });
  const lists = () => [social.useFriends(), social.useThreads(), social.useShares()];

  await social.refreshLists();
  const first = lists();
  assert.equal(first[0].friends[0].name, 'A');
  await social.refreshLists();
  lists().forEach((list, i) => assert.equal(list, first[i]));

  answers.threads = [{ friendId: 'a', unread: 1 }];
  await social.refreshLists();
  const next = lists();
  assert.deepEqual(next.map((list, i) => list === first[i]), [true, false, true]);
  assert.equal(next[1].threads[0].unread, 1);
});
