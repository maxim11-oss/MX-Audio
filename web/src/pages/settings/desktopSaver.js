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

// request('GET') holt den Stand, request('PUT', patch) speichert; set(stand) zeigt ihn; fail(fehler) meldet ein Scheitern.
// Angezeigt wird immer: zuletzt bestätigter Serverstand plus die noch laufenden Änderungen (in Reihenfolge).
// Ein Fehler nimmt nur seine eigene Änderung heraus; ein neuerer Vorgang desselben Schlüssels bleibt darüber stehen.
export function createDesktopSaver({ request, set, fail }) {
  let confirmed = null;
  let applied = 0;
  let seq = 0;
  const running = new Map();
  // je Schlüssel: Nummer des neuesten bestätigten Vorgangs
  const keyApplied = {};
  const view = () => {
    if (confirmed === null && !running.size) return null;
    let next = confirmed;
    for (const patch of running.values()) next = mergeDesktop(next, patch);
    return next;
  };
  // Nie null anzeigen: ohne bestätigten Stand und ohne laufende Änderung bleibt die Anzeige, wie sie ist
  const render = () => {
    const next = view();
    if (next !== null) set(next);
  };
  const settle = (id, patch, answer) => {
    running.delete(id);
    if (answer !== undefined) {
      if (id > applied) {
        applied = id;
        confirmed = answer;
      } else {
        // Ältere Antwort nach einer neueren: nur Schlüssel übernehmen, die kein neuerer Vorgang bestätigt hat
        for (const key of Object.keys(patch)) {
          if ((keyApplied[key] || 0) < id) confirmed = mergeDesktop(confirmed, { [key]: patch[key] });
        }
      }
      for (const key of Object.keys(patch)) keyApplied[key] = Math.max(keyApplied[key] || 0, id);
    }
    render();
  };
  const self = {
    save(patch) {
      const id = ++seq;
      running.set(id, patch);
      render();
      return request('PUT', patch)
        .then((answer) => settle(id, patch, answer ?? {}))
        .catch((err) => {
          settle(id, patch);
          if (confirmed === null && !running.size) self.refresh();
          fail(err);
        });
    },
    // Stand nachfragen; gilt nicht, wenn inzwischen gespeichert wurde oder wird
    refresh() {
      const at = seq;
      return request('GET')
        .then((answer) => {
          if (at !== seq || running.size) return;
          confirmed = answer;
          render();
        })
        .catch(() => {});
    },
  };
  return self;
}
