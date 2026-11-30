// Was tun, wenn ein Titel nicht weiterspielt? Reine Entscheidungen ohne Oberfläche (getestet in test/playTrouble.test.js);
// ausgeführt werden sie in player.jsx.
//
// Zwei Ursachen, zwei Antworten: Ist das Netz oder der Server weg, hilft Warten und ein neuer Versuch an derselben
// Stelle. Ist die Datei kaputt oder gelöscht, hilft er nie: dann geht es mit dem nächsten Titel weiter.

// Pausen vor den neuen Versuchen, zusammen rund eine Minute (Funkloch, Server startet neu)
export const RETRY_MS = [1000, 3000, 8000, 15000, 30000];
// Nach so vielen kaputten Titeln in Folge anhalten, statt durch die ganze Warteschlange zu springen
export const MAX_SKIPS = 3;
// So lange darf ein Titel ohne ein einziges neues Byte hängen
export const STALL_MS = 20000;

// code: MediaError.code (2 Netz, 3 nicht lesbar, 4 nicht unterstützt). status: was der Server auf eine kurze Nachfrage
// antwortet, null ohne Antwort. Ergebnis: 'network', 'file' oder 'unclear' (der Server liefert, der Titel spielt nicht). Code 4 meldet der Browser auch bei 404 und 502, deshalb zählt dort der Status.
export function troubleKind(code, status) {
  if (code === 2 || status === null || status === undefined) return 'network';
  if (status === 408 || status === 429 || status >= 500) return 'network';
  // Der Server liefert jetzt: War es nur ein Aussetzer, klappt der nächste Versuch; sonst ist die Datei nicht lesbar
  return status < 300 ? 'unclear' : 'file';
}

// wants: soll gerade gespielt werden? hasNext: gibt es einen Titel danach?
export function nextStep({ kind, wants, tries = 0, skips = 0, hasNext = false }) {
  if (!wants) return { action: 'stop' };
  if (kind === 'network') return tries < RETRY_MS.length ? { action: 'retry', delay: RETRY_MS[tries] } : { action: 'stop' };
  if (kind === 'unclear' && tries === 0) return { action: 'retry', delay: RETRY_MS[0] };
  return hasNext && skips < MAX_SKIPS ? { action: 'skip', delay: 1500 } : { action: 'stop' };
}

// Ohne Verbindung: der nächste Titel, der ohne Netz spielt (heruntergeladen), sonst -1. Mit wrap auch von vorn.
export function nextPlayable(queue, index, playable, wrap = false) {
  for (let i = index + 1; i < queue.length; i++) if (playable(queue[i])) return i;
  if (wrap) for (let i = 0; i < index; i++) if (playable(queue[i])) return i;
  return -1;
}
