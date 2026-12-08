import { useRef, useState } from 'react';
import { api } from '../../api.js';
import { notice } from '../../toast.js';
import { createDesktopSaver } from './desktopSaver.js';

// Programmeinstellungen des Programmfensters (null, bis die erste Antwort da ist)
export function useDesktopSettings() {
  const [desktop, setDesktop] = useState(null);
  const saver = useRef(null);
  saver.current ||= createDesktopSaver({
    request: (method, body) => (method === 'PUT' ? api('/desktop', { method: 'PUT', body }) : api('/desktop')),
    set: setDesktop,
    fail: () => notice('Die Einstellung ließ sich nicht speichern.', 3000),
  });
  return { desktop, save: saver.current.save, refresh: saver.current.refresh };
}
