import { useLayoutEffect, useRef } from 'react';
import { markOpened } from './topDialog.js';

// Natives <dialog>: hält den Fokus im Fenster, schließt mit Esc und gibt den Fokus danach zurück.
// focusSelf: Beim Öffnen bekommt das Fenster selbst den Fokus statt seines ersten Knopfs (sonst stand ein grüner
// Fokusring um „Zurück“, obwohl niemand die Tastatur benutzt hat). Tab führt danach normal zum ersten Knopf.
export default function Dialog({ className, label, onClose, closeOnBackdrop = false, focusSelf = false, children }) {
  const ref = useRef(null);
  const pressed = useRef(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (focusSelf) element.tabIndex = -1;
    if (!element.open) {
      element.showModal();
      markOpened(element);
    }
    // showModal setzt den Fokus auf den ersten Knopf; danach zurück aufs Fenster selbst
    if (focusSelf) element.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      onCancel={(e) => {
        // React reicht cancel auch an die Fenster darüber im Baum weiter: Nur das eigene zählt, sonst schlösse Esc (oder
        // Zurück am Handy) ein Blatt und das Fenster, aus dem es kam, auf einmal
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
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
        if (closeOnBackdrop && started && e.target === ref.current) onClose();
      }}
    >
      {children}
    </dialog>
  );
}
