// Gemerkte Einstellungen des Players: Lautstärke, Wiederholen, Zufall, Pegel angleichen, Überblenden, Weiterspielen, Klangregler
import { useEffect, useState } from 'react';
import { EQ_BANDS, CROSSFADE_CHOICES } from './audioConfig.js';
import { stored, store } from './storage.js';

export function usePlayerSettings() {
  const [volume, setVolume] = useState(() => stored('musikapp.volume', 0.8));
  const [repeat, setRepeat] = useState(() => stored('musikapp.repeat', 'off'));
  const [shuffle, setShuffle] = useState(() => stored('musikapp.shuffle', false));
  const [normalize, setNormalize] = useState(() => stored('musikapp.normalize', false));
  // Am Ende der Warteschlange ähnliche Titel anhängen (useContinue.js), Standard an
  const [similar, setSimilar] = useState(() => stored('musikapp.similar', true) !== false);
  const [crossfade, setCrossfade] = useState(() => (CROSSFADE_CHOICES.includes(stored('musikapp.crossfade', 0)) ? stored('musikapp.crossfade', 0) : 0));
  const [eq, setEqState] = useState(() => {
    const saved = stored('musikapp.eq', null);
    return Array.isArray(saved) && saved.length === EQ_BANDS.length ? saved : EQ_BANDS.map(() => 0);
  });
  useEffect(() => store('musikapp.repeat', repeat), [repeat]);
  useEffect(() => store('musikapp.crossfade', crossfade), [crossfade]);
  useEffect(() => store('musikapp.shuffle', shuffle), [shuffle]);
  useEffect(() => store('musikapp.similar', similar), [similar]);
  return { volume, setVolume, repeat, setRepeat, shuffle, setShuffle, normalize, setNormalize, crossfade, setCrossfade, similar, setSimilar, eq, setEqState };
}
