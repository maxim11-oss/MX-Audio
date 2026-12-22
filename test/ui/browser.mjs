// Kopfloses Chromium für die Oberflächentests, gesteuert über das DevTools-Protokoll (ohne Playwright). Jede Seite
// läuft in einem eigenen Browser-Kontext: eigener Speicher, also ein eigenes Gerät für MX Connect.
// Chromium wird gesucht unter CHROMIUM, /usr/bin/chromium, /usr/bin/chromium-browser, /usr/bin/google-chrome.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function findChromium() {
  return [process.env.CHROMIUM, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find((file) => file && fs.existsSync(file)) || null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// args: weitere Schalter für Chromium
export async function launchBrowser({ args = [] } = {}) {
  const exe = findChromium();
  if (!exe) throw new Error('Kein Chromium gefunden (CHROMIUM setzen)');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-ui-chrome-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...args, 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile) || !fs.readFileSync(portFile, 'utf8').includes('\n'); i++) {
    if (i > 1200 || child.exitCode !== null) throw new Error('Chromium startet nicht');
    await sleep(50);
  }
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let next = 1;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) listeners.forEach((listener) => listener(msg));
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = next++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  // mobile: Handy (schmal, Touch, Android-Kennung), sonst PC-Fenster
  async function newPage({ width = 1440, height = 900, mobile = false, blocked = ['*/api/videos/*', '*/api/music/lyrics*'] } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const errors = [];
    const fakes = [];
    listeners.add((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Fetch.requestPaused') {
        const { requestId, request } = msg.params;
        const hit = fakes.find(([pattern]) => pattern.test(request.url));
        if (!hit) return call('Fetch.continueRequest', { requestId }).catch(() => {});
        // Antwort der Funktion: JSON, oder { raw: true, status, body, delay } für eine Störung (Fehlercode, Verzögerung);
        // delay: null hält die Anfrage für immer fest (Server antwortet nie)
        let answer = hit[1](request.url);
        // { pass: true }: diese Anfrage doch an den echten Server weitergeben (umschaltbare Störung)
        if (answer?.pass) return call('Fetch.continueRequest', { requestId }).catch(() => {});
        if (answer?.raw) {
          if (answer.delay === null) return undefined;
          const send = () => call('Fetch.fulfillRequest', { requestId, responseCode: answer.status || 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(answer.body ?? {})).toString('base64') }).catch(() => {});
          return answer.delay ? void setTimeout(send, answer.delay) : send();
        }
        const body = Buffer.from(JSON.stringify(answer)).toString('base64');
        return call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body }).catch(() => {});
      }
      if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
    });
    await call('Runtime.enable');
    await call('Page.enable');
    // Nichts nach draußen: keine Videosuche bei YouTube, keine Songtexte von lrclib.net
    await call('Network.enable');
    await call('Network.setBlockedURLs', { urls: blocked });
    const page = {
      errors,
      // Antworten des App-Servers im Browser ersetzen: page.fake('*/api/lastfm/status*', (url) => ({ … })). Muster wie
      // bei DevTools (* passt auf alles)
      async fake(glob, reply) {
        const regex = new RegExp(`^${glob.split('*').map((part) => part.replace(/[.?+^$()[\]{}|\\]/g, '\\$&')).join('.*')}$`);
        fakes.push([regex, reply, glob]);
        await call('Fetch.enable', { patterns: fakes.map(([, , urlPattern]) => ({ urlPattern })) });
      },
      // Rohe DevTools-Anfrage (CPU drosseln, Trace, …)
      cdp: (method, params) => call(method, params),
      // Ereignis der Seite abonnieren (z. B. 'Tracing.dataCollected'); gibt die Abmeldung zurück
      on(method, handler) {
        const listener = (msg) => msg.sessionId === sessionId && msg.method === method && handler(msg.params);
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      // Alle Fakes entfernen (nächster Versuch ohne Störung)
      async unfake(glob) {
        for (let i = fakes.length - 1; i >= 0; i--) if (!glob || fakes[i][2] === glob) fakes.splice(i, 1);
        if (fakes.length) await call('Fetch.enable', { patterns: fakes.map(([, , urlPattern]) => ({ urlPattern })) });
        else await call('Fetch.disable');
      },
      // Medienmerkmale des Browsers vorgeben, z. B. page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]); [] hebt auf
      async media(features) {
        await call('Emulation.setEmulatedMedia', { features });
      },
      // Zeitzone des Browsers, z. B. 'Europe/Berlin'
      async timezone(timezoneId) {
        await call('Emulation.setTimezoneOverride', { timezoneId });
      },
      async resize(w, h, isMobile = mobile) {
        await call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: isMobile });
        await call('Emulation.setTouchEmulationEnabled', isMobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
      },
      async goto(url) {
        await call('Page.navigate', { url });
        await page.waitFor('document.readyState === "complete"', 'Seite geladen');
      },
      async reload() {
        await call('Page.reload', {});
        await sleep(300);
        await page.waitFor('document.readyState === "complete"', 'Seite neu geladen');
      },
      // Ausdruck im Browser auswerten (darf ein Promise liefern)
      async eval(expression) {
        const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description || exceptionDetails.text}\n in: ${expression.slice(0, 200)}`);
        return result.value;
      },
      // Funktion im Browser ausführen: page.run((a) => …, a)
      run(fn, ...args) {
        return page.eval(`(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`);
      },
      async waitFor(expression, what = expression, ms = 15000) {
        const end = Date.now() + ms;
        let last;
        for (;;) {
          try {
            last = await page.eval(expression);
            if (last) return last;
          } catch (err) {
            last = err.message;
          }
          if (Date.now() > end) throw new Error(`Zeitüberschreitung: ${what} (zuletzt ${JSON.stringify(last)})`);
          await sleep(100);
        }
      },
      // Mitte eines Elements (CSS-Selektor oder JS-Ausdruck, der ein Element liefert), ins Bild gescrollt
      async center(target) {
        const expr = target.startsWith('js:') ? target.slice(3) : `document.querySelector(${JSON.stringify(target)})`;
        const box = await page.waitFor(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, `Element ${target}`);
        return box;
      },
      // Echter Mausklick (setzt den Fokus wie bei einem Menschen)
      async click(target) {
        const { x, y } = await page.center(target);
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      },
      async dblclick(target) {
        const { x, y } = await page.center(target);
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      },
      // Maus über ein Element halten (:hover); down/up halten die Taste gedrückt (:active)
      async hover(target) {
        const { x, y } = await page.center(target);
        await page.hoverAt(x, y);
      },
      async hoverAt(x, y) {
        page.lastX = x;
        page.lastY = y;
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      },
      async mouseDown() {
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: page.lastX ?? 0, y: page.lastY ?? 0, button: 'left', clickCount: 1 });
      },
      // Losgelassen wird weit weg vom gedrückten Element: Es gibt keinen Klick, nur der Zustand :active war zu sehen
      async mouseUp() {
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1, y: 1, button: 'left', clickCount: 1 });
      },
      async tap(target) {
        const { x, y } = await page.center(target);
        await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      },
      async press(key) {
        const keys = { Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' }, Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' }, Escape: { key: 'Escape', code: 'Escape', keyCode: 27 }, Shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 } };
        const k = keys[key];
        await call('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, text: k.text });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode });
      },
      async type(text) {
        await call('Input.insertText', { text });
      },
      async screenshot(file) {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      async close() {
        await send('Target.closeTarget', { targetId }).catch(() => {});
        await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
      },
    };
    await page.resize(width, height, mobile);
    if (mobile) await call('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
    return page;
  }

  return {
    newPage,
    async close() {
      try {
        ws.close();
      } catch {
        // schon zu
      }
      // Erst wenn Chromium wirklich beendet ist, lässt sich sein Ordner löschen (sonst ENOTEMPTY, und der Testlauf hing)
      const gone = child.exitCode !== null ? null : new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([gone, sleep(5000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await sleep(200);
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
