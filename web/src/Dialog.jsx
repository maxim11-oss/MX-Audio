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
