// Warteschlange der Downloads: Wer kommt als Nächstes, was wird erneut versucht, was lädt nur im WLAN?
// Reine Funktionen (getestet in test/downloadQueue.test.js), benutzt in offline.js.
//   Auftrag: { track, sets, manual, busy, tries, at }   at: frühestens dann wieder versuchen (Date.now)

// So oft wird ein einzelner Titel versucht, bevor er bis zum nächsten Abgleich liegen bleibt
export const MAX_TRIES = 4;

// Der nächste Auftrag: Selbst Angetipptes zuerst, damit es nicht hinter hunderten Favoriten wartet. wifiOnly: Gerade
// gilt „nur im WLAN“ und das Gerät ist im Mobilfunk; dann lädt nur Angetipptes, der Rest bleibt stehen.
//  job: Auftrag oder null, wait: sonst Millisekunden bis zum nächsten fälligen Versuch (null: nichts wartet auf die Uhr)
export function nextJob(queue, { wifiOnly = false, now = Date.now() } = {}) {
  let auto = null;
  let wait = null;
  for (const job of queue) {
    if (job.busy || (wifiOnly && !job.manual)) continue;
    if (job.at > now) wait = Math.min(wait ?? Infinity, job.at - now);
    else if (job.manual) return { job, wait: null };
    else auto ??= job;
  }
  return { job: auto, wait: auto ? null : wait };
}

// Nach einem Fehlschlag: true, wenn der Auftrag in der Schlange bleibt und nach delay noch einmal drankommt
export function tryAgain(job, delay, now = Date.now()) {
  job.tries = (job.tries || 0) + 1;
  if (job.tries >= MAX_TRIES) return false;
  job.at = now + delay;
  return true;
}

// Titel, die eine per Knopf geladene Sammlung erst später bekommen hat (neu in der Playlist): Die hat niemand
// angetippt, sie laden wie alles Automatische. before: Sammlung bisher, ids: Titel jetzt, has(id): schon geladen
export function addedLater(before, ids, has) {
  if (!before) return [];
  const known = new Set(before.ids);
  const later = new Set(before.later);
  return ids.filter((id) => !has(id) && (!known.has(id) || later.has(id)));
}
