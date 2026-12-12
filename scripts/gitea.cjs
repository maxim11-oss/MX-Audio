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

// Ruft die Gitea-API auf. GET auf etwas, das es nicht gibt, ergibt null.
async function api(url, { method = 'GET', body, raw = false } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(url.startsWith('https://') ? url : `${HOST}/api/v1${url}`, {
    method,
    headers: {
      Authorization: `token ${token()}`,
      Accept: raw ? 'application/octet-stream' : 'application/json',
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && !isForm ? JSON.stringify(body) : body,
  });
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`Gitea meldet Fehler ${res.status} bei ${method} ${url}: ${(await res.text()).slice(0, 200)}`);
  if (raw) return Buffer.from(await res.arrayBuffer());
  return res.status === 204 ? null : res.json();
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

// Ersetzt eine Datei des Releases (gleicher Name wird vorher gelöscht)
async function putAsset(repo, release, name, data, type = 'application/octet-stream') {
  for (const asset of release.assets || []) {
    if (asset.name === name) await api(`/repos/${repo}/releases/${release.id}/assets/${asset.id}`, { method: 'DELETE' });
  }
  const form = new FormData();
  form.append('attachment', new Blob([data], { type }), name);
  return api(`/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, { method: 'POST', body: form });
}

// Lädt eine Release-Datei, auch aus dem privaten Code-Repo
async function getAsset(asset) {
  return api(asset.browser_download_url, { raw: true });
}

module.exports = { HOST, SOURCE, TARGET, api, findRelease, putAsset, getAsset, token };
