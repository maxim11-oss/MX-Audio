// Tastenkürzel im Programmfenster
import { useEffect } from 'react';
import { steer, steered } from '../devices.js';
import { runUndo } from '../toast.js';
import { roundVolume } from './audioConfig.js';
import { isNavKey, ownsNavKey } from './keyGuard.js';

export function useKeyboard(R, p) {
  const { positionRef } = R;
  const { track, toggle, seek, next, previous, toggleMute, toggleFavorite, setVolume } = p;
  // Tastatur: Leertaste Pause, Pfeile spulen, Strg+Pfeile regeln die Lautstärke, N/P Titel, M stumm, F Favorit – außer beim Tippen
  useEffect(() => {
    // Nur wo man tippt oder ein Menü mit der Tastatur bedient, gehören die Tasten dem Feld. Regler, Schalter und
    // Kästchen zählen nicht dazu: Nach dem Ziehen am Lautstärkeregler soll die Leertaste trotzdem pausieren.
    // Schalter, Kästchen und Radios mit Tastaturfokus: die Leertaste gehört ihnen (umlegen), nicht Play/Pause.
    // Nach einem Mausklick (kein :focus-visible) bleibt sie Play/Pause.
    const TOGGLES = 'input[type="checkbox"], input[type="radio"], [role="switch"], [role="checkbox"], [role="radio"]';
    const toggles = (el) => Boolean(el?.matches?.(TOGGLES) && el.matches(':focus-visible'));
    const TYPING = 'input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"], [type="submit"]), textarea, select, [contenteditable], [role="menu"], dialog.palette';
    const onKey = (e) => {
      const typing = e.target.closest?.(TYPING);
      // Strg+Pfeil hoch/runter regelt die Lautstärke; die Pfeile allein blättern weiter durch die Seite
      if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (typing) return;
        const step = e.key === 'ArrowUp' ? 0.05 : -0.05;
        setVolume((v) => roundVolume(v + step));
        e.preventDefault();
        return;
      }
      // Strg+Z macht die Aktion eines stehenden „Rückgängig“-Hinweises rückgängig (sonst bleibt die Taste unberührt)
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing && runUndo()) {
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing) return;
      // Regler, Reiter, Auswahlgruppen, Menüs und der Seitenleisten-Griff brauchen Pfeile, Pos1 und Ende für sich
      if (isNavKey(e.key) && ownsNavKey(e.target, e.key)) return;
      // Leertaste ist immer Play/Pause (Maxims Wunsch vom 30.11.2026), auch wenn ein Knopf oder Link den Fokus hat:
      // Nach jedem Klick stünde der Fokus dort, und die Leertaste drückte sonst diesen Knopf erneut. Knöpfe gehen
      // mit der Tastatur weiter über Enter. Gedrückt halten löst nur einmal aus und scrollt die Seite nicht.
      // Zeigt die Leiste ein anderes Gerät (MX Connect), gehen die Tasten dorthin
      const other = steered();
      if (e.code === 'Space') {
        if (toggles(e.target)) return;
        e.preventDefault();
        if (e.repeat) return;
        if (other?.track) steer(other.id, other.playing ? 'pause' : 'play');
        else if (track) toggle();
        return;
      }
      if (other?.track && !e.repeat) {
        const name = { n: 'next', p: 'previous' }[e.key.toLowerCase()];
        if (name) {
          steer(other.id, name);
          e.preventDefault();
          return;
        }
      }
      if (!track || e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === 'arrowright') seek(positionRef.current + 10);
      else if (key === 'arrowleft') seek(positionRef.current - 10);
      else if (key === 'n') next();
      else if (key === 'p') previous();
      else if (key === 'm') toggleMute();
      else if (key === 'f') toggleFavorite(track);
      else return;
      e.preventDefault();
    };
    // Knöpfe lösen bei der Leertaste erst beim Loslassen aus: auch das verhindern, sonst klickte der Knopf zusätzlich
    const onKeyUp = (e) => {
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.(TYPING) && !toggles(e.target)) e.preventDefault();
    };
    // In der Einfangphase, damit kein Knopf oder Element darunter die Taste vorher für sich behält
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [track, toggle, seek, next, previous, toggleMute, toggleFavorite]);
}
