// Schlummern: nach einer Zeit oder am Ende des Titels anhalten
import { useCallback, useEffect, useState } from 'react';

export function useSleepTimer(R, p) {
  const { sleepRef } = R;
  const { pauseNow } = p;
  const [sleep, setSleep] = useState(null);
  // Schlummern: nach einer Zeit oder am Ende des Titels anhalten
  useEffect(() => {
    sleepRef.current = sleep;
    if (!sleep?.until) return undefined;
    const timer = setTimeout(() => {
      pauseNow();
      setSleep(null);
    }, Math.max(0, sleep.until - Date.now()));
    return () => clearTimeout(timer);
  }, [sleep, pauseNow]);
  const sleepIn = useCallback((minutes) => {
    if (minutes === null) setSleep(null);
    else if (minutes === 'track') setSleep({ endOfTrack: true });
    else setSleep({ until: Date.now() + minutes * 60000 });
  }, []);
  return { sleep, setSleep, sleepIn };
}
