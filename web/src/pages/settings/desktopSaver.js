// Programmeinstellungen (/desktop): optimistisch setzen, bei Fehler auf den letzten bestätigten Stand zurück.
// Eine ältere Antwort darf einen neueren Wert nicht überschreiben (Zähler seq). Ohne React, damit testbar.
export function mergeDesktop(current, patch) {
  const base = current || {};
  return {
    ...base,
    ...patch,
    discord: patch.discord ? { ...base.discord, ...patch.discord } : base.discord,
    remote: patch.remote ? { ...base.remote, ...patch.remote } : base.remote,
  };
}

// request('GET') holt den Stand, request('PUT', patch) speichert; set(stand) zeigt ihn; fail(fehler) meldet ein Scheitern
export function createDesktopSaver({ request, set, fail }) {
  let state = null;
  let confirmed = null;
  let seq = 0;
  let applied = 0;
  let pending = 0;
  const show = (next) => {
    state = next;
    set(next);
  };
  return {
    save(patch) {
      const id = ++seq;
      pending++;
      show(mergeDesktop(state, patch));
      return request('PUT', patch)
        .then((answer) => {
          if (id > applied) {
            applied = id;
            confirmed = answer;
          }
          if (id === seq) show(answer);
        })
        .catch((err) => {
          // Nur der neueste Versuch rollt zurück; ein älterer wird vom neueren überholt
          if (id === seq) show(confirmed);
          fail(err);
        })
        .finally(() => {
          pending--;
        });
    },
    // Stand nachfragen; gilt nicht, wenn inzwischen gespeichert wurde oder wird
    refresh() {
      const at = seq;
      return request('GET')
        .then((answer) => {
          if (at !== seq || pending) return;
          confirmed = answer;
          show(answer);
        })
        .catch(() => {});
    },
  };
}
