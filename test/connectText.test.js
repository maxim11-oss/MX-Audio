// Anmeldung: Adressen zum Ausprobieren und verständliche Meldungen (web/src/connectText.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { addressesToTry, cleanAddress, connectTrouble, wrongPlace } from '../web/src/connectText.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const down = (reason) => fail(502, `Jellyfin ist unter http://x:9 nicht erreichbar (${reason}).`);

test('Aus dem Browser kopierte Adresse: alles ab /web fällt weg, ein Unterordner bleibt', () => {
  assert.equal(cleanAddress(' http://pc:8096/web/index.html#!/home '), 'http://pc:8096');
  assert.equal(cleanAddress('https://musik.example.de/jellyfin/web/'), 'https://musik.example.de/jellyfin');
  assert.equal(cleanAddress('https://musik.example.de/jellyfin/'), 'https://musik.example.de/jellyfin');
});

test('Ohne brauchbare Adresse gibt es nichts auszuprobieren', () => {
  for (const text of ['', '   ', 'http://', 'mein server', 'http://http://pc', null]) assert.deepEqual(addressesToTry(text), [], String(text));
});

test('Im Heimnetz wird der fehlende Port 8096 ergänzt', () => {
  assert.deepEqual(addressesToTry('192.168.1.50'), ['http://192.168.1.50:8096', 'http://192.168.1.50']);
  assert.deepEqual(addressesToTry('jellyfin.fritz.box'), ['http://jellyfin.fritz.box:8096', 'http://jellyfin.fritz.box']);
  assert.deepEqual(addressesToTry('pc/jellyfin'), ['http://pc:8096/jellyfin', 'http://pc/jellyfin']);
  assert.deepEqual(addressesToTry('192.168.1.50:8920'), ['http://192.168.1.50:8920']);
});

test('Im Internet nur https; mit http(s):// davor gilt genau das Eingegebene', () => {
  assert.deepEqual(addressesToTry('musik.example.de'), ['https://musik.example.de']);
  assert.deepEqual(addressesToTry('http://192.168.1.50'), ['http://192.168.1.50']);
  assert.deepEqual(addressesToTry('HTTPS://musik.example.de'), ['https://musik.example.de']);
});

test('Ohne http:// davor gehen Name und Passwort nie unverschlüsselt ins Internet', () => {
  for (const text of ['musik.example.de', 'musik.example.de:8096', 'musik.example.de/jellyfin', '93.184.216.34', '93.184.216.34:8096', '[2606:2800:220:1::1]:8096', 'fritz.box.example.de', '100.128.0.1']) assert.deepEqual(addressesToTry(text), [`https://${text}`], text);
  assert.deepEqual(addressesToTry('http://musik.example.de'), ['http://musik.example.de']);
  assert.match(connectTrouble(down('fetch failed'), 'https://musik.example.de').hint, /tipp http:\/\/ davor.*unverschlüsselt/);
  assert.doesNotMatch(connectTrouble(down('fetch failed'), 'http://pc:8096').hint, /unverschlüsselt/);
});

test('Heimnetz und VPN gehen weiter ohne https', () => {
  for (const host of ['localhost', 'nas', '10.0.0.5', '172.16.0.5', '192.168.1.50', '100.64.0.5', 'nas.local', 'nas.lan', 'nas.home', 'nas.internal', 'nas.intranet', 'nas.localdomain', 'nas.home.arpa', 'nas.fritz.box', '[fd00::5]']) assert.deepEqual(addressesToTry(host), [`http://${host}:8096`, `http://${host}`], host);
});

test('Hat Jellyfin geantwortet, wird keine zweite Adresse probiert', () => {
  assert.equal(wrongPlace(fail(401, 'Benutzername oder Passwort stimmen nicht.')), false);
  assert.equal(wrongPlace(fail(502, 'Jellyfin meldet Fehler 503.')), false);
  assert.equal(wrongPlace(fail(502, 'Jellyfin meldet Fehler 404.')), true);
  assert.equal(wrongPlace(down('fetch failed')), true);
});

test('Jeder Fehler nennt das Feld, das zu ändern ist', () => {
  assert.equal(connectTrouble(fail(401, 'x')).field, 'password');
  assert.equal(connectTrouble(fail(502, 'Jellyfin meldet Fehler 403.')).field, 'username');
  assert.equal(connectTrouble(fail(502, 'Jellyfin meldet Fehler 503.')).field, null);
  const other = connectTrouble(fail(502, 'Jellyfin meldet Fehler 404.'), 'http://pc:80');
  assert.equal(other.field, 'server');
  assert.equal(other.text, 'Unter pc:80 läuft kein Jellyfin.');
});

test('Server aus: verständlicher Satz ohne „fetch failed“, hilfreiche Gründe bleiben', () => {
  const plain = connectTrouble(down('fetch failed'), 'http://x:9');
  assert.equal(plain.text, 'Der Server unter x:9 antwortet nicht.');
  assert.doesNotMatch(plain.hint, /fetch|Grund/);
  assert.match(connectTrouble(down('keine Antwort nach 10 s'), 'http://x:9').hint, /Grund: keine Antwort nach 10 s/);
});
