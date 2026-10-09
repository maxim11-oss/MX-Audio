import { useEffect, useState } from 'react';

// Schmaler Bildschirm (Handy). Dieselbe Grenze wie in den Stylesheets (max-width: 760px).
const NARROW = '(max-width: 760px)';

export function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const list = window.matchMedia(NARROW);
    const update = () => setNarrow(list.matches);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, []);
  return narrow;
}
