// Sitzung merken und beim Start wiederherstellen (Warteschlange, Titel, Stelle)
import { useEffect, useRef } from 'react';
import { createChangeWriter, createLazyWriter } from '../saveLater.js';
import { stored, storeText } from './storage.js';
import { sliceWithOwn } from '../weiterspielen.js';

const SESSION_KEY = 'musikapp.session';
const SESSION_LIMIT = 500;
// Die Stelle im Titel liegt separat und klein ({ id, at }); die Warteschlange ändert sich selten und ist groß
const SESSION_POS_KEY = 'musikapp.sessionPos';

// Die gemerkte Sitzung. Das Format bleibt das alte ({ queue, index, position }); eine neuere Stelle aus dem
// kleinen Schlüssel gilt nur, wenn sie zum gemerkten Titel gehört.
export function readSession() {
  const session = stored(SESSION_KEY, null);
  const pos = stored(SESSION_POS_KEY, null);
  if (session?.queue?.length && pos && Number.isFinite(pos.at) && session.queue[session.index ?? 0]?.id === pos.id) {
    return { ...session, position: pos.at };
  }
  return session;
}

export function useSession(R, p) {
  const { positionRef, trackRef } = R;
  const { queue, index, origin } = p;
  // Warteschlange und Stelle merken. Die Warteschlange (bis SESSION_LIMIT Titel) wird nur bei einer Änderung und
  // dann in einer Leerlaufphase geschrieben; die Stelle steht separat, klein und nur bei Änderung im Speicher.
  const sessionWriter = useRef(null);
  const positionWriter = useRef(null);
  if (!sessionWriter.current) {
    sessionWriter.current = createLazyWriter((text) => storeText(SESSION_KEY, text));
    positionWriter.current = createChangeWriter((text) => storeText(SESSION_POS_KEY, text));
  }
  useEffect(() => {
    const kept = sliceWithOwn(queue, index, Math.max(0, index - 50), SESSION_LIMIT);
    const slice = kept.map((n) => queue[n]);
    sessionWriter.current.plan(() => JSON.stringify({ queue: slice, index: kept.indexOf(index), position: positionRef.current, origin }));
  }, [queue, index, origin]);
  useEffect(() => {
    const savePosition = () => {
      const item = trackRef.current;
      if (!item) return;
      positionWriter.current(JSON.stringify({ id: item.id, at: Math.round(positionRef.current * 10) / 10 }));
    };
    const flush = () => {
      sessionWriter.current.flush();
      savePosition();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    // Auch die Warteschlange mitschreiben, falls ihr Leerlauf-Aufruf im Hintergrund ausblieb (sonst passte die
    // gemerkte Stelle nicht mehr zum gemerkten Titel); flush() schreibt nur, wenn etwas wartet
    const timer = setInterval(flush, 15000);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, []);
}
