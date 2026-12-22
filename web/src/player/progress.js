// Die Stelle eines anderen Geräts zwischen zwei Abfragen (RemotePlayer.jsx). clock: der letzte Stand oder null, device: das
// Gerät, wie es gemeldet ist. Wechselt es nur zwischen Pause und Wiedergabe, geht es von der gezeigten Stelle weiter; die
// gemeldete stammt noch von davor. Ohne das zählte die Pause beim Fortsetzen als gespielte Zeit mit.
export const clockPosition = (clock, now) => clock.position + (clock.playing ? (now - clock.at) / 1000 : 0);
export function followClock(clock, device, now) {
  const track = device.track?.id || device.track?.name;
  const same = clock && clock.reported === device.position && clock.track === track;
  if (same && clock.playing === device.playing) return clock;
  return { reported: device.position, track, playing: device.playing, position: same ? clockPosition(clock, now) : device.position, at: now };
}

// Stelle und Dauer des laufenden Titels als kleiner Speicher neben React. set() nimmt nur, was sich ändert, und meldet
// sich nur bei einer echten Änderung; get() liefert zwischen zwei Änderungen dasselbe Objekt (useSyncExternalStore).
export function createProgress(start = {}) {
  let now = { position: 0, duration: 0, ...start };
  const listeners = new Set();
  return {
    get: () => now,
    set(part) {
      const next = { ...now, ...part };
      if (Object.is(next.position, now.position) && Object.is(next.duration, now.duration)) return;
      now = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
