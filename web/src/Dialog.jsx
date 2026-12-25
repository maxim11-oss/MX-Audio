import { useLayoutEffect, useRef } from 'react';
import { markOpened } from './topDialog.js';
import { EASE, MS } from './motion.js';
import { rescueNotice } from './toast.js';
import { calm } from './util.js';

// Offene Sheets (Menü, Playlist-Fenster, Klasse sheet-host) als Klasse an <html>: Der große Player hält darunter seine
// Bewegung an (player-phone.css). Früher per body:has(dialog.sheet-host); das ließ beim Öffnen jedes Fensters die
// ganze Seite mehrfach neu berechnen (am Handy ein spürbares Zucken beim großen Player).
let sheets = 0;
function sheetOpened() {
  sheets += 1;
  document.documentElement.classList.add('sheet-open');
}
function sheetClosed() {
  sheets = Math.max(0, sheets - 1);
  if (!sheets) document.documentElement.classList.remove('sheet-open');
}

// Woher der Fokus beim Öffnen kam. Öffnet ein Menüeintrag das nächste Fenster, ist er beim Schließen längst entfernt:
// Dann zählt, woher sein Menü kam (der ⋮-Knopf). Der Browser allein ließe den Fokus auf <body> fallen.
const origins = new WeakMap();
function restoreFocus(element) {
  const active = document.activeElement;
  if (active && active !== document.body && !element.contains(active)) return;
  let target = origins.get(element);
  while (target && !target.isConnected) target = origins.get(target.closest('dialog'));
  if (target && target !== document.body) target.focus({ preventScroll: true });
}

// Natives <dialog>: hält den Fokus im Fenster, schließt mit Esc und gibt den Fokus danach zurück.
// focusSelf: Beim Öffnen bekommt das Fenster selbst den Fokus statt seines ersten Knopfs (sonst stand ein grüner
// Fokusring um „Zurück“, obwohl niemand die Tastatur benutzt hat). Tab führt danach normal zum ersten Knopf.
export default function Dialog({ className, label, onClose, closeOnBackdrop = false, focusSelf = false, exit, children }) {
  const ref = useRef(null);
  const pressed = useRef(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (focusSelf) element.tabIndex = -1;
    if (!element.open) {
      origins.set(element, document.activeElement);
      element.showModal();
      markOpened(element);
    }
    // showModal setzt den Fokus auf den ersten Knopf; danach zurück aufs Fenster selbst
    if (focusSelf) element.focus({ preventScroll: true });
    const sheet = element.classList.contains('sheet-host');
    if (sheet) sheetOpened();
    return () => {
      if (sheet) sheetClosed();
      // Ein Hinweis, der in diesem Fenster steht, bliebe sonst nur so lange wie das Fenster
      rescueNotice(element);
      element.close();
      restoreFocus(element);
    };
  }, []);

  // Offen lassen, bis Fläche und Abdunkelung ausgeblendet sind. Ein zweiter Tipp zählt währenddessen nicht.
  const dismiss = (after) => {
    const element = ref.current;
    if (element?.hasAttribute('data-dismissing')) return;
    const finish = () => {
      onClose();
      after?.();
    };
    if (!exit || !element || calm()) {
      finish();
      return;
    }
    const { transform, opacity } = getComputedStyle(element);
    element.dataset.dismissing = '';
    const out = element.animate(
      [
        { transform, opacity },
        { transform: exit === 'left' ? 'translateX(-100%)' : 'translateY(12px)', opacity: 0 },
      ],
      { duration: MS.base, easing: EASE.in, fill: 'forwards' },
    );
    out.finished.then(() => {
      if (element.isConnected) finish();
    }, () => {});
  };

  return (
    <dialog
      ref={ref}
      className={className}
      data-exit={exit}
      aria-label={label}
      onCancel={(e) => {
        // React reicht cancel auch an die Fenster darüber im Baum weiter: Nur das eigene zählt, sonst schlösse Esc (oder
        // Zurück am Handy) ein Blatt und das Fenster, aus dem es kam, auf einmal
        if (e.target !== ref.current) return;
        e.preventDefault();
        dismiss();
      }}
      // Neben das Fenster tippen schließt erst nach einem ganzen Tippen, das auf der Abdunkelung begann und endete.
      // Vorher schloss schon das Herunterdrücken; den Rest der Berührung bekam der Knopf darunter (Audit 15.12., Bug 3:
      // Pause-Knopf wurde grau, während das Blatt zuging)
      onPointerDown={(e) => {
        pressed.current = e.target === ref.current;
      }}
      onClick={(e) => {
        const started = pressed.current;
        pressed.current = false;
        if (closeOnBackdrop && started && e.target === ref.current) dismiss();
      }}
    >
      {typeof children === 'function' ? children(dismiss) : children}
    </dialog>
  );
}
