// Qualität im Mobilnetz: reine Entscheidungen ohne Netz und Oberfläche (getestet in test/unterwegs.test.js).
//
// Im WLAN spielt immer die Originaldatei. Über Mobilfunk wandelt Jellyfin sie in MP3 um: Ein FLAC-Album sind schnell
// 400 MB, mit 192 kbit/s rund 86 MB je Stunde. Ist nicht zu erkennen, welches Netz gerade läuft, gilt Mobilfunk:
// Lieber einmal zu viel umgewandelt als heimlich FLAC über das Datenvolumen.

export const ORIGINAL = 'original';
// Auswahl in kbit/s; 192 klingt unterwegs kaum anders und braucht etwa ein Fünftel einer FLAC
export const MOBILE_CHOICES = [ORIGINAL, 256, 192, 128];
export const MOBILE_DEFAULT = 192;
export const mobileChoice = (value) => (MOBILE_CHOICES.includes(value) ? value : MOBILE_DEFAULT);

// Eine Datei knapp über der Wahl (VBR, 205 statt 192) gewinnt durch Umwandeln nichts und klingt danach schlechter
const TOLERANCE = 1.1;

const LOSSLESS = new Set(['flac', 'alac', 'wav', 'ape', 'wavpack', 'tta', 'aiff', 'dsd']);

// Was von der Datei zählt, aus einem Jellyfin-Eintrag: kbps (null: unbekannt), ob verlustfrei, Länge in Sekunden
export function fileFacts(item) {
  const source = item?.MediaSources?.[0];
  const stream = source?.MediaStreams?.find((s) => s.Type === 'Audio');
  const codec = String(stream?.Codec || source?.Container || '').toLowerCase();
  const bits = stream?.BitRate || source?.Bitrate;
  return {
    kbps: bits > 0 ? bits / 1000 : null,
    lossless: LOSSLESS.has(codec) || codec.startsWith('pcm') || codec.startsWith('dsd'),
    seconds: (source?.RunTimeTicks || item?.RunTimeTicks || 0) / 1e7,
  };
}

// Darf die Originaldatei ohne weiteres Nachsehen laufen?
export const originalAllowed = ({ phone, network, setting }) => !phone || network === 'wifi' || mobileChoice(setting) === ORIGINAL;

// Ergebnis: null (Originaldatei) oder die Bitrate in kbit/s, in die Jellyfin umwandelt.
// phone: Android-App (am PC wird nie umgewandelt); network: 'wifi', 'mobile', 'none' oder 'unknown'
export function convertTo({ phone, network, setting, facts }) {
  if (originalAllowed({ phone, network, setting })) return null;
  const wish = mobileChoice(setting);
  // Ohne Angabe zur Datei umwandeln: Es könnte eine FLAC sein
  if (facts?.kbps && facts.kbps <= wish * TOLERANCE) return null;
  return wish;
}

export const choiceText = (choice) => (choice === ORIGINAL ? 'Original' : `${choice} kbit/s`);
