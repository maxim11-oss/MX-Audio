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

// Der Ausschnitt einer Warteschlange, der auf ein anderes Gerät mitgeht: höchstens limit Titel um die Stelle at
// (bis zu 20 davor). map macht aus einem Titel das, was verschickt wird, oder null (Spotify). null, wenn der
// gewählte Titel selbst nicht mitkann.
export function castWindow(list, at, limit, map) {
  const start = Math.max(0, Math.min(at - 20, list.length - limit));
  const kept = list
    .slice(start, start + limit)
    .map((item, n) => ({ item: map(item), n: start + n }))
    .filter((entry) => entry.item);
  const index = kept.findIndex((entry) => entry.n === at);
  return index < 0 ? null : { queue: kept.map((entry) => entry.item), index };
}
