import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWith } from './hooks.mjs';
import { MINI, createMini } from './miniReact.mjs';

// Eingabezeile des Chats (pages/Chat.jsx) mit echtem Zustand, ohne Browser: tippen, senden, Entwurf, Sendesperre
const none = (...names) => names.map((name) => `export const ${name} = () => null;`).join('\n');
const text = (id) => ({ id, type: 'text', from: 'bob', text: `Nachricht ${id}`, at: 1000 * id });
const CHAT = { messages: [text(1), text(2), text(3)], loading: false, hasMore: false };
const world = (globalThis.__chat = { handheld: false, sent: [], fail: null, chat: CHAT });
globalThis.document = { documentElement: { classList: { contains: () => false } }, activeElement: null };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const mini = createMini();
const { default: Chat } = await loadWith('pages/Chat.jsx', {
  ...MINI,
  'api.js': none('jf'),
  'Cover.jsx': none('Cover'),
  'Dialog.jsx': 'export default () => null;',
  'FriendActivity.jsx': `${none('Bars', 'NowLine')}\nexport const isLive = () => false;\nconst now = new Map();\nexport const useFriendsNow = () => now;`,
  'friendParts.jsx': none('LiveFace', 'UnreadBadge'),
  'icons.jsx': none('Icon'),
  'Recap.jsx': 'export default () => null;',
  'narrow.js': 'export const useNarrow = () => globalThis.__chat.handheld;',
  'offline.js': none('loadPlaylist'),
  'playlistArt.jsx': none('PlaylistArt'),
  'PlaylistDialogs.jsx': none('PlaylistSheet'),
  'player.jsx': `${none('toTrack', 'usePlayerValue')}\nexport const usePlayerActions = () => null;`,
  'ShareSheet.jsx': none('Avatar', 'ItemPicker', 'shareErrorText'),
  'social.js': `${none('createShare', 'loadMe', 'loadOlder', 'loadWrapped', 'markChatNoticeSeen', 'refreshLists', 'revokeShare', 'sendPlaylist', 'sendReaction', 'sendTrack')}
const chat = globalThis.__chat;
const me = { loaded: true, profile: { id: 'ich' } };
const shares = { outgoing: [], incoming: [] };
const unread = { byFriend: {} };
export const chatNoticeSeen = () => true;
export const openChat = () => () => {};
export const socialErrorText = (err) => err.message;
export const useChat = () => chat.chat;
export const useMyProfile = () => me;
export const useShares = () => shares;
export const useUnread = () => unread;
export const sendText = async (friend, text) => {
  if (chat.fail) throw chat.fail;
  chat.sent.push([friend, text]);
  return { id: 0 };
};`,
  'tint.js': none('useTint'),
  'toast.js': none('notice'),
});

const later = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  mini.settle();
};
// Öffnet den Chat mit einem Freund und gibt Griffe für das Eingabefeld zurück
function openWith(friendId) {
  const view = mini.mount(Chat, { friendId, name: friendId, onBack() {}, onProfile() {}, open() {} });
  const field = () => view.find((one) => one.type === 'textarea');
  const act = (run) => {
    run();
    mini.settle();
  };
  return {
    ...view,
    field,
    value: () => field().props.value,
    write: (value) => act(() => field().props.onChange({ target: { value } })),
    key: (event) => act(() => field().props.onKeyDown({ preventDefault() {}, nativeEvent: {}, ...event })),
    submit: () => act(() => view.find((one) => one.type === 'form').props.onSubmit({ preventDefault() {} })),
    button: (label) => view.find((one) => one.type === 'button' && one.props['aria-label'] === label),
  };
}

test('Tippen und Senden: Der Text geht ohne Rand hinaus, das Feld ist gleich leer', async () => {
  const chat = openWith('anna');
  assert.equal(chat.button('Senden').props.disabled, true);
  chat.write('  Hallo  ');
  assert.equal(chat.value(), '  Hallo  ');
  chat.submit();
  assert.equal(chat.value(), '');
  await later();
  assert.deepEqual(world.sent, [['anna', 'Hallo']]);
  chat.unmount();
});

test('Enter sendet am PC, nicht mit Umschalt, nicht mitten in einer Eingabemethode und nicht am Handy', async () => {
  world.sent.length = 0;
  const chat = openWith('bea');
  chat.write('Zeile');
  chat.key({ key: 'Enter', shiftKey: true });
  chat.key({ key: 'Enter', nativeEvent: { isComposing: true } });
  assert.equal(chat.value(), 'Zeile');
  chat.key({ key: 'Enter' });
  assert.equal(chat.value(), '');
  await later();
  assert.deepEqual(world.sent, [['bea', 'Zeile']]);
  chat.unmount();
  world.handheld = true;
  const phone = openWith('bea');
  phone.write('Neue Zeile');
  phone.key({ key: 'Enter' });
  assert.equal(phone.value(), 'Neue Zeile');
  phone.unmount();
  world.handheld = false;
});

test('Ein Entwurf bleibt beim Wechsel des Chats bei seinem Freund', () => {
  let chat = openWith('clara');
  chat.write('Noch nicht fertig');
  chat.unmount();
  chat = openWith('dora');
  assert.equal(chat.value(), '');
  chat.unmount();
  chat = openWith('clara');
  assert.equal(chat.value(), 'Noch nicht fertig');
  chat.unmount();
});

test('Der Zähler steht ab 900 Zeichen da', () => {
  const chat = openWith('emil');
  chat.write('a'.repeat(899));
  assert.ok(!chat.text().includes('/ 1000'));
  chat.write('a'.repeat(900));
  assert.ok(chat.text().includes('900 / 1000'));
  chat.unmount();
});

test('Das Feld hat am PC gleich den Fokus, am Handy nicht (sonst ginge die Tastatur auf)', () => {
  globalThis.document.activeElement = null;
  let chat = openWith('fritz');
  assert.equal(globalThis.document.activeElement?.inst, chat.field());
  chat.unmount();
  globalThis.document.activeElement = null;
  world.handheld = true;
  chat = openWith('fritz');
  assert.equal(globalThis.document.activeElement, null);
  chat.unmount();
  world.handheld = false;
});

test('Sendesperre: Wartezeit statt Senden, der Text bleibt, danach ruht der Takt', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  world.sent.length = 0;
  const chat = openWith('gina');
  world.fail = Object.assign(new Error('zu schnell'), { status: 429, retryAfter: 2 });
  chat.write('Eins');
  chat.submit();
  await later();
  world.fail = null;
  assert.ok(chat.text().includes('In 2 s geht es weiter'));
  assert.equal(chat.button('Titel oder Playlist anhängen').props.disabled, true);
  chat.write('Zwei');
  chat.submit();
  assert.equal(chat.value(), 'Zwei');
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(500);
    mini.settle();
  }
  assert.ok(!chat.text().includes('geht es weiter'));
  assert.ok(chat.text().includes('Nicht gesendet'));
  assert.equal(chat.button('Senden').props.disabled, false);
  const before = { ...mini.renders };
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(500);
    mini.settle();
  }
  assert.deepEqual(mini.renders, before, 'nach der Sperre zeichnet sich nichts mehr');
  chat.unmount();
});

test('Tippen zeichnet keine Nachricht des Verlaufs neu', () => {
  const chat = openWith('hugo');
  const before = mini.renders.Message;
  assert.ok(before > 0);
  for (const value of ['H', 'Ha', 'Hal']) chat.write(value);
  assert.equal(chat.value(), 'Hal');
  assert.equal(mini.renders.Message, before);
  chat.unmount();
});
