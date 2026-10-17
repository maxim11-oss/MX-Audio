import { useEffect, useId, useRef } from 'react';
import { Icon } from './icons.jsx';

// Aufklappmenü im obersten Layer des Browsers: schließt bei Klick daneben und mit Esc von selbst
export default function Menu({ label, icon = 'more', text, className = 'icon-btn', children }) {
  const id = useId();
  const button = useRef(null);
  const menu = useRef(null);

  useEffect(() => {
    const element = menu.current;
    const place = (e) => {
      if (e.newState !== 'open') return;
      const anchor = button.current.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = element;
      element.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
      element.style.top = `${anchor.bottom + height + 8 > window.innerHeight ? anchor.top - height - 4 : anchor.bottom + 4}px`;
      // Der Fokus geht auf den ersten Eintrag; Pfeiltasten wandern von dort weiter
      // (ausgeblendete Einträge wie die nur fürs Handy zählen nicht)
      [...element.querySelectorAll('[role="menuitem"]:not(:disabled)')].find((item) => item.getClientRects().length)?.focus();
    };
    element.addEventListener('toggle', place);
    return () => element.removeEventListener('toggle', place);
  }, []);

  return (
    <>
      <button ref={button} className={className} popoverTarget={id} aria-label={text ? undefined : label} title={label}>
        <Icon name={icon} size={text ? 16 : 18} />
        {text && ` ${text}`}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="menu"
        role="menu"
        onClick={() => menu.current.hidePopover()}
        onKeyDown={(e) => {
          const items = [...menu.current.querySelectorAll('[role="menuitem"]:not(:disabled)')].filter((item) => item.getClientRects().length);
          const at = items.indexOf(document.activeElement);
          const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
          if (next === undefined || !items.length) return;
          e.preventDefault();
          e.stopPropagation();
          items[(next + items.length) % items.length].focus();
        }}
      >
        {children}
      </div>
    </>
  );
}
