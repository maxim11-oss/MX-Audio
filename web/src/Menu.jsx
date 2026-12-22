import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { useNarrow } from './narrow.js';
import { dragToClose, slideOut } from './swipe.js';

const visibleItems = (root) => [...root.querySelectorAll('[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled), button[aria-expanded]:not(:disabled)')].filter((item) => item.getClientRects().length);

// Eine Zeile, die nur aufklappt (aria-expanded, etwa „Schlummern“), ersetzt sich durch ihre Auswahl und nimmt den Fokus
// mit: Er geht an die Stelle, an der sie stand
function refocus(root, at) {
  const items = visibleItems(root);
  if (!root.contains(document.activeElement) || document.activeElement === root) items[Math.max(0, Math.min(at, items.length - 1))]?.focus();
}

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

// Langes Drücken (Android löst dabei das contextmenu-Ereignis aus) öffnet das Menü einer Zeile oder Kachel an der
// Stelle des Fingers statt am Knopf. Am PC mit Maus bleibt es beim Knopf. Dazu merkt sich das Modul, ob der letzte
// Zeiger ein Finger war und ob er noch aufliegt: Öffnet das Menü, solange er aufliegt, schließt der Browser es beim
// Loslassen sofort wieder (Light-Dismiss), also wird dann erst nach dem Loslassen geöffnet.
let finger = false;
let down = false;
// Letztes Aufsetzen des Zeigers: Der zweite Tipp eines Doppeltipps auf ⋮ zählt nicht für das Blatt, das der erste öffnete
let lastDown = null;
const again = (first, e) => Boolean(first && e.timeStamp - first.t < 400 && Math.hypot(e.clientX - first.x, e.clientY - first.y) < 24);
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      finger = e.pointerType === 'touch' || e.pointerType === 'pen';
      down = true;
      lastDown = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    },
    { capture: true, passive: true }
  );
  const up = () => {
    down = false;
  };
  window.addEventListener('pointerup', up, { capture: true, passive: true });
  window.addEventListener('pointercancel', up, { capture: true, passive: true });
}

// Für onContextMenu von Zeilen und Kacheln: öffnet das Aufklappmenü (.menu) darin; true, wenn es eines gab.
// atPointer: das Menü geht auch mit der Maus an deren Position auf (wie bei Spotify), nicht am Knopf. Kommt das
// Ereignis von der Tastatur (Menütaste, Umschalt+F10: Position 0,0), bleibt es beim Knopf.
// Wartet ein Menü auf das Loslassen des Fingers, steht hier, wie man das abbricht (wenn aus dem Halten ein Ziehen wird)
let pending = null;
export function cancelContextMenu() {
  pending?.();
  pending = null;
}

export function openContextMenu(e, { atPointer = false } = {}) {
  // Ein Griff oder eine gehobene Kachel hat das Ereignis schon für sich beansprucht
  if (e.defaultPrevented) return false;
  const menu = e.currentTarget.querySelector('.menu');
  // Am Handy ist das Menü ein Bottom-Sheet ohne .menu: dann dessen Knopf drücken
  const sheet = menu ? null : e.currentTarget.querySelector('[data-sheet]');
  if (!menu && !sheet) return false;
  e.preventDefault();
  if (menu) {
    if (finger || (atPointer && (e.clientX || e.clientY))) menu.dataset.at = `${e.clientX},${e.clientY}`;
    else delete menu.dataset.at;
  }
  const show = () => {
    pending = null;
    if (sheet) {
      if (sheet.isConnected) sheet.click();
      return;
    }
    try {
      menu.showPopover();
    } catch {
      // Schon offen oder nicht mehr im Dokument
    }
  };
  cancelContextMenu();
  if (!finger || !down) show();
  else {
    let timer = 0;
    const off = () => {
      window.removeEventListener('pointerup', wait, true);
      window.removeEventListener('pointercancel', wait, true);
    };
    const wait = () => {
      off();
      timer = setTimeout(show, 30);
    };
    window.addEventListener('pointerup', wait, true);
    window.addEventListener('pointercancel', wait, true);
    pending = () => {
      off();
      clearTimeout(timer);
    };
  }
  return true;
}

