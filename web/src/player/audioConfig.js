// Feste Werte und Rechnungen der Audiokette: Klangregler, Rampen, Begrenzer, Überblendkurven
import { eqPeakDb } from '../eqMath.js';

// Klangregler: fünf Bänder von Bass bis Höhen, Werte in Dezibel
export const EQ_BANDS = [
  { label: 'Bass', hz: 60, type: 'lowshelf' },
  { label: 'Tiefe Mitten', hz: 250, type: 'peaking' },
  { label: 'Mitten', hz: 1000, type: 'peaking' },
  { label: 'Präsenz', hz: 4000, type: 'peaking' },
  { label: 'Höhen', hz: 12000, type: 'highshelf' },
];
export const EQ_PRESETS = [
  ['Neutral', [0, 0, 0, 0, 0]],
  ['Mehr Bass', [6, 3, 0, 0, 0]],
  ['Klarer', [0, -1, 0, 3, 5]],
  ['Stimme', [-3, -1, 3, 4, 0]],
  ['Leise hören', [5, 1, -1, 1, 4]],
  ['Mein Klang', [5, -9, -3, 0, -1]],
  ['Sub + Center', [4, -3, 0, -1, -2]],
];

export const EQ_Q = 1;
// Faktor, um den der Pegel vor dem Klangregler sinkt: genau so viel, wie die Regler zusammen anheben
export const eqHeadroom = (values, sampleRate) => Math.pow(10, -eqPeakDb(EQ_BANDS, values, sampleRate, EQ_Q) / 20);

// Reglerwerte der Audiokette nie hart setzen: Ein Sprung des Wertes ist ein Knacken (bei Lautstärke, Klangregler,
// Pegel), und im Hintergrund, wo Zeitgeber gedrosselt laufen, fiele jede von Hand gerechnete Rampe stufig aus.
// setTargetAtTime läuft im Audio-Thread und ist davon unabhängig. tau 0.015 s: nach etwa 50 ms am Ziel.
export const rampTo = (param, value, context, tau = 0.015) => {
  param.cancelScheduledValues(context.currentTime);
  param.setTargetAtTime(value, context.currentTime, tau);
};

// Lautstärke auf ganze Prozent, zwischen 0 und 1
export const roundVolume = (value) => Math.max(0, Math.min(1, Math.round(value * 100) / 100));

// Weicher Begrenzer am Ausgang (WaveShaper, ohne Verzögerung und ohne Lautstärkeänderung): bis 0,8 bleibt das Signal
// unberührt, darüber läuft es sanft gegen 1. Beim Überblenden addieren sich zwei Titel (Gleichleistungskurve:
// bis zu +3 dB), und ein angehobener Klangregler kann trotz Headroom einzelne Spitzen über 1 schieben; ohne
// Begrenzer klippt das hart am Ausgang. Eingang 0,5-fach, damit Werte bis 2 noch in der Kurve liegen.
const LIMIT_KNEE = 0.8;
export const limiterCurve = () =>
  Float32Array.from({ length: 4097 }, (_, i) => {
    const x = ((i / 4096) * 2 - 1) * 2;
    const a = Math.abs(x);
    const y = a <= LIMIT_KNEE ? a : LIMIT_KNEE + (1 - LIMIT_KNEE) * Math.tanh((a - LIMIT_KNEE) / (1 - LIMIT_KNEE));
    return Math.sign(x) * y;
  });

// Überblenden: so viele Sekunden laufen zwei Titel ineinander (0: lückenlos aneinander)
export const CROSSFADE_CHOICES = [0, 2, 4, 6, 8, 12];
// So früh vor dem Ende lädt das zweite Deck den nächsten Titel vor
export const PRELOAD_SECONDS = 20;
// Am Handy früher: Jellyfin muss unterwegs erst umwandeln, und ein kurzes Funkloch soll den Übergang nicht treffen
export const PRELOAD_PHONE_SECONDS = 60;
// Abstand zwischen neuen Versuchen, wenn das Vorladen scheitert
export const PRELOAD_RETRY_MS = 4000;

// Gleiche Lautheit beim Überblenden: Der alte Titel wird mit dem Kosinus leiser, der neue mit dem Sinus lauter
export const fadeCurve = (rising) => Float32Array.from({ length: 64 }, (_, i) => (rising ? Math.sin : Math.cos)((i / 63) * (Math.PI / 2)));