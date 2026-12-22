import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoverInline } from '../web/src/native/coverInline.js';

// Entwurf von Qwen3-Coder, von Claude um das Zählen der Ladevorgänge und das Signal ergänzt
function counted(answer) {
  const calls = [];
  const load = (url, signal) => {
    calls.push({ url, signal });
    return answer(url, signal);
  };
  return { load, calls };
}
const ok = (url) => Promise.resolve(`data:image/jpeg;base64,${url}`);

test('Data-URL und leere Adresse gehen unverändert durch', async () => {
  const { load, calls } = counted(ok);
  const inline = createCoverInline({ load });
  assert.equal(await inline('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(await inline(''), '');
  assert.equal(await inline(null), null);
  assert.equal(calls.length, 0);
});

test('ein geladenes Cover wird nicht noch einmal geholt', async () => {
  const { load, calls } = counted(ok);
  const inline = createCoverInline({ load });
  assert.equal(await inline('https://jf/a'), 'data:image/jpeg;base64,https://jf/a');
  assert.equal(await inline('https://jf/a'), 'data:image/jpeg;base64,https://jf/a');
  assert.equal(calls.length, 1);
});

test('schneller Fehlschlag: Adresse fürs Plugin, beim nächsten Mal neu versuchen', async () => {
  const { load, calls } = counted(() => Promise.reject(new Error('404')));
  const inline = createCoverInline({ load });
  assert.equal(await inline('https://jf/a'), 'https://jf/a');
  assert.equal(await inline('https://jf/a'), 'https://jf/a');
  assert.equal(calls.length, 2);
});

test('hängende Anfrage wird nach der Zeitgrenze abgebrochen und meldet null', async () => {
  const { load, calls } = counted(
    (url, signal) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('abgebrochen'))))
  );
  const inline = createCoverInline({ load, timeoutMs: 20 });
  assert.equal(await inline('https://jf/a'), null);
  assert.equal(calls[0].signal.aborted, true);
  // Nichts gespeichert: der nächste Versuch fragt wieder an
  await inline('https://jf/a');
  assert.equal(calls.length, 2);
});

test('nur die letzten Cover bleiben im Speicher', async () => {
  const { load, calls } = counted(ok);
  const inline = createCoverInline({ load, keep: 2 });
  await inline('https://jf/1');
  await inline('https://jf/2');
  await inline('https://jf/3');
  await inline('https://jf/3');
  await inline('https://jf/2');
  assert.equal(calls.length, 3);
  await inline('https://jf/1');
  assert.equal(calls.length, 4);
});