// Menü zu einem Element (Titel, Album, Player). Am PC ein Aufklappmenü im obersten Layer des Browsers, am Handy
// wie bei Spotify ein Bottom-Sheet. head ({ imageId, title, subtitle, round }) zeigt im Sheet oben Cover, Titel
// und Künstler des Elements, für das das Menü gilt.
export default function Menu(props) {
  return useNarrow() ? <Sheet {...props} /> : <Dropdown {...props} />;
}

const Trigger = ({ label, icon, text, className, face, ...rest }) => (
  <button className={className} aria-label={text ? undefined : label} title={label} {...rest}>
    {face || <Icon name={icon} size={text ? 16 : 18} />}
    {text && ` ${text}`}
  </button>
);

// Schließt bei Klick daneben und mit Esc von selbst. Die Einträge entstehen erst beim Öffnen und verschwinden beim
// Schließen wieder: Eine Liste mit Hunderten Zeilen trägt sonst Hunderte unsichtbare Menüs mit allen Knöpfen.
function Dropdown({ label, icon = 'more', text, className = 'icon-btn', face, children }) {
  const id = useId();
  const button = useRef(null);
  const menu = useRef(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const element = menu.current;
    // Vor dem Aufklappen sofort rendern (flushSync), damit place() beim toggle die Größe messen und den Fokus
    // auf den ersten Eintrag setzen kann
    const fill = (e) => {
      if (e.newState !== 'open') return;
      // Unsichtbar, bis place() es hingesetzt hat: Das toggle-Ereignis kommt später, bis dahin stand es bei viel Arbeit einige
      // Bilder lang an der falschen Stelle, und ein schneller Klick ging daneben
      element.style.visibility = 'hidden';
      flushSync(() => setOpen(true));
    };
    const place = (e) => {
      element.style.visibility = '';
      if (e.newState !== 'open') {
        // Öffnet es gleich wieder (Ereignisse verschmelzen), bleiben die Einträge
        if (!element.matches(':popover-open')) setOpen(false);
        return;
      }
      const { offsetWidth: width, offsetHeight: height } = element;
      // Langes Drücken: das Menü steht am Finger (leicht links oberhalb), nicht am Knopf der Zeile
      const at = element.dataset.at;
      if (at) {
        delete element.dataset.at;
        const [x, y] = at.split(',').map(Number);
        element.style.left = `${Math.max(8, Math.min(x - 16, window.innerWidth - width - 8))}px`;
        element.style.top = `${Math.max(8, Math.min(y - 16, window.innerHeight - height - 8))}px`;
        visibleItems(element)[0]?.focus({ preventScroll: true });
        return;
      }
      const anchor = button.current.getBoundingClientRect();
      element.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
      // Passt es weder unter noch über den Knopf, bleibt es im Bild (und scrollt, wenn es höher als der Bildschirm ist)
      const top = anchor.bottom + height + 8 > window.innerHeight ? anchor.top - height - 4 : anchor.bottom + 4;
      element.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
      // Der Fokus geht auf den ersten Eintrag; Pfeiltasten wandern von dort weiter
      visibleItems(element)[0]?.focus();
    };
    element.addEventListener('beforetoggle', fill);
    element.addEventListener('toggle', place);
    return () => {
      element.removeEventListener('beforetoggle', fill);
      element.removeEventListener('toggle', place);
    };
  }, []);

  // Ändert das Fenster seine Größe, stünde das Menü neben seinem Knopf oder außerhalb des Bildes
  useEffect(() => {
    if (!open) return undefined;
    const shut = () => menu.current?.hidePopover();
    window.addEventListener('resize', shut);
    return () => window.removeEventListener('resize', shut);
  }, [open]);

  // Ein Eintrag schließt das Menü; eine Zeile, die nur aufklappt (aria-expanded, etwa „Schlummern“), lässt es offen.
  // Wird es dabei höher als der Platz darunter, rückt es nach oben.
  const choose = (e) => {
    const element = menu.current;
    // Ein Häkchen (menuitemcheckbox, etwa die Spalten der Titeltabelle) schaltet nur um: Menü und Fokus bleiben
    if (e.target.closest('[role="menuitemcheckbox"]')) return undefined;
    const row = e.target.closest('[aria-expanded]');
    if (!row) return element.hidePopover();
    const at = visibleItems(element).indexOf(row);
    requestAnimationFrame(() => {
      const box = element.getBoundingClientRect();
      if (box.bottom > window.innerHeight - 8) element.style.top = `${Math.max(8, window.innerHeight - box.height - 8)}px`;
      refocus(element, at);
    });
    return undefined;
  };

  return (
    <>
      <Trigger ref={button} label={label} icon={icon} text={text} className={className} face={face} popoverTarget={id} aria-haspopup="menu" />
      {/* Zeiger-Ereignisse im Menü gehören dem Menü, nicht der Zeile darum (Wischen in swipe.js, Verschieben in
          Music.jsx): Sonst schluckt die Geste den Tipp auf einen Eintrag */}
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="menu"
        role="menu"
        aria-label={label}
        onPointerDown={own}
        onPointerMove={own}
        onPointerUp={own}
        onPointerCancel={own}
        onClick={choose}
        onKeyDown={(e) => {
          // Tab verlässt das Menü: Es geht zu, der Fokus kehrt auf den Knopf zurück und wandert von dort weiter
          if (e.key === 'Tab') menu.current.hidePopover();
          else arrowKeys(menu.current, e);
        }}
      >
        {open && children}
      </div>
    </>
  );
}

