import { useEffect, useState } from 'react';
import { jf } from '../api.js';
import { afterFirstScreenDelay } from '../startGate.js';

// Woraus der Titel besteht: Format, Abtastrate, Datenrate
export function sourceLine(item, withBitrate = true) {
  const source = item.MediaSources?.[0];
  const stream = source?.MediaStreams?.find((s) => s.Type === 'Audio');
  if (!source || !stream) return null;
  return [
    (stream.Codec || source.Container || '').toUpperCase(),
    stream.SampleRate && `${(stream.SampleRate / 1000).toLocaleString('de')} kHz`,
    stream.BitDepth && `${stream.BitDepth} Bit`,
    withBitrate && source.Bitrate && `${Math.round(source.Bitrate / 1000)} kbit/s`,
  ]
    .filter(Boolean)
    .join(' · ');
}

// Format der Datei, die gerade läuft
export function useSource(trackId) {
  const [source, setSource] = useState(null);
  useEffect(() => {
    let alive = true;
    setSource(null);
    if (!trackId) return undefined;
    afterFirstScreenDelay(150)
      .then(() => alive && jf(`Items/${trackId}`))
      .then((item) => item && alive && setSource(sourceLine(item)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [trackId]);
  return source;
}
