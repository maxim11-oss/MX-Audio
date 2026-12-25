// Der Stapel geöffneter Ebenen der Musikseite (Album, Künstler, Playlist …) samt Browser-Verlauf, Scrollstellen und
// dem mitwandernden Cover. Die Reihenfolge der Hooks und Effekte ist dieselbe wie vorher in Music().
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isNative } from '../../api.js';
import { takeMusicView } from '../../musicNav.js';
import { morph } from '../../morph.js';
import { blend, blendsOpen, closeFlight, fliesOpen, openFlight, stopFlight } from '../../konzept/platte.js';
import { setLevels, stopBack } from '../../backMotion.js';
import { touchWide } from '../../tablet.js';
import { rememberSearch } from './Search.jsx';

// Das Cover im Kopf einer geöffneten Seite: Ziel und Start des mitwandernden Bildes (siehe morph.js)
const HEAD_COVER = '.detail > .cover';

// An die gemerkte Stelle scrollen. Lädt die Seite noch (sie ist dann zu kurz), folgt der Rest, sobald sie lang genug ist,
// höchstens drei Sekunden lang und nur, solange niemand selbst scrollt oder tippt.
const HANDS = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
function scrollBack(element, target) {
  element.scrollTop = target;
  if (Math.abs(element.scrollTop - target) < 2) return undefined;
  const again = () => {
    element.scrollTop = target;
    if (Math.abs(element.scrollTop - target) < 2) stop();
  };
  const watch = new ResizeObserver(again);
  const timer = setTimeout(() => stop(), 3000);
  const stop = () => {
    watch.disconnect();
    clearTimeout(timer);
    HANDS.forEach((name) => window.removeEventListener(name, stop, true));
  };
  for (const child of element.children) watch.observe(child);
  HANDS.forEach((name) => window.addEventListener(name, stop, { capture: true, passive: true }));
  return stop;
}

// Die alte Seite fest über die vorige legen, auf den Pixel dort, wo sie gerade steht: Sie wird selbst zur Fläche, die
// scrollt. Den Platz des Kopfs füllt ein Abstandhalter (::before in back-motion.css), kein Innenabstand: Klebende Leisten
// zählen ab dem Innenabstand und säßen sonst zu tief. Liefert, was sie wieder in die Seite zurücklegt
function pinPage(page, box) {
  const wrap = box.getBoundingClientRect();
  const rect = page.getBoundingClientRect();
  const top = box.scrollTop;
  const above = rect.top - wrap.top + top;
  const head = page.parentElement.querySelector(':scope > .music-head');
  const place = head?.getBoundingClientRect();
  const copy = head?.cloneNode(true);
  // Prüfpunkt im Inhalt; die Titelleiste behält ihren Stand, denn für useHeadPast ist die Seite so lange nicht im Bild
  const mark = page.querySelector('h1') || page.firstElementChild;
  const markTop = mark?.getBoundingClientRect().top;
  const pad = parseFloat(getComputedStyle(box).paddingTop) || 0;
  const bar = page.querySelector('.dd-bar.on') ? 'on' : 'off';
  // Unten reichlich Platz: Reichte er nicht bis zur Scrollstelle, stünde der Inhalt zu tief
  const style = {
    left: `${wrap.left}px`,
    top: `${wrap.top}px`,
    width: `${wrap.width}px`,
    height: `${wrap.height}px`,
    padding: `${pad}px ${wrap.right - rect.right}px ${box.clientHeight}px ${rect.left - wrap.left}px`,
    backgroundImage: getComputedStyle(box).backgroundImage,
  };
  return {
    pin: () => {
      page.dataset.bar = bar;
      Object.assign(page.style, style);
      page.style.setProperty('--back-above', `${above - pad}px`);
      if (copy) {
        copy.classList.add('back-head');
        copy.inert = true;
        Object.assign(copy.style, { top: `${place.top - wrap.top + top}px`, left: `${place.left - wrap.left}px`, width: `${place.width}px` });
        page.append(copy);
      }
      page.scrollTop = top;
      // Außenabstände, die vorher aus der Seite herausragten, zählen jetzt innen: den Unterschied ausgleichen
      const off = mark ? markTop - mark.getBoundingClientRect().top : 0;
      if (Math.abs(off) > 0.5) {
        page.style.setProperty('--back-above', `${above - pad + off}px`);
        page.scrollTop = top;
      }
    },
    free: () => {
      for (const key of Object.keys(style)) page.style[key] = '';
      page.style.transform = '';
      page.style.removeProperty('--back-above');
      // Erst wenn der Beobachter die Seite wieder sieht, sonst blitzte die Leiste auf
      setTimeout(() => page.classList.contains('back-page') || delete page.dataset.bar, 150);
      copy?.remove();
    },
    top,
  };
}

