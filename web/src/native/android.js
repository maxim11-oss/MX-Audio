// Was die Android-App zusätzlich zur Oberfläche braucht: die Zurück-Taste des Handys und die Steuerung in
// der Benachrichtigung und auf dem Sperrbildschirm. Wird nur in der App geladen (siehe player.jsx).
import { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { MediaSession } from '@capgo/capacitor-media-session';
import { createMediaFocus, createPosition } from './mediaFocus.js';
import { COVER_RETRY, createCoverInline } from './coverInline.js';
import { autoNow, autoState, setAutoPlayer, startAuto } from './auto.js';
import { topDialog } from '../topDialog.js';
import { cancelBack, commitBack, dragBack, slideBack } from '../backMotion.js';

// Hält Prozessor und WLAN wach, solange Musik läuft (android/app/src/main/java/.../PlaybackLockPlugin.java)
const PlaybackLock = registerPlugin('PlaybackLock');
const quiet = (promise) => promise?.catch?.(() => {});

// Zurück: zuerst ein offenes Menü, dann ein offenes Fenster, dann die schwebende Warteschlange (Handy), dann eine
// Fläche, die am Tablet im Hochformat über dem Inhalt liegt (rechte Spalte, Bibliothek), dann eine Ebene zurück,
// dann wie bei Spotify Suche, Chip und Bereich zurücksetzen. Ganz oben geht die App in den Hintergrund, statt
// sich zu beenden, damit die Musik weiterläuft.
App.addListener('backButton', ({ canGoBack }) => commitBack(() => goBack(canGoBack)));
function goBack(canGoBack) {
  // Aufklappmenüs (Menu.jsx, popover="auto"). Das Popover des Musikvideos (youtube.js) ist "manual" und bleibt.
  try {
    const popover = document.querySelector('[popover="auto"]:popover-open');
    if (popover) {
      popover.hidePopover();
      return;
    }
  } catch {
    // Ohne :popover-open (alter WebView) gibt es auch keine Aufklappmenüs
  }
  const top = topDialog(document.querySelectorAll('dialog[open]'), document.activeElement);
  if (top) {
    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
    return;
  }
  // Die fest angedockte Warteschlange rechts (.queue.docked) bleibt dabei stehen; sie ist keine schwebende Fläche
  const queue = document.querySelector('.queue:not(.docked)');
  if (queue) {
    queue.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return;
  }
  // Flächen über dem Inhalt am Tablet (PlayerBar.jsx, Music.jsx): Wer eine schließt, ruft preventDefault
  if (!window.dispatchEvent(new CustomEvent('app:close-panel', { cancelable: true }))) return;
  if (canGoBack && window.history.state?.musicDepth) {
    if (!slideBack()) window.history.back();
  }
  // Ganz oben: erst die Musikseite fragen (Suche leeren, Chip zurück, zum Start), dann in den Hintergrund
  else if (window.dispatchEvent(new Event('app:back-root', { cancelable: true }))) quiet(App.minimizeApp());
}
// Zurückwischen: Die Seite folgt dem Finger (backMotion.js). Das Loslassen meldet backButton
const BackGesture = registerPlugin('BackGesture');
quiet(BackGesture.addListener('progress', ({ progress, edge }) => dragBack(progress, edge)));
quiet(BackGesture.addListener('cancel', cancelBack));

// Die Knöpfe in der Benachrichtigung rufen, was der Player oder das andere Gerät zuletzt hinterlegt hat
for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']) {
  quiet(MediaSession.setActionHandler({ action }, (details) => focus.run(action, details)));
}

// Das Plugin lädt Cover selbst mit einer nackten Anfrage (ohne Anmeldung, ohne Weiterleitung, ohne Zeitgrenze) und
// schweigt, wenn sie scheitert: Dann bleibt das alte Cover stehen. Deshalb holt die Oberfläche das Bild und reicht es
// als Data-URL weiter, die das Plugin ohne Netz entschlüsselt (coverInline.js).
const inline = createCoverInline({
  load: async (url, signal) => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  },
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let latest = 0;
async function showTrack(track, artwork) {
  const turn = ++latest;
  const text = { title: track.name || '', artist: track.mainArtist || track.artist || '', album: track.album || '' };
  const auto = { ...text, durationMs: Number.isFinite(track.durationMs) ? Math.round(track.durationMs) : 0 };
  // Erst der Text, damit er sofort umspringt; das Cover folgt, sobald es geladen ist
  quiet(MediaSession.setMetadata({ ...text, artwork: [] }));
  autoNow(auto, null);
  if (!artwork) return;
  // Im Hintergrund (Titel vom PC) bleibt eine Anfrage manchmal hängen: abbrechen und später noch einmal versuchen,
  // solange kein neuerer Titel übernommen hat
  for (let attempt = 0; ; attempt++) {
    const src = await inline(artwork);
    if (turn !== latest) return;
    if (src) {
      quiet(MediaSession.setMetadata({ ...text, artwork: [{ src, sizes: '512x512' }] }));
      autoNow(auto, src);
      return;
    }
    if (attempt >= COVER_RETRY.length) return;
    await sleep(COVER_RETRY[attempt]);
    if (turn !== latest) return;
  }
}

const freshPosition = createPosition();
// position und duration in Sekunden; remote: es läuft auf einem anderen Gerät, hier muss nichts wach bleiben
function showState({ state, playing, position, duration, remote }) {
  MediaSession.setPlaybackState({ playbackState: state }).catch(() => focus.refused());
  autoState({ playing, hasTrack: state !== 'none', position });
  if (state !== 'none' && duration > 0) quiet(MediaSession.setPositionState({ duration, position: freshPosition(position, duration), playbackRate: 1 }));
  // Pausiert mit Titel: Prozessor noch eine Weile wach halten, damit Wiedergabe in der Benachrichtigung greift
  quiet(PlaybackLock.set({ playing: Boolean(playing && !remote), hold: state === 'paused' && !remote }));
}

// Eigene Wiedergabe oder die eines anderen Geräts (mediaFocus.js)
const focus = createMediaFocus({ showTrack, showState, hidden: () => document.hidden });
export const { setActions, setTrack, setState, setRemote } = focus;
document.addEventListener('visibilitychange', () => !document.hidden && focus.reopened());

// Kopfhörer abgezogen oder Bluetooth weg: anhalten, statt über den Lautsprecher weiterzuspielen (PlaybackLockPlugin.java)
quiet(PlaybackLock.addListener('noisy', () => focus.pauseOwn()));

// Android Auto: dieselben Befehle wie die Knöpfe der Benachrichtigung, dazu Bibliothek und Sprachsuche
startAuto({ run: (action, details) => focus.run(action, details) });
export { setAutoPlayer };
