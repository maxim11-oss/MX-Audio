import { useLayoutEffect, useRef } from 'react';

// Natives <dialog>: hält den Fokus im Fenster, schließt mit Esc und gibt den Fokus danach zurück
export default function Dialog({ className, label, onClose, closeOnBackdrop = false, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element.open) element.showModal();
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
