// Musikvideos: der eingebettete Player von YouTube (IFrame Player API), so wie auf jeder Webseite. Er steckt in
// einer kleinen eigenen Seite (web/public/video.html), denn am PC läuft die App unter 127.0.0.1, und von einer
// reinen IP-Adresse aus verweigert YouTube eingebettete Videos. Diese Seite lädt die App deshalb unter
// "localhost" und steuert sie per Nachricht.
// Es gibt genau einen Player; er liegt in einer eigenen Ebene ganz oben (Popover), damit er auch über dem großen
// Player zu sehen ist, und wird von VideoLayer.jsx an die Stelle geschoben, wo das Video gerade erscheinen soll.
// Aufbau wie spotify.js: load, play, pause, seek, setVolume, stop und onState für den Player in player.jsx.

let host = null;
let frame = null;
let frameReady = null;
const listeners = new Set();

// Dieselbe App unter "localhost" statt unter einer IP-Adresse
export function frameOrigin() {
  const { protocol, hostname, port } = window.location;
  const name = /^\d+\.\d+\.\d+\.\d+$|^\[/.test(hostname) ? 'localhost' : hostname;
  return `${protocol}//${name}${port ? `:${port}` : ''}`;
}

// Die Ebene mit dem Player; VideoLayer setzt Stelle und Größe
export function videoHost() {
  if (host) return host;
  host = document.createElement('div');
  host.className = 'video-host';
  host.setAttribute('popover', 'manual');
  document.body.append(host);
  return host;
}

function ensureFrame() {
  if (frameReady) return frameReady;
  const origin = frameOrigin();
  frame = document.createElement('iframe');
  frame.className = 'video-frame';
  frame.title = 'Musikvideo';
  frame.allow = 'autoplay; encrypted-media; picture-in-picture';
  frame.src = `${origin}/video.html?${new URLSearchParams({ parent: window.location.origin })}`;
  frameReady = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
  videoHost().prepend(frame);
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || e.origin !== origin || e.data?.mx !== 'video') return;
    const event = e.data.event || {};
    if (event.ready) return;
    listeners.forEach((listener) => listener(event));
  });
  return frameReady;
}

async function send(command) {
  await ensureFrame();
  frame.contentWindow.postMessage({ mx: 'video', ...command }, frameOrigin());
}

// Ein Video laden; autoplay: gleich abspielen, sonst an der Stelle start bereitstellen
export const load = (videoId, start = 0, autoplay = true, volume = 1) => send({ cmd: 'load', videoId, start, autoplay, volume });
export const play = () => frame && send({ cmd: 'play' });
export const pause = () => frame && send({ cmd: 'pause' });
export const seek = (seconds) => frame && send({ cmd: 'seek', seconds });
export const setVolume = (value) => frame && send({ cmd: 'volume', value });
// Video beenden; der Player bleibt für das nächste bestehen
export const stop = () => frame && send({ cmd: 'stop' });

// Meldungen: { state: 'playing' | 'paused' | 'ended' | 'buffering' | 'cued' }, { time, duration }, { error }
export function onState(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
