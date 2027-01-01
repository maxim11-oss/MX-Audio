// Was tun, wenn ein Titel nicht weiterspielt? Reine Entscheidungen ohne Oberfläche (getestet in test/playTrouble.test.js);
// ausgeführt werden sie in player.jsx.
//
// Zwei Ursachen, zwei Antworten: Ist das Netz oder der Server weg, hilft Warten und ein neuer Versuch an derselben
// Stelle. Ist die Datei kaputt oder gelöscht, hilft er nie: dann geht es mit dem nächsten Titel weiter.

// Pausen vor den neuen Versuchen (Funkloch, Server startet neu). Danach geht es im letzten Abstand weiter: Ein Funkloch
// im Zug dauert oft länger als eine Minute, und die Musik soll danach von selbst weiterlaufen.
export const RETRY_MS = [1000, 3000, 8000, 15000, 30000];
// Nach gut einer halben Stunde ohne Netz ist Schluss, sonst hielte die App das Handy für immer wach
export const MAX_TRIES = 64;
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

// wants: soll gerade gespielt werden? hasNext: gibt es einen Titel danach? last: kind der vorigen Störung dieses Titels.
// „unclear“ heißt erst beim zweiten Mal hintereinander „Datei kaputt“: Kommt der Server genau zwischen dem gescheiterten
// Versuch und der Nachfrage zurück, sah ein heiler Titel kaputt aus und wurde übersprungen (14.12., Oberflächentest
// „nach kurzem Ausfall“ unter Last)
export function nextStep({ kind, wants, tries = 0, skips = 0, hasNext = false, last = null }) {
  if (!wants) return { action: 'stop' };
  if (kind === 'network') return tries < MAX_TRIES ? { action: 'retry', delay: RETRY_MS[Math.min(tries, RETRY_MS.length - 1)] } : { action: 'stop' };
  if (kind === 'unclear' && last !== 'unclear') return { action: 'retry', delay: RETRY_MS[0] };
  return hasNext && skips < MAX_SKIPS ? { action: 'skip', delay: 1500 } : { action: 'stop' };
}

// ── Stillstand: „spielt“, Daten sind da, aber die Zeit steht ──
// Hängt die Audiokette (Web Audio) oder das Deck selbst, meldet das Element weder „waiting“ noch einen Fehler: Es
// steht auf Abspielen, hat genug Daten (readyState 4) und bleibt trotzdem stumm an derselben Stelle (11.12.: mehrere
// Titel minutenlang bei 0:00, bis von Hand weitergeschaltet wurde). So lange darf die Zeit stehen:
export const FROZEN_MS = 4000;

// Soll der Wächter hinschauen? Nur wenn gespielt werden soll und das Element genug Daten hat. Lädt es noch, ist das
// ein Hänger beim Laden (watchStall in useTrouble.js); kurz vor dem Ende darf die Zeit stehen.
export function frozenWatch({ wants, retrying, video, paused, ended, seeking, hasSrc, readyState, currentTime, duration }) {
  if (!wants || retrying || video || paused || ended || seeking || !hasSrc || readyState < 3) return false;
  return !(Number.isFinite(duration) && duration - currentTime < 0.5);
}

// ── Hänger beim Nachladen: „spielt“, wartet auf Daten, und es kommt nichts ──
// 12.12. (PC eines Freundes, Windows): Der Anfang kam aus Chromiums Zwischenspeicher, kurz vor dem Ende brauchte das Deck den
// Rest, und der kam minutenlang nicht. Der Wächter über „waiting“ (watchStall) greift nur, wenn das Element das
// Ereignis meldet, und nur einmal. Dieser schaut auf die Uhr: steht die Zeit so lange, obwohl das Deck auf Daten
// wartet, wird an derselben Stelle neu geladen.
export const LOAD_STUCK_MS = 15000;

// Wartet das Deck auf Daten, obwohl gespielt werden soll? (Gegenstück zu frozenWatch, das nur bei vollen Daten schaut)
export function loadStuckWatch({ wants, retrying, video, paused, ended, seeking, hasSrc, readyState }) {
  return Boolean(wants && !retrying && !video && !paused && !ended && !seeking && hasSrc && readyState < 3);
}

// Nach einem erneuten Laden setzt der Player die alte Position. Bleibt genau dieser
// Sprung hängen, endet „seeking“ nie. Erst nach LOAD_STUCK_MS ohne Bewegung eingreifen.
export function seekStuckWatch(state) {
  return state.seeking && loadStuckWatch({ ...state, seeking: false });
}

// Was tun, wenn die Zeit seit FROZEN_MS steht? contextState: Zustand des AudioContext (null ohne Web Audio).
// Ruht die Kette (suspended, interrupted), hilft nur Wecken, Neuladen nicht. Läuft sie, hängt das Deck: an derselben
// Stelle neu laden wie nach einem Netz-Aussetzer.
export function frozenStep(contextState) {
  return contextState && contextState !== 'running' && contextState !== 'closed' ? 'resume' : 'reload';
}

// Ohne Verbindung: der nächste Titel, der ohne Netz spielt (heruntergeladen), sonst -1. Mit wrap auch von vorn.
export function nextPlayable(queue, index, playable, wrap = false) {
  for (let i = index + 1; i < queue.length; i++) if (playable(queue[i])) return i;
  if (wrap) for (let i = 0; i < index; i++) if (playable(queue[i])) return i;
  return -1;
}
