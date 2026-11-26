import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import express from 'express';
import { listenOnFreePort } from '../server/index.js';

const occupy = () =>
  new Promise((resolve) => {
    const blocker = net.createServer();
    blocker.listen(0, '127.0.0.1', () => resolve(blocker));
  });

test('belegter Port: der Server weicht auf einen freien aus, statt abzustürzen', async () => {
  const blocker = await occupy();
  const busy = blocker.address().port;
  const { port, server } = await listenOnFreePort(express(), busy);
  server.close();
  blocker.close();
  assert.ok(port > 0);
  assert.notEqual(port, busy);
});

test('freier Port: der Server nimmt den gewünschten', async () => {
  const probe = await occupy();
  const wanted = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const { port, server } = await listenOnFreePort(express(), wanted);
  server.close();
  assert.equal(port, wanted);
});
