// Zugang zu Maxims Gitea (git.mschphotos.com) für die Release-Skripte. Seit dem 12.12.2026 liegen Code und
// Download-Repo dort statt auf GitHub. Der Token kommt aus GITEA_TOKEN oder aus der Anmeldung von tea
// (~/.config/tea/config.yml, Login "gitea"); er wird nur an Gitea weitergereicht und nirgends ausgegeben.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOST = 'https://git.mschphotos.com';
const SOURCE = 'maxim/MX-Audio';
const TARGET = 'maxim/musikapp-releases';

function teaToken() {
  const file = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'tea', 'config.yml');
  if (!fs.existsSync(file)) return null;
  // Der Eintrag ist eine Liste von Logins; gesucht ist der mit name: gitea
  for (const block of fs.readFileSync(file, 'utf8').split(/\n\s*-\s+(?=name:)/)) {
    if (!/^\s*name:\s*["']?gitea["']?\s*$/m.test(block)) continue;
    const token = /^\s*token:\s*["']?([^"'\s]+)["']?\s*$/m.exec(block)?.[1];
    if (token) return token;
  }
  return null;
}

let cached;
function token() {
  cached ??= process.env.GITEA_TOKEN || teaToken();
  if (!cached) throw new Error('Kein Gitea-Zugang gefunden. Einmal "tea login add" (Name gitea) ausführen oder GITEA_TOKEN setzen.');
  return cached;
}

// Gitea lehnt beim Veröffentlichen immer wieder kurz ab: 401 trotz gültigem Token, 5xx, wenn die Datenbank gesperrt
// ist, abgerissene Uploads. Darum mehrere Versuche über gut zwei Minuten, erst danach bricht das Skript ab.
const retry = {
  delays: [2, 5, 10, 20, 40, 60].map((seconds) => seconds * 1000),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (text) => console.log(text),
};
const REFUSED = [401, 429]; // sicher nicht ausgeführt
const BROKEN = [408, 500, 502, 503, 504]; // vielleicht doch ausgeführt

async function request(url, { method = 'GET', body, raw = false } = {}) {
  const isForm = body instanceof FormData;
  const where = `${method} ${url}`;
  let res;
  try {
    res = await fetch(url.startsWith('https://') ? url : `${HOST}/api/v1${url}`, {
      method,
      headers: {
        Authorization: `token ${token()}`,
        Accept: raw ? 'application/octet-stream' : 'application/json',
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body && !isForm ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(isForm || raw ? 20 * 60_000 : 60_000),
    });
    if (res.status === 404 && method === 'GET') return null;
    if (res.ok) {
      if (raw) return Buffer.from(await res.arrayBuffer());
      return res.status === 204 ? null : await res.json();
    }
  } catch (err) {
    if (/^Kein Gitea-Zugang/.test(err.message)) throw err;
    throw Object.assign(new Error(`Gitea war nicht erreichbar bei ${where}: ${err.cause?.code || err.message}`), { again: true, unsure: true });
  }
  const text = (await res.text().catch(() => '')).slice(0, 200);
  throw Object.assign(new Error(`Gitea meldet Fehler ${res.status} bei ${where}: ${text}`), {
    status: res.status,
    again: REFUSED.includes(res.status) || BROKEN.includes(res.status),
    unsure: BROKEN.includes(res.status),
  });
}

// Führt task aus und wiederholt bei vorübergehenden Fehlern. done(err) sieht nach einem unklaren Ausgang nach, ob der
// Auftrag doch angekommen ist, und liefert dann dessen Ergebnis (sonst null): So entsteht nichts doppelt.
async function patiently(task, done = null) {
  let unsure = false;
  for (let attempt = 0; ; attempt++) {
    try {
      return (unsure && (await done?.())) || (await task());
    } catch (err) {
      unsure ||= Boolean(err.unsure);
      if (!err.again || attempt >= retry.delays.length) {
        if (err.status === 401) err.message += ' (Bleibt es dabei, ist der Token abgelaufen: "tea login add", Name gitea.)';
        throw err;
      }
      retry.log(`${err.message.split('\n')[0]}. Neuer Versuch in ${retry.delays[attempt] / 1000} s …`);
      await retry.wait(retry.delays[attempt]);
    }
  }
}

// Ruft die Gitea-API auf. GET auf etwas, das es nicht gibt, ergibt null. Neu angelegt (POST) wird nach einem unklaren
// Ausgang nicht blind noch einmal; dafür gibt es createRelease und putAsset.
async function api(url, options = {}) {
  const { method = 'GET' } = options;
  let tried = false;
  return patiently(async () => {
    try {
      return await request(url, options);
    } catch (err) {
      // Der erste Versuch hat doch gelöscht
      if (method === 'DELETE' && err.status === 404 && tried) return null;
      tried = true;
      if (method === 'POST' && err.unsure) err.again = false;
      throw err;
    }
  });
}

// Release zu einem Tag, auch als Entwurf (die Abfrage per Tag findet Entwürfe nicht in jeder Gitea-Version)
async function findRelease(repo, tag) {
  for (let page = 1; page <= 10; page++) {
    const list = await api(`/repos/${repo}/releases?draft=true&limit=50&page=${page}`);
    const found = (list || []).find((release) => release.tag_name === tag);
    if (found) return found;
    if (!list || list.length < 50) break;
  }
  // Zweiter Weg für den Fall, dass die Liste Entwürfe ausblendet
  return api(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
}

// Legt ein Release an; kam es trotz Fehlermeldung an, gilt das vorhandene
async function createRelease(repo, body) {
  return patiently(
    () => request(`/repos/${repo}/releases`, { method: 'POST', body }),
    () => findRelease(repo, body.tag_name),
  );
}

// Lädt eine Datei zum Release hoch oder ersetzt sie. Die alte bleibt abrufbar, bis die neue vollständig da ist: Die
// neue kommt unter einem Zwischennamen an, erst dann wird getauscht.
async function putAsset(repo, release, name, data, type = 'application/octet-stream') {
  const base = `/repos/${repo}/releases/${release.id}`;
  const named = async (wanted) => ((await api(base))?.assets || []).filter((asset) => asset.name === wanted);
  const remove = (asset) => api(`${base}/assets/${asset.id}`, { method: 'DELETE' });
  const spare = `neu-${name}`;
  for (const asset of await named(spare)) await remove(asset); // Rest eines abgebrochenen Laufs
  const old = await named(name);
  const target = old.length ? spare : name;

  const complete = (asset) => asset?.size === data.length;
  // Nach einem unklaren Ausgang: vollständig angekommen gilt, Halbes kommt weg
  const arrived = async () => {
    let found = null;
    for (const asset of await named(target)) {
      if (!found && complete(asset)) found = asset;
      else await remove(asset);
    }
    return found;
  };
  const asset = await patiently(async () => {
    const form = new FormData();
    form.append('attachment', new Blob([data], { type }), target);
    const added = await request(`${base}/assets?name=${encodeURIComponent(target)}`, { method: 'POST', body: form });
    if (!complete(added)) throw Object.assign(new Error(`${name} kam unvollständig an (${added?.size} von ${data.length} Byte)`), { again: true, unsure: true });
    return added;
  }, arrived);
  if (!old.length) return asset;
  for (const previous of old) await remove(previous);
  return api(`${base}/assets/${asset.id}`, { method: 'PATCH', body: { name } });
}

// Lädt eine Release-Datei, auch aus dem privaten Code-Repo. Ohne gültige Anmeldung meldet Gitea dort 404 statt 401;
// da die Datei im Release steht, ist auch das vorübergehend.
async function getAsset(asset) {
  return patiently(async () => {
    const data = await request(asset.browser_download_url, { raw: true });
    if (data && (!asset.size || data.length === asset.size)) return data;
    throw Object.assign(new Error(`${asset.name} ließ sich nicht vollständig laden`), { again: true });
  });
}

module.exports = { HOST, SOURCE, TARGET, api, findRelease, createRelease, putAsset, getAsset, token, retry };