export function useBackStack({ tab, shelf, stack, setStack, setQuery, setTerm, term, root }) {
  const scrolls = useRef([]);
  const restore = useRef(null);
  const scroller = () => root.current?.closest('.page-wrap');

  // Eine Ebene tiefer: Scrollstand merken und einen Eintrag im Browser-Verlauf anlegen,
  // damit auch die Zurück-Taste von Browser und Maus eine Ebene zurückführt
  const depth = useRef(0);
  depth.current = stack.length;
  // Vor (Maustaste, Pfeil oben, Alt+Rechts): Beim Zurückgehen bleiben die verlassenen Ebenen hier liegen und
  // öffnen sich mit Vor wieder. Wer etwas Neues öffnet oder den Bereich wechselt, verwirft sie (wie im Browser).
  const stackNow = useRef(stack);
  stackNow.current = stack;
  const ahead = useRef([]);
  // Scrollstelle je Bereich, und wohin ein Wechsel aus einer geöffneten Ebene heraus führt
  const tabScroll = useRef(new Map());
  const tabTo = useRef(null);
  // from: das angeklickte Cover; es wandert in den Kopf der neuen Seite und beim Zurückgehen wieder an seinen Platz
  const origins = useRef([]);
  // Was beim Öffnen den Fokus hatte (auch Links ohne Cover): dorthin kehrt der Fokus beim Zurückgehen
  const triggers = useRef([]);
  // Per Tastatur geöffnet: die neue Ebene bekommt den Fokus auf ihre Überschrift (siehe focusHeading)
  const focusNew = useRef(false);
  const plain = useRef(false);
  // Suchbegriff je Ebene: Wer einen Treffer öffnet und zurückgeht, steht wieder in seiner Suche
  const terms = useRef([]);
  const termNow = useRef('');
  termNow.current = term;
  // Zurück mit Bewegung (Handy, backMotion.js): Solange peeking gilt, zeichnet Music.jsx schon die vorige Seite und
  // darüber die alte. Der Stapel selbst ändert sich erst in onPop; geglitten sagt dort, dass alles schon zu sehen ist.
  const [peeking, setPeeking] = useState(false);
  const pinned = useRef(null);
  const slid = useRef(false);
  const keepStill = useRef(null);
  useEffect(() => {
    const page = () => root.current?.querySelector(":scope > [class^='view-']");
    setLevels({
      ready: () => {
        const levels = stackNow.current;
        const [under, top] = levels.slice(-2);
        const twin = levels.length > 1 && under.type === top.type && under.id === top.id;
        return levels.length > 0 && !twin && !slid.current && !termNow.current && window.history.state?.musicDepth === levels.length && Boolean(page());
      },
      // Fliegt das Cover beim Zurückgehen ohnehin heim (konzept/platte.js)?
      flies: () => {
        const card = origins.current[stackNow.current.length - 1];
        return fliesOpen(stackNow.current.at(-1)) && Boolean(card?.isConnected);
      },
      show: () => {
        stopFlight();
        const node = page();
        const box = scroller();
        if (!node || !box) return {};
        const target = stackNow.current.length - 1;
        const flat = pinPage(node, box);
        flushSync(() => setPeeking(true));
        flat.pin();
        // Was jetzt schon dasteht, blendet nicht erst ein (back-motion.css)
        for (const shown of root.current.querySelectorAll(":scope > [class^='view-']:not(.back-page), .pane:not([hidden])")) shown.dataset.stands = '';
        keepStill.current?.();
        keepStill.current = scrollBack(box, scrolls.current[target] || 0) || null;
        pinned.current = flat;
        const origin = fliesOpen(stackNow.current.at(-1)) ? origins.current[target] : null;
        return { page: node, origin: () => (origin?.isConnected ? origin : null) };
      },
      hide: () => {
        keepStill.current?.();
        keepStill.current = null;
        flushSync(() => setPeeking(false));
        const flat = pinned.current;
        pinned.current = null;
        flat?.free();
        const box = scroller();
        if (flat && box) box.scrollTop = flat.top;
      },
      leave: () => {
        pinned.current = null;
        slid.current = true;
        window.history.back();
      },
    });
    return () => setLevels(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- liest nur Ablagen
  // Die Marke erst abnehmen, wenn die Ansicht nicht mehr zu sehen ist, sonst blendete sie vor aller Augen noch einmal ein
  useLayoutEffect(() => {
    for (const node of root.current?.querySelectorAll('[data-stands]') || []) if (!node.getClientRects().length) delete node.dataset.stands;
  }, [stack, tab, shelf]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback((view, from) => {
    stopBack();
    // Läuft noch ein Öffnen, steht dessen Seite vielleicht erst bevor: jetzt zeigen, damit die Ebenen stimmen
    stopFlight();
    if (termNow.current) rememberSearch(termNow.current, view);
    scrolls.current[depth.current] = scroller()?.scrollTop || 0;
    origins.current[depth.current] = from || null;
    const active = document.activeElement;
    triggers.current[depth.current] = active && active !== document.body ? active : null;
    // :focus-visible trifft nur bei Tastaturbedienung zu; mit Maus und Finger bleibt der Ablauf wie bisher
    focusNew.current = Boolean(active?.matches?.(':focus-visible'));
    terms.current[depth.current] = termNow.current;
    window.history.pushState({ musicDepth: depth.current + 1 }, '');
    ahead.current = [];
    restore.current = 0;
    depth.current += 1;
    const update = () => {
      setQuery('');
      setTerm('');
      setStack((current) => [...current, view]);
    };
    // Alben und Playlists am Handy und Tablet: die Karte wächst zur Seite (konzept/platte.js), am PC wechselt
    // nur kurz der Inhalt; alles andere wie bisher
    if (fliesOpen(view)) openFlight(update, view, from);
    else if (blendsOpen(view)) blend(update, view.imageId);
    else morph(update, { name: 'cover', from, target: HEAD_COVER });
  }, []);

  // Handy: Jeder Bereich der Leiste (Start, Suche, Bibliothek, auch Statistik und Freunde aus dem Menü) behält seine
  // geöffneten Ebenen und seinen Suchbegriff, wie bei Spotify. Beim Wechsel wird der Stand des alten Bereichs gemerkt
  // (stashed), beim Zurückkommen steht er wieder da. trail sind die Bereiche davor: Zurück ganz oben in einem Bereich
  // führt in den vorigen statt immer zum Start. arriving ist der Stand, der nach dem Verlassen der Ebenen (popstate)
  // wiederhergestellt wird.
  const stashed = useRef(new Map());
  const trail = useRef([]);
  const arriving = useRef(null);
  const revive = useCallback((entry) => {
    const levels = entry.stack.length;
    ahead.current = [];
    for (let level = 1; level <= levels; level += 1) window.history.pushState({ musicDepth: level }, '');
    scrolls.current = entry.scrolls.slice();
    origins.current = entry.origins.slice();
    terms.current = entry.terms.slice();
    triggers.current = [];
    depth.current = levels;
    restore.current = levels ? entry.scrolls[levels] || 0 : null;
    setStack(entry.stack);
    if (entry.term) {
      setQuery(entry.term);
      setTerm(entry.term);
    }
  }, []);

  // Nach dem Neuladen mit geöffnetem Album steht dessen Ebene noch im Verlauf, obwohl die App wieder oben beginnt
  useEffect(() => {
    if (window.history.state?.musicDepth) window.history.replaceState(null, '');
  }, []);

  useEffect(() => {
    const onPop = (e) => {
      // Nach dem Zurückgleiten landet gerade noch das Cover; sonst endet hier, was noch läuft
      const wasSlid = slid.current;
      slid.current = false;
      if (!wasSlid) {
        stopBack();
        stopFlight();
      }
      const target = e.state?.musicDepth || 0;
      // Jemand ist vorwärts gegangen (Vor-Taste, Wischgeste), ohne dass es eine Ebene dort gibt: sofort wieder zurück,
      // sonst stünde der Verlauf eine Ebene weiter als die Ansicht und Zurück wirkte erst beim zweiten Druck
      if (target > depth.current) {
        const views = ahead.current.slice(0, target - depth.current);
        if (isNative || touchWide() || views.length < target - depth.current) {
          window.history.back();
          return;
        }
        ahead.current = ahead.current.slice(views.length);
        restore.current = 0;
        depth.current = target;
        setStack((current) => [...current, ...views]);
        return;
      }
      if (target === depth.current) return;
      // Zurück: die verlassenen Ebenen für Vor merken (nicht beim Wechsel des Bereichs, da gehören sie nicht mehr hin)
      ahead.current = plain.current ? [] : [...stackNow.current.slice(target), ...ahead.current];
      restore.current = scrolls.current[target] || 0;
      // Über die Leiste in einen anderen Bereich: dessen eigene Stelle, nicht die des verlassenen
      if (plain.current && tabTo.current !== null) restore.current = tabScroll.current.get(tabTo.current) || 0;
      tabTo.current = null;
      const searched = plain.current ? '' : terms.current[target];
      const update = () => {
        setPeeking(false);
        setStack((current) => current.slice(0, target));
        if (searched) {
          setQuery(searched);
          setTerm(searched);
        }
      };
      // Beim Wechsel des Bereichs blendet schon die neue Ansicht ein; nur der Weg zurück führt das Cover heim
      if (plain.current) {
        update();
        // Wechsel in einen Bereich mit gemerkten Ebenen (Handy): erst raus aus den alten, dann die neuen wieder öffnen
        const entry = arriving.current;
        arriving.current = null;
        if (entry) revive(entry);
      } else {
        if (wasSlid) {
          // Steht schon da, samt Scrollstelle
          restore.current = null;
          flushSync(update);
        } else if (fliesOpen(stackNow.current.at(-1))) closeFlight(update, () => origins.current[target], stackNow.current.at(-1));
        else if (blendsOpen(stackNow.current.at(-1))) blend(update);
        else morph(update, { name: 'cover', to: () => origins.current[target], target: HEAD_COVER });
        // Der Fokus kehrt auf die Karte (oder den Link) zurück, von der man kam (sonst fiele er auf die Seite);
        // ein Eingabefeld (Suche) behält ihn
        const card = origins.current[target]?.closest('button, a');
        const back = card?.isConnected ? card : triggers.current[target];
        setTimeout(() => {
          const now = document.activeElement;
          const typing = now?.matches?.('input, textarea, select, [contenteditable]');
          const goal = card?.offsetParent ? card : back;
          if (goal?.isConnected && goal.offsetParent && !typing) goal.focus({ preventScroll: true });
        }, 80);
      }
      plain.current = false;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [revive]);

  // Nach dem Wechsel der Ebene an die gemerkte Stelle scrollen. Hängt am Stapel selbst, nicht an seiner Länge:
  // Beim Wechsel des Bereichs kann der neue Stapel gleich tief sein wie der alte.
  useLayoutEffect(() => {
    if (restore.current === null) return;
    const target = restore.current;
    restore.current = null;
    const element = scroller();
    if (element) return scrollBack(element, target);
  }, [stack]);

  // Per Tastatur geöffnete Ebene: Fokus auf ihre Überschrift (h1, tabIndex -1), damit er nicht auf der versteckten
  // Karte verloren geht und der Screenreader die Seite ansagt. Die Ansichten laden nach, daher wird beobachtet.
  useEffect(() => {
    if (!focusNew.current || !stack.length || !root.current) return undefined;
    const node = root.current;
    const seek = () => {
      const heading = node.querySelector('[class^="view-"] h1');
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.style.outline = 'none';
      heading.focus({ preventScroll: true });
      focusNew.current = false;
      return true;
    };
    if (seek()) return undefined;
    const watch = new MutationObserver(() => seek() && watch.disconnect());
    watch.observe(node, { childList: true, subtree: true });
    const stop = setTimeout(() => {
      watch.disconnect();
      focusNew.current = false;
    }, 3000);
    return () => {
      watch.disconnect();
      clearTimeout(stop);
      focusNew.current = false;
    };
  }, [stack]);

  // Jeder Bereich (Start, Suche, Bibliothek …) behält beim Wechseln seine eigene Stelle
  useLayoutEffect(() => {
    if (depth.current) return;
    const element = scroller();
    if (element) element.scrollTop = tabScroll.current.get(tab) || 0;
  }, [tab]);

  // Ein anderer Chip der Bibliothek beginnt oben (nur, wenn der Bereich gerade zu sehen ist)
  const shelfBefore = useRef(shelf);
  useLayoutEffect(() => {
    if (shelfBefore.current === shelf) return;
    shelfBefore.current = shelf;
    const element = scroller();
    if (element && !depth.current && tab === 'library') element.scrollTop = 0;
  }, [shelf, tab]);

  useEffect(() => {
    const onOpen = () => {
      const next = takeMusicView();
      if (next) open(next);
    };
    onOpen();
    window.addEventListener('app:music-open', onOpen);
    return () => window.removeEventListener('app:music-open', onOpen);
  }, [open]);

  return { scrolls, restore, scroller, depth, tabScroll, tabTo, origins, plain, terms, termNow, open, stashed, trail, arriving, revive, peeking };
}
