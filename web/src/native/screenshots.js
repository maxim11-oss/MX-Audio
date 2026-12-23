// Bildschirmfotos der App in einen eigenen Ordner legen (android/.../ScreenshotPlugin.java). Nur in der Android-App.
import { useCallback, useEffect, useState } from 'react';
import { registerPlugin } from '@capacitor/core';
import { isNative } from '../api.js';
import { storeRequestAccess } from './store.js';

const Screenshots = isNative ? registerPlugin('Screenshots') : null;
const OFF = { on: false, granted: false };

export function useScreenshotFolder() {
  const [state, setState] = useState(OFF);
  // Nach dem Erlauben kommt man aus den Android-Einstellungen zurück: dann neu fragen
  useEffect(() => {
    if (!Screenshots) return undefined;
    const read = () => !document.hidden && Screenshots.status().then(setState, () => {});
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);
  const toggle = useCallback(async (on) => {
    try {
      const next = await Screenshots.set({ on });
      setState(next);
      // Verschieben darf die App nur mit demselben Zugriff wie für „Downloads im Ordner sichern“
      if (next.on && !next.granted) await storeRequestAccess();
    } catch {
      setState(OFF);
    }
  }, []);
  return { ...state, toggle };
}
