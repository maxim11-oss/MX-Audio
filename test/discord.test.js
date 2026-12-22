import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import { test } from 'node:test';
import { createPresence, pipes } from '../server/discord.js';

const ID = '123456789012345678';
const packet = (op, payload) => {
  const body = Buffer.from(JSON.stringify(payload));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};
// Das nachgestellte Discord öffnet keine Sockets. Der Test bestimmt, wann die Verbindung und ihre Antwort ankommen.
const setup = (t) => {
  const paths = ['d0', 'd1', 'd2'];
  const pending = [];
  const activities = [];
  const connect = t.mock.method(net, 'createConnection', (address) => {
    const socket = new EventEmitter();
    socket.destroy = () => {
      socket.destroyed = true;
    };
    socket.write = (frame) => {
      const message = JSON.parse(frame.subarray(8));
      if (frame.readInt32LE(0) === 0) socket.hello = message.client_id;
      else if (message.cmd === 'SET_ACTIVITY') activities.push(message.args.activity?.details);
    };
    pending.push({ address, socket });
    return socket;
  });
  const accept = (address) => {
    while (pending.length) {
      const next = pending.shift();
      if (next.socket.destroyed) continue;
      if (next.address === address) {
        next.socket.emit('connect');
        assert.equal(next.socket.hello, ID);
        return next.socket;
      }
      next.socket.emit('error', new Error('Discord läuft hier nicht'));
    }
    assert.fail(`Kein Verbindungsversuch zu ${address}`);
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const presence = createPresence({ paths, retryMs: 40, readyMs: 60 });
  return { paths, presence, connect, accept, activities };
};

const ready = (socket) => socket.emit('data', packet(1, { evt: 'READY' }));

test('Discord geht zu und wieder auf: Der Titel steht danach wieder da', (t) => {
  const { paths, presence, connect, accept, activities } = setup(t);
  presence.update({ title: 'Erstes Lied', artist: 'A' });
  presence.configure({ enabled: true, clientId: ID });
  assert.equal(presence.status(), 'waiting');
  const first = accept(paths[1]);
  ready(first);
  assert.deepEqual(activities, ['Erstes Lied']);
  assert.equal(presence.status(), 'connected');

  // Auch ohne Titelwechsel muss sich die App erneut verbinden.
  const calls = connect.mock.callCount();
  first.emit('close');
  assert.equal(presence.status(), 'waiting');
  t.mock.timers.tick(39);
  assert.equal(connect.mock.callCount(), calls);
  t.mock.timers.tick(1);
  ready(accept(paths[0]));
  assert.deepEqual(activities, ['Erstes Lied', 'Erstes Lied']);
});

test('Discord nimmt beim Hochfahren an und schweigt: Die App versucht es erneut', (t) => {
  const { paths, presence, connect, accept } = setup(t);
  presence.configure({ enabled: true, clientId: ID });
  const silent = accept(paths[0]);
  t.mock.timers.tick(59);
  assert.ok(!silent.destroyed);
  t.mock.timers.tick(1);
  assert.equal(silent.destroyed, true);
  assert.equal(connect.mock.callCount(), 1);
  t.mock.timers.tick(40);
  ready(accept(paths[0]));
  assert.equal(presence.status(), 'connected');
  assert.equal(connect.mock.callCount(), 2);
});

test('schnelle Titelwechsel während der Verbindung öffnen nur eine', (t) => {
  const { paths, presence, connect, accept, activities } = setup(t);
  presence.configure({ enabled: true, clientId: ID });
  for (let i = 0; i < 5; i++) presence.update({ title: `Lied ${i}`, artist: 'A' });
  assert.equal(connect.mock.callCount(), 1);
  ready(accept(paths[2]));
  assert.deepEqual(activities, ['Lied 4']);
});

test('ausgeschaltet während des Verbindens bleibt aus', (t) => {
  const { presence, connect } = setup(t);
  presence.configure({ enabled: true, clientId: ID });
  const socket = connect.mock.calls[0].result;
  presence.configure({ enabled: false });
  assert.equal(socket.destroyed, true);
  t.mock.timers.tick(100);
  assert.equal(presence.status(), 'off');
  assert.equal(connect.mock.callCount(), 1);
});

test('unbekannte Anwendungs-ID: kein neuer Versuch, auch nicht beim nächsten Titel', (t) => {
  const { paths, presence, connect, accept } = setup(t);
  presence.configure({ enabled: true, clientId: ID });
  accept(paths[0]).emit('data', packet(2, { code: 4000 }));
  assert.equal(presence.status(), 'invalid');
  t.mock.timers.tick(100);
  assert.equal(connect.mock.callCount(), 1);
  presence.update({ title: 'Lied', artist: 'A' });
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(presence.status(), 'invalid');
});

test('Discord aus Flatpak und Snap wird gefunden', () => {
  const linux = pipes('linux', { XDG_RUNTIME_DIR: '/run/user/1000' });
  for (const file of ['discord-ipc-0', 'discord-ipc-9', 'app/com.discordapp.Discord/discord-ipc-0', 'snap.discord/discord-ipc-0']) assert.ok(linux.includes(`/run/user/1000/${file}`), file);
  assert.equal(linux[0], '/run/user/1000/discord-ipc-0');
  assert.deepEqual(pipes('win32', {}).slice(0, 2), ['\\\\?\\pipe\\discord-ipc-0', '\\\\?\\pipe\\discord-ipc-1']);
  assert.equal(pipes('win32', {}).length, 10);
});
