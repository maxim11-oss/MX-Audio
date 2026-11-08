import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { useNarrow } from './narrow.js';
import { dragToClose, slideOut } from './swipe.js';

const visibleItems = (root) => [...root.querySelectorAll('[role="menuitem"]:not(:disabled)')].filter((item) => item.getClientRects().length);

// Pfeiltasten, Pos1 und Ende wandern durch die Einträge (ausgeblendete wie die nur fürs Handy zählen nicht)
function arrowKeys(root, e) {
  const items = visibleItems(root);
  const at = items.indexOf(document.activeElement);
  const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
  if (next === undefined || !items.length) return;
  e.preventDefault();
  e.stopPropagation();
  items[(next + items.length) % items.length].focus();
}

// Menü zu einem Element (Titel, Album, Player). Am PC ein Aufklappmenü im obersten Layer des Browsers, am Handy
// wie bei Spotify ein Bottom-Sheet. head ({ imageId, title, subtitle, round }) zeigt im Sheet oben Cover, Titel
// und Künstler des Elements, für das das Menü gilt.
export default function Menu(props) {
  return useNarrow() ? <Sheet {...props} /> : <Dropdown {...props} />;
}

const Trigger = ({ label, icon, text, className, ...rest }) => (
  <button className={className} aria-label={text ? undefined : label} title={label} {...rest}>
    <Icon name={icon} size={text ? 16 : 18} />
    {text && ` ${text}`}
  </button>
);

// Schließt bei Klick daneben und mit Esc von selbst
function Dropdown({ label, icon = 'more', text, className = 'icon-btn', children }) {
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
      visibleItems(element)[0]?.focus();
    };
    element.addEventListener('toggle', place);
    return () => element.removeEventListener('toggle', place);
  }, []);

  return (
    <>
      <Trigger ref={button} label={label} icon={icon} text={text} className={className} popoverTarget={id} />
      <div ref={menu} id={id} popover="auto" className="menu" role="menu" onClick={() => menu.current.hidePopover()} onKeyDown={(e) => arrowKeys(menu.current, e)}>
        {children}
      </div>
    </>
  );
}

function Sheet({ label, icon = 'more', text, className = 'icon-btn', head, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Trigger label={label} icon={icon} text={text} className={className} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      {open && createPortal(<SheetDialog label={label} head={head} onClose={() => setOpen(false)}>{children}</SheetDialog>, document.body)}
    </>
  );
}

// Ein React-Ereignis im Sheet gehört dem Sheet und nicht der Zeile, in der das Menü steht (Wischen, Klick, Tasten)
const own = (e) => e.stopPropagation();

function SheetDialog({ label, head, onClose, children }) {
  const sheet = useRef(null);
  const list = useRef(null);
  const [closing, setClosing] = useState(false);
  const going = useRef(false);
  // Die Geste hängt einmal am Sheet; was beim Schließen läuft, liest sie jeweils frisch aus dieser Ablage
  const leave = useRef(onClose);
  leave.current = onClose;

  // Per Knopf, Tippen daneben und Zurück-Taste: das Sheet gleitet hinaus, dann wird es entfernt
  const close = useCallback(() => {
    if (going.current) return;
    going.current = true;
    setClosing(true);
    slideOut(sheet.current, () => leave.current());
  }, []);

  // Herunterziehen schließt (nur wenn die Liste ganz oben steht, sonst scrollt sie)
  useEffect(
    () =>
      dragToClose(sheet.current, {
        target: () => sheet.current,
        enabled: () => !going.current && list.current.scrollTop <= 0,
        scroller: list.current,
        onClose: () => {
          going.current = true;
          leave.current();
        },
      }),
    []
  );

  return (
    <div style={{ display: 'contents' }} onPointerDown={own} onPointerMove={own} onPointerUp={own} onPointerCancel={own} onClick={own} onContextMenu={own} onKeyDown={own}>
      <Dialog className={closing ? 'sheet-host closing' : 'sheet-host'} label={label} onClose={close} closeOnBackdrop>
        <div className="sheet" ref={sheet}>
          <span className="sheet-grip" aria-hidden="true" />
          {head && (
            <div className="sheet-head">
              <Cover id={head.imageId} size={120} className={head.round ? 'round' : ''} />
              <span>
                <strong>{head.title}</strong>
                {head.subtitle && <small>{head.subtitle}</small>}
              </span>
            </div>
          )}
          <div
            className="sheet-list"
            ref={list}
            role="menu"
            onClick={(e) => e.target.closest('[role="menuitem"]') && close()}
            onKeyDown={(e) => arrowKeys(list.current, e)}
          >
            {children}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
