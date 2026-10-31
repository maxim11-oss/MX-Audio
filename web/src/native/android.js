// Was die Android-App zusätzlich zur Oberfläche braucht: die Zurück-Taste des Handys und die Steuerung in
// der Benachrichtigung und auf dem Sperrbildschirm. Wird nur in der App geladen (siehe player.jsx).
import { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { MediaSession } from '@capgo/capacitor-media-session';

// Hält Prozessor und WLAN wach, solange Musik läuft (android/app/src/main/java/.../PlaybackLockPlugin.java)
const PlaybackLock = registerPlugin('PlaybackLock');
const quiet = (promise) => promise?.catch?.(() => {});

// Zurück: zuerst ein offenes Fenster schließen, dann die Warteschlange, dann eine Ebene zurück, dann wie bei
// Spotify Suche, Chip und Bereich zurücksetzen. Ganz oben geht die App in den Hintergrund, statt sich zu
// beenden, damit die Musik weiterläuft.
App.addListener('backButton', ({ canGoBack }) => {
  const dialogs = document.querySelectorAll('dialog[open]');
  if (dialogs.length) {
    const top = dialogs[dialogs.length - 1];
    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
    return;
  }
  const queue = document.querySelector('.queue');
  if (queue) {
    queue.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return;
  }
  if (canGoBack && window.history.state?.musicDepth) window.history.back();
  // Ganz oben: erst die Musikseite fragen (Suche leeren, Chip zurück, zum Start), dann in den Hintergrund
  else if (window.dispatchEvent(new Event('app:back-root', { cancelable: true }))) quiet(App.minimizeApp());
});

// Die Knöpfe in der Benachrichtigung rufen, was der Player zuletzt hinterlegt hat
let actions = {};
for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']) {
  quiet(MediaSession.setActionHandler({ action }, (details) => actions[action]?.(details)));
}

export function setActions(next) {
  actions = next;
}

export function setTrack(track, artwork) {
  if (!track) return;
  quiet(
    MediaSession.setMetadata({
      title: track.name || '',
      artist: track.mainArtist || track.artist || '',
      album: track.album || '',
      artwork: artwork ? [{ src: artwork, sizes: '512x512' }] : [],
    })
  );
}

// position und duration in Sekunden
export function setState({ track, playing, position, duration }) {
  quiet(MediaSession.setPlaybackState({ playbackState: !track ? 'none' : playing ? 'playing' : 'paused' }));
  if (track && duration > 0) quiet(MediaSession.setPositionState({ duration, position: Math.min(Math.max(position, 0), duration), playbackRate: 1 }));
  quiet(PlaybackLock.set({ playing: Boolean(track && playing) }));
}
