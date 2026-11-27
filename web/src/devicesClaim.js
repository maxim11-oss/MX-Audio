// Pro Konto spielt nur ein Gerät (wie bei Spotify): erkennt, wann die Wiedergabe hier neu beginnt. Eine Lücke
// unter GAP (Titelwechsel, Puffern, schnelles Pause und Weiter) zählt nicht als neuer Beginn. Sonst könnte ein
// Gerät, das ohnehin spielt, beim nächsten Titel ein anderes wieder anhalten.
export const GAP = 3000;

export function createStartDetector() {
  let wasPlaying = false;
  let stoppedAt = -Infinity;
  return (playing, now) => {
    const started = playing && !wasPlaying && now - stoppedAt >= GAP;
    if (!playing && wasPlaying) stoppedAt = now;
    wasPlaying = playing;
    return started;
  };
}
