import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import express from 'express';
import { listenOnFreePort } from '../server/index.js';

const occupy = () =>
  new Promise((resolve, reject) => {
    const blocker = net.createServer();
    blocker.once('error', reject);
    blocker.listen(0, '127.0.0.1', () => resolve(blocker));
  });

test('belegter Port: der Server weicht auf einen freien aus, statt abzustürzen', async (t) => {
  const blocker = await occupy();
  t.after(() => new Promise((resolve) => blocker.close(resolve)));
  const busy = blocker.address().port;
  const { port, server } = await listenOnFreePort(express(), busy);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.ok(port > 0);
  assert.notEqual(port, busy);
});

test('bei Port 0 vergibt das System einen freien Port', async (t) => {
  const { port, server } = await listenOnFreePort(express(), 0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.ok(port > 0);
  assert.equal(port, server.address().port);
});

// Nachgestellte App: lauscht nicht wirklich, meldet für belegte Ports den angegebenen Fehler
const fakeApp = (busy, code) => {
  const tried = [];
  return {
    tried,
    listen(port, _host, done) {
      tried.push(port);
      const error = busy.includes(port) ? Object.assign(new Error(code), { code }) : undefined;
      queueMicrotask(() => done(error));
      return { address: () => ({ port: port || 50000 }) };
    },
  };
};

test('freier Port: der Server nimmt den gewünschten', async () => {
  const app = fakeApp([], 'EADDRINUSE');
  assert.equal((await listenOnFreePort(app, 4310)).port, 4310);
  assert.deepEqual(app.tried, [4310]);
});

test('Ausweichport ist jedes Mal derselbe, und die Fernbedienung (4311) bleibt frei', async () => {
  const ports = [4310, 4312, 4313, 4314, 0];
  for (const code of ['EADDRINUSE', 'EACCES']) {
    for (let i = 1; i < ports.length; i++) {
      const app = fakeApp(ports.slice(0, i), code);
      assert.equal((await listenOnFreePort(app, 4310)).port, ports[i] || 50000, code);
      assert.deepEqual(app.tried, ports.slice(0, i + 1), code);
    }
  }
});

test('andere Fehler beim Lauschen kommen durch', async () => {
  await assert.rejects(listenOnFreePort(fakeApp([4310], 'EMFILE'), 4310), { code: 'EMFILE' });
  await assert.rejects(listenOnFreePort(fakeApp([0], 'EADDRINUSE'), 0), { code: 'EADDRINUSE' });
});
