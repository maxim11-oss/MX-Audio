// Was Benachrichtigung und Sperrbildschirm zeigen: die eigene Wiedergabe oder, solange sie läuft, die eines anderen
// Geräts (MX Connect). Beide melden hier ihren Stand; das andere Gerät geht vor, danach steht wieder der eigene da.
//   showTrack(track, artwork), showState({ state, playing, position, duration, remote }): geben es an Android weiter
//   hidden(): ob die App im Hintergrund ist; now(): Uhr in Millisekunden
export function createMediaFocus({ showTrack, showState, hidden, now: clock = () => performance.now() }) {
  let own = { track: null, artwork: null, playing: false, position: 0, duration: 0 };
  let ownActions = {};
  let remote = null;
  // Steht die Benachrichtigung? Im Hintergrund darf Android sie nicht neu starten (Absturz), nur weiterführen
  let up = false;
  // Wann die Stelle gemeldet wurde: Wer sie später noch einmal zeigt, rechnet die Zeit seitdem dazu
  let ownAt = 0;
  let remoteAt = 0;

  function putState() {
    const now = remote || own;
    const state = !now.track ? 'none' : now.playing ? 'playing' : 'paused';
    // Nur für ein anderes Gerät: Die eigene Wiedergabe startet auch im Hintergrund (der Titelwechsel läuft schon)
    if (remote && state !== 'none' && !up && hidden()) return;
    up = state !== 'none';
    const since = now.playing ? Math.max(0, clock() - (remote ? remoteAt : ownAt)) / 1000 : 0;
    showState({ state, playing: now.playing, position: (now.position || 0) + since, duration: now.duration, remote: Boolean(remote) });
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
      ownAt = clock();
      if (!remote) putState();
    },
    // next: { key, track, artwork, playing, position, duration, actions } oder null (nichts woanders)
    setRemote(next) {
      const before = remote;
      if (!before && !next) return;
      remote = next;
      remoteAt = clock();
      if (!next) {
        if (own.shown) showTrack(own.shown, own.artwork);
        putState();
        return;
      }
      if (before?.key !== next.key) showTrack(next.track, next.artwork);
      putState();
    },
    // Android ließ die Benachrichtigung im Hintergrund nicht starten: beim nächsten Öffnen noch einmal (reopened)
    refused() {
      up = false;
    },
    reopened() {
      if (!up && (remote || own).track) putState();
    },
    // Kopfhörer abgezogen: nur anhalten, was aus diesem Gerät kommt, nie ein anderes
    pauseOwn() {
      if (own.playing) ownActions.pause?.();
    },
    run(action, details) {
      (remote ? remote.actions : ownActions)[action]?.(details);
    },
  };
}

// Stelle für Benachrichtigung und Sperrbildschirm in Sekunden. Das Plugin gibt nur eine geänderte Stelle an Android
// weiter: Beginnt nach einem Titel der nächste, steht beide Male 0 da, und der Balken liefe beim alten Titel weiter.
// Deshalb weicht eine gleiche Stelle um eine Millisekunde ab.
export function createPosition() {
  let last = -1;
  return (position, duration) => {
    const end = Math.floor(duration * 1000);
    let at = Math.min(Math.max(Math.round(position * 1000), 0), end);
    if (at === last) at += at < end ? 1 : -1;
    last = at;
    return at / 1000;
  };
}
