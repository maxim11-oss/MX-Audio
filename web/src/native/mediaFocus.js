// Was Benachrichtigung und Sperrbildschirm zeigen: die eigene Wiedergabe oder, solange sie läuft, die eines anderen
// Geräts (MX Connect). Beide melden hier ihren Stand; das andere Gerät geht vor, danach steht wieder der eigene da.
//   showTrack(track, artwork), showState({ state, playing, position, duration, remote }): geben es an Android weiter
//   hidden(): ob die App im Hintergrund ist
export function createMediaFocus({ showTrack, showState, hidden }) {
  let own = { track: null, artwork: null, playing: false, position: 0, duration: 0 };
  let ownActions = {};
  let remote = null;
  // Steht die Benachrichtigung? Im Hintergrund darf Android sie nicht neu starten (Absturz), nur weiterführen
  let up = false;

  function putState() {
    const now = remote || own;
    const state = !now.track ? 'none' : now.playing ? 'playing' : 'paused';
    // Nur für ein anderes Gerät: Die eigene Wiedergabe startet auch im Hintergrund (der Titelwechsel läuft schon)
    if (remote && state !== 'none' && !up && hidden()) return;
    up = state !== 'none';
    showState({ state, playing: now.playing, position: now.position, duration: now.duration, remote: Boolean(remote) });
  }

  return {
    setActions(next) {
      ownActions = next;
    },
    setTrack(track, artwork) {
      if (!track) return;
      own.shown = track;
      own.artwork = artwork;
      if (!remote) showTrack(track, artwork);
    },
    setState({ track, playing, position, duration }) {
      own = { ...own, track, playing, position, duration };
      if (!remote) putState();
    },
    // next: { key, track, artwork, playing, position, duration, actions } oder null (nichts woanders)
    setRemote(next) {
      const before = remote;
      if (!before && !next) return;
      remote = next;
      if (!next) {
        if (own.shown) showTrack(own.shown, own.artwork);
        putState();
        return;
      }
      if (before?.key !== next.key) showTrack(next.track, next.artwork);
      putState();
    },
    run(action, details) {
      (remote ? remote.actions : ownActions)[action]?.(details);
    },
  };
}
