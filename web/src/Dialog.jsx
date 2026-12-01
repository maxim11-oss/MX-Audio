import { useLayoutEffect, useRef } from 'react';

// Natives <dialog>: hält den Fokus im Fenster, schließt mit Esc und gibt den Fokus danach zurück.
// focusSelf: Beim Öffnen bekommt das Fenster selbst den Fokus statt seines ersten Knopfs (sonst stand ein grüner
// Fokusring um „Zurück“, obwohl niemand die Tastatur benutzt hat). Tab führt danach normal zum ersten Knopf.
export default function Dialog({ className, label, onClose, closeOnBackdrop = false, focusSelf = false, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (focusSelf) element.tabIndex = -1;
    if (!element.open) element.showModal();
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
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === ref.current) onClose();
      }}
    >
      {children}
    </dialog>
  );
}
