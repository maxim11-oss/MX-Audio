// Woher spielt ein Titel, der nicht heruntergeladen ist: Originaldatei oder von Jellyfin fürs Mobilnetz umgewandelt?
// sourceFor() antwortet sofort mit einer Adresse, wenn nichts zu klären ist (PC, WLAN, Einstellung „Original“), sonst
// mit einem Promise. Am PC ändert sich dadurch nichts.
import { useSyncExternalStore } from 'react';
import { freshStreamUrl, isNative, jf, jfRemembered, streamUrl } from '../api.js';
import { store, stored } from '../player/storage.js';
import { convertSupported, createConvertedSource } from './convertedSource.js';
import { networkKind, networkReady, pretendMobile } from './network.js';
import { MOBILE_DEFAULT, convertTo, fileFacts, mobileChoice, originalAllowed } from './quality.js';

const SETTING = 'musikapp.mobileQuality';
const CHANGED = 'app:mobile-quality';
// So lange darf die Frage nach Format und Bitrate den Start aufhalten; ohne Antwort wird umgewandelt
const FACTS_MS = 1500;

export const onPhone = () => isNative || pretendMobile();
export const mobileQuality = () => mobileChoice(stored(SETTING, MOBILE_DEFAULT));
export function setMobileQuality(value) {
  store(SETTING, mobileChoice(value));
  window.dispatchEvent(new Event(CHANGED));
}

// ── Was wir über die Datei wissen ──
const facts = new Map();
async function learn(id) {
  if (facts.has(id)) return facts.get(id);
  const read = async () => {
    const item = (await jfRemembered(`Items/${id}`).catch(() => null)) || (await jf(`Items/${id}`));
    const known = fileFacts(item);
    facts.set(id, known);
    return known;
  };
  return Promise.race([read().catch(() => null), new Promise((resolve) => setTimeout(resolve, FACTS_MS, null))]);
}

// ── Umgewandelte Ströme ──
// Jellyfin benennt die Zwischendatei nach Gerät und playSessionId und nähme sonst einen alten Lauf mit anderer Stelle
// oder Bitrate wieder: Jede Anfrage bekommt ihre eigene Kennung
const convertedUrl = (id, kbps, from) => {
  const session = globalThis.crypto.randomUUID().replaceAll('-', '');
  const url = streamUrl(id).replace('/stream?static=true', `/stream.mp3?static=false&audioCodec=mp3&audioBitRate=${kbps * 1000}&maxAudioChannels=2&audioChannels=2&enableAudioVbrEncoding=false&playSessionId=${session}`);
  return from > 0 ? `${url}&startTimeTicks=${Math.round(from * 1e7)}` : url;
};
// Musik am nativen HTTP von Capacitor vorbei: Es reicht nur ganze Antworten durch
const webFetch = (...args) => (window.CapacitorWebFetch || window.fetch)(...args);

// Deck → laufende umgewandelte Quelle
const sources = new WeakMap();
// Deck → Nummer der jüngsten Anfrage: Eine überholte Antwort darf die neue Quelle nicht wieder schließen
const turns = new WeakMap();
// Id → kbit/s, mit denen der Titel zuletzt geladen wurde (fehlt: Original), für die Anzeige
const shown = new Map();
const listeners = new Set();
function show(id, kbps) {
  if ((shown.get(id) ?? null) === kbps) return;
  if (kbps) shown.set(id, kbps);
  else shown.delete(id);
  for (const listener of listeners) listener();
}

function release(deck) {
  sources.get(deck)?.source.close();
  sources.delete(deck);
}

// track: { id, durationMs }. deck: das <audio>, das spielen soll. at: Startstelle. eager: gleich laden (Vorladen).
// fresh: neue Adresse nach einem Hänger (freshStreamUrl)
export function sourceFor(track, deck, { at = 0, eager = false, fresh = false } = {}) {
  const { id } = track;
  const turn = (turns.get(deck) || 0) + 1;
  turns.set(deck, turn);
  const original = () => {
    release(deck);
    show(id, null);
    return fresh ? freshStreamUrl(id) : streamUrl(id);
  };
  if (!onPhone() || mobileChoice(mobileQuality()) === 'original') return original();
  return networkReady().then(async () => {
    const ask = () => ({ phone: true, network: networkKind(), setting: mobileQuality() });
    if (turns.get(deck) !== turn) return new Promise(() => {});
    if (originalAllowed(ask())) return original();
    const known = await learn(id);
    // Erst jetzt entscheiden: In der Zwischenzeit kann das Netz gewechselt haben
    const kbps = convertTo({ ...ask(), facts: known });
    // Überholt: nie antworten, der neuere Aufruf setzt die Quelle
    if (turns.get(deck) !== turn) return new Promise(() => {});
    if (!kbps) return original();
    release(deck);
    show(id, kbps);
    if (!convertSupported()) return convertedUrl(id, kbps, 0);
    const source = createConvertedSource({
      deck, at, eager,
      seconds: (track.durationMs || 0) / 1000 || known?.seconds || 0,
      trim: Boolean(known?.lossless),
      urlFrom: (from) => convertedUrl(id, kbps, from),
      load: webFetch,
    });
    sources.set(deck, { id, source });
    return source.src;
  });
}

// Die umgewandelte Quelle dieses Decks, solange sie wirklich darin steckt
export function convertedIn(deck) {
  const entry = sources.get(deck);
  return entry && entry.source.src === deck.getAttribute('src') ? entry.source : null;
}
// Spielt das Deck eine heruntergeladene Kopie? (Auch umgewandelte Quellen haben eine blob:-Adresse)
export const localCopyIn = (deck) => (deck.getAttribute('src') || '').startsWith('blob:') && !convertedIn(deck);

// Lädt dieses Deck eine Originaldatei, die im jetzigen Netz umgewandelt gehört? Fertig Geladenes spielt zu Ende.
export async function mustConvert(track, deck) {
  const src = deck.getAttribute('src');
  if (!src || src.startsWith('blob:') || !onPhone() || !src.includes('static=true')) return false;
  const ranges = deck.buffered;
  const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
  if (Number.isFinite(deck.duration) && end >= deck.duration - 0.5) return false;
  const ask = { phone: true, network: networkKind(), setting: mobileQuality() };
  if (ask.network === 'none' || originalAllowed(ask)) return false;
  return Boolean(convertTo({ ...ask, facts: await learn(track.id) }));
}

// Für die Anzeige: „Fürs Mobilnetz · MP3 · 192 kbit/s“, null bei Original und Heruntergeladenem
export const mobileLine = (id) => (shown.has(id) ? `Fürs Mobilnetz · MP3 · ${shown.get(id)} kbit/s` : null);
// Spielt der Titel aus der Kopie auf dem Gerät, gilt die Angabe von früher nicht mehr
export const playsLocal = (id) => show(id, null);
const listen = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useMobileLine = (id) => useSyncExternalStore(listen, () => mobileLine(id));

const listenSetting = (listener) => {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
};
export const useMobileQuality = () => useSyncExternalStore(listenSetting, mobileQuality);
