// Weicher Wechsel in Listen und Rastern: Ändert sich k (Ansicht, Sortierung, Filter), gleitet jeder sichtbare Eintrag
// von seinem alten an seinen neuen Platz, neue blenden ein. Eine Klasse, weil nur getSnapshotBeforeUpdate die alten
// Plätze kurz vor dem Umbau kennt, egal wer den Wechsel auslöst (Chips im Kopf, Sortieren, anderes Gerät).
// Wiedererkannt wird ein Eintrag an seinem DOM-Knoten: React behält ihn, solange der key gleich bleibt.
// Bewegt werden nur transform und opacity, höchstens was im Bild steht; bei „Bewegung reduzieren“ passiert nichts.
import { Component, createRef } from 'react';
import { EASE, MS } from '../../motion.js';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOST = 40;

// Was von root zu sehen ist: Knoten → { row, art }. Die Einträge stehen von oben nach unten, darum reicht es, bis
// unter den Rand zu lesen; der erste sichtbare wird durch Halbieren gefunden (Bibliotheken mit 1000 Einträgen).
function visible(root) {
  const nodes = root.children;
  const out = new Map();
  const bottom = Math.min(window.innerHeight, root.scrollHeight > root.clientHeight + 1 ? root.getBoundingClientRect().bottom : Infinity);
  let low = 0;
  let high = nodes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (nodes[mid].getBoundingClientRect().bottom < 0) low = mid + 1;
    else high = mid;
  }
  for (let i = low; i < nodes.length && out.size < MOST; i++) {
    const row = nodes[i].getBoundingClientRect();
    if (row.top > bottom) break;
    if (!row.width) continue;
    const art = nodes[i].querySelector('.card > :is(.cover, .mix-art, .liked-art, .folder-art)')?.getBoundingClientRect();
    out.set(nodes[i], { row, art });
  }
  return out;
}

// list (wahlweise): Ref, die den Knoten der Liste ebenfalls braucht (useRowWindow.jsx)
export class ListMotion extends Component {
  root = this.props.list || createRef();

  getSnapshotBeforeUpdate(before) {
    const { k, hold } = this.props;
    if (before.k === k || hold?.current || !this.root.current || still()) return null;
    return visible(this.root.current);
  }

  componentDidUpdate(before, state, old) {
    if (!old?.size) return;
    const timing = { duration: MS.slow, easing: EASE.out };
    // Erst alles messen, dann bewegen
    const now = [...visible(this.root.current)];
    for (const [node, { row, art }] of now) {
      const was = old.get(node);
      const far = was && Math.abs(was.row.top - row.top) > window.innerHeight;
      if (!was || far) {
        node.animate({ opacity: [0, 1] }, { duration: MS.base, easing: EASE.out });
        continue;
      }
      const resized = Math.abs(was.row.width - row.width) > 1 || Math.abs(was.row.height - row.height) > 1;
      if (!resized) {
        const [dx, dy] = [was.row.left - row.left, was.row.top - row.top];
        if (dx || dy) node.animate({ transform: [`translate(${dx}px, ${dy}px)`, 'none'] }, timing);
        continue;
      }
      // Liste ↔ Raster: Das Cover wandert und wächst, der Text blendet am neuen Platz ein
      const [cover, ...texts] = node.querySelector('.card')?.children || [];
      if (art && was.art && cover) {
        // content-visibility schneidet sonst an der Zeile ab, was unterwegs übersteht
        node.style.contentVisibility = 'visible';
        const run = cover.animate(
          { transformOrigin: ['0 0', '0 0'], transform: [`translate(${was.art.left - art.left}px, ${was.art.top - art.top}px) scale(${was.art.width / art.width}, ${was.art.height / art.height})`, 'none'] },
          timing
        );
        run.onfinish = run.oncancel = () => (node.style.contentVisibility = '');
      }
      for (const text of art && was.art ? texts : [cover, ...texts]) text?.animate({ opacity: [0, 0, 1] }, timing);
    }
  }

  render() {
    const { k, hold, list, ...rest } = this.props; // eslint-disable-line no-unused-vars
    return <div ref={this.root} {...rest} />;
  }
}

// Titelliste einer Playlist: Beim Sortieren steht im Bild meist ein ganz anderer Ausschnitt (TrackList.jsx zeichnet nur
// die Zeilen im und um das Bild), deshalb blendet die Liste als Ganzes weich um, statt hart umzuspringen
export class ListFade extends Component {
  root = createRef();

  componentDidUpdate(before) {
    if (before.k === this.props.k || still()) return;
    this.root.current?.animate({ opacity: [0, 1], transform: ['translateY(8px)', 'none'] }, { duration: MS.slow, easing: EASE.out });
  }

  render() {
    return <div ref={this.root}>{this.props.children}</div>;
  }
}
