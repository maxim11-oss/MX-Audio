// Fenster mit den Tastenkürzeln
import Dialog from '../../Dialog.jsx';

const SHORTCUTS = [
  ['Doppelklick', 'Titel abspielen (ein Klick wählt ihn aus)'],
  ['Strg / Umschalt + Klick', 'Mehrere Titel auswählen'],
  ['Umschalt + Eingabe auf einem Titel', 'Zeigt, wer ihn wie oft gehört hat'],
  ['Strg + A', 'Alle Titel der Liste auswählen (Esc hebt die Auswahl auf)'],
  ['↑ / ↓ in einer Titelliste', 'Zum vorigen / nächsten Titel (mit Umschalt: Auswahl erweitern)'],
  ['Leertaste', 'Wiedergabe / Pause'],
  ['← / →', '10 Sekunden zurück / vor'],
  ['N / P', 'Nächster / vorheriger Titel'],
  ['Strg + ↑ / ↓', 'Lauter / leiser'],
  ['M', 'Stumm'],
  ['F', 'Laufenden Titel zu den Favoriten'],
  ['/', 'Suche'],
  ['Alt + ←', 'Eine Ebene zurück (auch die Zurück-Taste der Maus)'],
  ['Alt + →', 'Wieder vor (auch die Vor-Taste der Maus)'],
  ['Strg + K', 'Schnellsuche'],
  ['Strg + Z', 'Letzte Aktion rückgängig (solange der Hinweis „Rückgängig“ zu sehen ist)'],
  ['Strg + ,', 'Einstellungen'],
  ['Strg + 1 … 9', 'Bereich wechseln (Entdecken bis Spotify)'],
  ['Strg + F', 'Suche'],
  ['Strg + B', 'Seitenleiste ein- und ausblenden'],
  ['Strg + Plus / Minus / 0', 'Größer / kleiner / Originalgröße'],
  ['F11', 'Vollbild'],
];

export function Shortcuts({ onClose }) {
  return (
    <Dialog className="picker" label="Tastenkürzel" onClose={onClose} closeOnBackdrop>
      <div className="picker-body">
        <h2>Tastenkürzel</h2>
        <dl className="shortcuts">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <p className="dim">Die Medientasten der Tastatur funktionieren ebenfalls.</p>
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Dialog>
  );
}
