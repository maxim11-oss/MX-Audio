import { useEffect, useState } from 'react';

// Hinweiszeile unter dem Seitenkopf, solange Daten kommen oder wenn sie nicht kommen (SongDNA, Statistik, Vergleich):
// Nie eine leere Fläche ohne Erklärung. Wartet die Seite länger als SLOW_MS, steht „Das dauert länger als sonst“ mit
// „Erneut versuchen“ da (am Handy braucht die erste Anfrage nach dem Start bis zu 12 s, ein hängender Server bis zu
// 45 s); bei einem Fehler steht seine Meldung mit demselben Knopf da.
export const SLOW_MS = 8000;

export default function Waiting({ error, retry, children }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (error) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [error]);
  if (error)
    return (
      <p className="widget-note failure" role="alert">
        {error}{' '}
        <button className="link" onClick={retry}>
          Erneut versuchen
        </button>
      </p>
    );
  return (
    <p className="widget-note" role="status">
      {children}
      {slow && (
        <>
          {' '}
          Das dauert länger als sonst.{' '}
          <button className="link" onClick={retry}>
            Erneut versuchen
          </button>
        </>
      )}
    </p>
  );
}
