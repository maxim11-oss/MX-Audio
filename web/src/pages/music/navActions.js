// Was die Bedienelemente der Musikseite auslösen: Bereich wechseln, Ebenen verlassen, Zurück-Taste, Anfragen.
// Wird in jedem Durchlauf von Music() neu gebaut (nach den frühen Rückgaben), liest also immer den aktuellen Stand;
// die festen Verweise (Refs) gehören Music und werden dort belegt. Kein Hook.
import { api } from '../../api.js';
import { slideBack } from '../../backMotion.js';
import { FAVORITES_ENTRY } from './FavoritesDetail.jsx';
import { openImport } from './lazy.js';
import { SHELVES, AREAS } from './nav.js';

export function makeNavActions(ctx) {
  const {
    stack, tab, shelf, query, narrow, ownLibrary, locked, view, searching,
    setTab, setShelf, setSeen, setQuery, setTerm, setSidebar, setSettingsOpen, setShortcutsOpen,
    open, revive, loadStatus, search, scroller,
    scrolls, origins, terms, termNow, tabScroll, tabTo, plain, stashed, trail, arriving,
  } = ctx;

  // Am Handy gleitet die Seite dabei weg (backMotion.js)
  const back = () => slideBack() || window.history.back();
  // Alle geöffneten Ebenen auf einmal verlassen, ohne das Cover zurückwandern zu lassen
  const leave = () => {
    plain.current = true;
    window.history.go(-stack.length);
  };
  // Vor dem Wechsel des Bereichs: Stelle des alten merken (aus einer Ebene heraus gilt die Stelle darunter)
  const keepScroll = (next) => {
    if (next === tab) return;
    // Stand dort gerade die Suche, gehört die Stelle zu ihr und nicht zum Bereich
    if (stack.length) tabScroll.current.set(tab, terms.current[0] ? 0 : scrolls.current[0] || 0);
    else tabScroll.current.set(tab, termNow.current ? 0 : scroller()?.scrollTop || 0);
    if (stack.length) tabTo.current = next;
  };
  const choose = (id) => {
    keepScroll(id);
    setTab(id);
    setSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
    setQuery('');
    setTerm('');
  };
  // Auf dem Handy hebt ein zweites Antippen des gewählten Chips die Auswahl wieder auf
  const chooseShelf = (id) => {
    if (ownLibrary && id === shelf) id = 'all';
    setShelf(id);
    setSeen((current) => (current.has(id) ? current : new Set(current).add(id)));
  };
  // Ein Bereich der Seitenleiste: verlässt geöffnete Alben, Künstler und Playlists
  const go = (id) => {
    if (id !== 'friends' && !AREAS.some(([area]) => area === id)) return;
    // Die Favoriten sind eine Playlist und öffnen sich als Ebene, kein eigener Bereich
    if (id === 'favorites') {
      if (view?.type !== 'favorites') open(FAVORITES_ENTRY);
      return;
    }
    const inLibrary = SHELVES.some(([shelfId]) => shelfId === id);
    // Handy (Tipp auf einen Freund, Anfragen aus den Einstellungen): Stand des alten Bereichs merken, damit Zurück
    // dorthin führt. Der neue beginnt frisch, sonst läge eine alte Ebene über dem gewünschten Profil.
    if (narrow && !inLibrary && id !== tab) {
      stash();
      follow(id);
      stashed.current.delete(id);
    }
    if (stack.length) leave();
    keepScroll(inLibrary ? 'library' : id);
    if (inLibrary) setShelf(id);
    setTab(inLibrary ? 'library' : id);
    setSeen((current) => new Set(current).add(id).add(inLibrary ? 'library' : id));
    setQuery('');
    setTerm('');
  };
  // Die Leiste unten auf dem Handy führt aus jeder Ebene zurück in den gewählten Bereich
  // Ein zweiter Tipp auf den gewählten Bereich scrollt nach oben; steht man schon oben, hebt er in der
  // Bibliothek den gewählten Chip auf (wie bei Spotify)
  // Handy: Stand des gerade sichtbaren Bereichs merken (Ebenen, Scrollstellen, Suchbegriff)
  function stash() {
    if (!stack.length && !termNow.current) {
      stashed.current.delete(tab);
      return;
    }
    const levels = stack.length;
    const kept = scrolls.current.slice(0, levels);
    kept[levels] = scroller()?.scrollTop || 0;
    stashed.current.set(tab, {
      stack: stack.slice(),
      scrolls: kept,
      origins: origins.current.slice(0, levels),
      terms: terms.current.slice(0, levels),
      term: levels ? '' : termNow.current,
    });
  }
  // Den verlassenen Bereich in den Verlauf der Bereiche legen (jeder Bereich nur einmal, der jüngste zuletzt)
  function follow(id) {
    trail.current = [...trail.current.filter((area) => area !== id && area !== tab), tab].slice(-8);
  }
  // Handy: in einen anderen Bereich wechseln und dort weitermachen, wo man ihn verlassen hat
  const switchTab = (id) => {
    stash();
    const entry = stashed.current.get(id) || null;
    stashed.current.delete(id);
    if (stack.length) {
      arriving.current = entry;
      leave();
      choose(id);
    } else {
      choose(id);
      if (entry) revive(entry);
    }
  };
  const chooseFromNav = (id) => {
    if (narrow && id !== tab) {
      follow(id);
      switchTab(id);
      return;
    }
    if (stack.length) leave();
    else if (tab === id && !searching) {
      const element = scroller();
      if (element?.scrollTop > 0) element.scrollTo({ top: 0, behavior: 'smooth' });
      else if (id === 'library' && shelf !== 'all') setShelf('all');
    }
    choose(id);
  };
  const backRoot = () => {
    if (stack.length) return false;
    if (query) {
      setQuery('');
      setTerm('');
      return true;
    }
    if (tab === 'library' && shelf !== 'all') {
      setShelf('all');
      return true;
    }
    // Handy: zurück in den Bereich, aus dem man kam, mit seinen offenen Ebenen
    const previous = narrow ? trail.current.pop() : null;
    if (previous && previous !== tab) {
      switchTab(previous);
      return true;
    }
    if (tab !== 'discover') {
      choose('discover');
      return true;
    }
    return false;
  };
  // Von einer Empfehlung direkt in die Lidarr-Suche
  const request = (text) => {
    if (stack.length) leave();
    choose('requests');
    setQuery(text);
  };
  const disconnect = async () => {
    await api('/music/disconnect', { method: 'POST' });
    loadStatus();
  };

  const toggleSidebar = () => !locked && setSidebar((current) => (current === 'shown' ? 'hidden' : 'shown'));
  const commands = {
    go,
    back: () => stack.length && back(),
    forward: () => window.history.forward(),
    search: () => search.current?.focus(),
    sidebar: toggleSidebar,
    settings: () => setSettingsOpen(true),
    shortcuts: () => setShortcutsOpen(true),
    import: openImport,
    palette: () => window.dispatchEvent(new Event('app:palette')),
  };
  return { back, leave, choose, chooseShelf, go, chooseFromNav, backRoot, request, disconnect, toggleSidebar, commands };
}
