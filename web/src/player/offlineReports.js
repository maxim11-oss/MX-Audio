import { ACCOUNT_KEY, LATER_KEY, storedList, storedText } from './storage.js';

// 409: nicht angemeldet oder mit einem anderen Konto als dem des Eintrags (server/music.js)
export const temporary = (status) => !status || [401, 403, 408, 409, 429].includes(status) || status >= 500;

// Der Player kann während der Übertragung neu eingehängt werden. Auch dann nur ein Sender.
let pending;
// Bestätigter Beginn, der sich nicht speichern ließ (Speicher voll): Ohne diese Notiz ginge er jede Minute neu hinaus,
// und Jellyfin zählte jedes Mal eine Wiedergabe.
let begun = null;
export function flushReports(send, heard, online) {
  if (!online()) return;
  if (!pending) pending = drain(send, heard, online).finally(() => { pending = null; });
  return pending;
}

// Gesendet wird nur, was zum angemeldeten Konto gehört; anderes wartet, bis dieses Konto wieder da ist.
// Fortschritt je Eintrag sichern. Ein fehlgeschlagenes Ende braucht keinen zweiten Start.
async function drain(send, heard, online) {
  while (online()) {
    const account = storedText(ACCOUNT_KEY);
    const at = account ? storedList(LATER_KEY).findIndex((one) => one?.account === account) : -1;
    if (at < 0) return;
    const entry = storedList(LATER_KEY)[at];
    const { started, ...body } = entry;
    const same = () => JSON.stringify(storedList(LATER_KEY)[at]) === JSON.stringify(entry);
    const update = (replacement) => {
      if (!same()) return false;
      const current = storedList(LATER_KEY);
      current.splice(at, 1, ...replacement);
      try {
        localStorage.setItem(LATER_KEY, JSON.stringify(current));
        return true;
      } catch {
        return false;
      }
    };
    if (body.positionMs > 0) {
      try {
        if (!started && begun !== JSON.stringify(entry)) {
          await send('start', { ...body, positionMs: 0 });
          if (update([{ ...body, started: true }])) entry.started = true;
          else if (same()) begun = JSON.stringify(entry);
          else return;
        }
        await send('stop', body);
      } catch (error) {
        if (temporary(error.status) || !update([])) return;
        continue;
      }
      if (!update([])) return;
      begun = null;
      heard(body.itemId);
    } else if (!update([])) return;
  }
}
