// Fenster mit den Tastenkürzeln, nach Aufgaben geordnet
import '../../side-pages.css';
import Dialog from '../../Dialog.jsx';
import { Icon } from '../../icons.jsx';

const SHORTCUTS = [
  ['Wiedergabe', [
    ['Leertaste', 'Wiedergabe / Pause'],
    ['← / →', '10 Sekunden zurück / vor'],
    ['N / P', 'Nächster / vorheriger Titel'],
    ['Strg + ↑ / ↓', 'Lauter / leiser'],
    ['M', 'Stumm'],
    ['F', 'Laufenden Titel zu den Favoriten'],
  ]],
  ['In einer Titelliste', [
    ['Doppelklick', 'Titel abspielen (ein Klick wählt ihn aus)'],
    ['↑ / ↓', 'Zum vorigen / nächsten Titel (mit Umschalt: Auswahl erweitern)'],
    ['Strg / Umschalt + Klick', 'Mehrere Titel auswählen'],
    ['Strg + A', 'Alle Titel auswählen (Esc hebt die Auswahl auf)'],
    ['Umschalt + Eingabe', 'Zeigt, wer den Titel wie oft gehört hat'],
    ['Strg + Z', 'Letzte Aktion rückgängig (solange der Hinweis „Rückgängig“ zu sehen ist)'],
  ]],
  ['Suchen und blättern', [
    ['/ oder Strg + F', 'Suche'],
    ['Strg + K', 'Schnellsuche'],
    ['Alt + ←', 'Eine Ebene zurück (auch die Zurück-Taste der Maus)'],
    ['Alt + →', 'Wieder vor (auch die Vor-Taste der Maus)'],
    ['Strg + 1 … 9', 'Bereich wechseln (Entdecken bis Spotify)'],
  ]],
  ['Fenster', [
    ['Strg + ,', 'Einstellungen'],
    ['Strg + B', 'Seitenleiste ein- und ausblenden'],
    ['Strg + Plus / Minus / 0', 'Größer / kleiner / Originalgröße'],
    ['F11', 'Vollbild'],
  ]],
];

export function Shortcuts({ onClose }) {
  return (
    <Dialog className="picker keys" label="Tastenkürzel" onClose={onClose} closeOnBackdrop focusSelf>
      <header className="keys-head">
        <h2>Tastenkürzel</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Tastenkürzel schließen">
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="picker-body">
        {SHORTCUTS.map(([group, list]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl className="shortcuts">
              {list.map(([keys, what]) => (
                <div key={keys}>
                  <dt>{keys}</dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="dim">Die Medientasten der Tastatur funktionieren ebenfalls.</p>
      </div>
    </Dialog>
  );
}
