import { useEffect, useState } from 'react';
import Menu from '../Menu.jsx';
import { usePlayer } from '../player.jsx';

export const SLEEP_CHOICES = [
  [15, '15 Minuten'],
  [30, '30 Minuten'],
  [60, '1 Stunde'],
  ['track', 'Ende des Titels'],
];

// Schlummern als eine Zeile im Menü; erst ein Tipp zeigt die Zeiten. Die erste Zeile ist bewusst kein
// "menuitem", sonst schlösse das Blatt.
export function SleepEntry({ sleep, sleepIn }) {
  const [open, setOpen] = useState(false);
  if (sleep) {
    return (
      <button role="menuitem" onClick={() => sleepIn(null)}>
        Schlummern ausschalten
      </button>
    );
  }
  if (!open) {
    return (
      <button aria-expanded="false" onClick={() => setOpen(true)}>
        Schlummern
      </button>
    );
  }
  return SLEEP_CHOICES.map(([value, label]) => (
    <button key={value} role="menuitem" onClick={() => sleepIn(value)}>
      Schlummern: {label}
    </button>
  ));
}


export function SleepButton() {
  const { sleep, sleepIn } = usePlayer();
  const [, tick] = useState(0);

  useEffect(() => {
    if (!sleep?.until) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 20000);
    return () => clearInterval(timer);
  }, [sleep]);

  const left = sleep?.until ? Math.max(1, Math.round((sleep.until - Date.now()) / 60000)) : null;
  const text = sleep ? (left ? `Noch ${left} Min.` : 'Bis zum Titelende') : 'Schlummern';

  return (
    <Menu label="Musik nach einer Weile anhalten" icon="moon" text={text} className={sleep ? 'ghost lit' : 'ghost'}>
      {SLEEP_CHOICES.map(([value, label]) => (
        <button key={value} role="menuitem" onClick={() => sleepIn(value)}>
          {label}
        </button>
      ))}
      {sleep && (
        <button role="menuitem" onClick={() => sleepIn(null)}>
          Ausschalten
        </button>
      )}
    </Menu>
  );
}