function Sheet({ label, icon = 'more', text, className = 'icon-btn', face, head, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Trigger label={label} icon={icon} text={text} className={className} face={face} aria-haspopup="dialog" data-sheet="" onClick={() => setOpen(true)} />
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
  const opener = useRef(lastDown);
  const ghost = useRef(false);

  // Ab hier ist das Blatt auf dem Weg hinaus; die Abdunkelung blendet von ihrem jetzigen Stand aus
  const start = useCallback(() => {
    going.current = true;
    const dialog = sheet.current.closest('dialog');
    dialog.style.setProperty('--sheet-dim', getComputedStyle(dialog, '::backdrop').opacity);
    setClosing(true);
  }, []);

  // Per Knopf, Tippen daneben und Zurück-Taste: das Sheet gleitet hinaus, dann wird es entfernt
  const close = useCallback(() => {
    if (going.current) return;
    start();
    slideOut(sheet.current, () => leave.current());
  }, [start]);

  // Herunterziehen schließt; in der Liste nur, wenn sie ganz oben steht (sonst scrollt sie), am Kopf immer
  useEffect(
    () =>
      dragToClose(sheet.current, {
        target: () => sheet.current,
        enabled: (e) => !going.current && (!list.current.contains(e.target) || list.current.scrollTop <= 0),
        scroller: list.current,
        onLeave: start,
        // Nach einem schnellen Wisch ist das Blatt vor der Abdunkelung draußen: erst entfernen, wenn beide fertig sind
        onClose: () => {
          const dialog = sheet.current.closest('dialog');
          const running = dialog.getAnimations({ subtree: true }).filter((a) => a.animationName === 'sheet-fade-out' || a.transitionProperty === 'transform');
          Promise.allSettled(running.map((a) => a.finished)).then(() => leave.current());
        },
      }),
    [start]
  );

  // Kein zweiter Tipp auf einen Eintrag, während das Blatt schon geht
  const guard = (e) => {
    if (going.current || (ghost.current && e.detail)) e.stopPropagation();
  };
  // Was eine aufgeklappte Zeile ersetzt, bekommt den Fokus
  const choose = (e) => {
    if (e.target.closest('[role="menuitem"]')) return close();
    const row = e.target.closest('[aria-expanded]');
    if (!row) return undefined;
    const at = visibleItems(list.current).indexOf(row);
    requestAnimationFrame(() => list.current && refocus(list.current, at));
    return undefined;
  };

  return (
    <div
      style={{ display: 'contents' }}
      onPointerDownCapture={(e) => {
        ghost.current = again(opener.current, e);
      }}
      onClickCapture={guard}
      onPointerDown={own}
      onPointerMove={own}
      onPointerUp={own}
      onPointerCancel={own}
      onClick={own}
      onContextMenu={own}
      onKeyDown={own}
    >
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
            onClick={choose}
            onKeyDown={(e) => arrowKeys(list.current, e)}
          >
            {children}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
