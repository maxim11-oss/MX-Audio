// Ein umgewandelter Titel als Quelle für ein <audio>-Deck.
//
// Jellyfin rechnet die MP3 erst beim Abspielen aus: Der Strom hat keine Länge und lässt sich nicht ab einer Stelle
// anfordern. Direkt im Deck hieße das falsche Dauer, kein Springen, und nach einem Funkloch finge der Titel von vorn an.
// Deshalb sammelt hier eine MediaSource die Stücke: Die Dauer kommt aus den Angaben zum Titel, ein Sprung oder ein
// Abriss holt den Rest ab genau dieser Stelle (startTimeTicks), und das Deck merkt davon nichts.

export const MP3 = 'audio/mpeg';
export const convertSupported = () => typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(MP3);

// So weit voraus laden (Sekunden): fast jeder Titel liegt damit nach kurzer Zeit ganz im Puffer und übersteht ein Funkloch
const AHEAD = 300;
// Neuer Anlauf nach einem Abriss (ms), der letzte Wert wiederholt sich. Ein Netzwechsel stößt sofort an (kick).
const RETRY = [500, 1500, 4000, 8000, 15000];
// Ein Abschnitt beginnt etwas früher, damit der Dekoder an der gewünschten Stelle schon eingeschwungen ist
const RUN_IN = 0.25;
// So viele Takte Stille stellt der MP3-Kodierer (LAME) jedem Abschnitt voran; ohne Ausgleich klaffte am Anfang eine Lücke
const ENCODER_DELAY = 1105 / 44100;
// Fehlt am Ende mehr als das, ist der Strom abgerissen und nicht zu Ende
const END_SLACK = 1.5;
// So oft darf Jellyfin selbst am Umwandeln scheitern (Status 500), bevor es als „geht nicht“ gilt
const MAX_REFUSED = 2;

// Kommt so lange kein Byte, gilt die Verbindung als tot: Nach einem Netzwechsel meldet das niemand von selbst
const SILENT_MS = 20000;
function within(promise) {
  let timer;
  const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('stumm')), SILENT_MS)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

const AWAY = new Set([408, 429, 502, 503, 504]);

// deck: das <audio>, dem die Quelle gehört. urlFrom(sekunden): Adresse eines neuen Stroms ab dieser Stelle.
// seconds: Länge des Titels (0: unbekannt). at: Startstelle. trim: am Ende auf die Länge schneiden (verlustfreie Quelle).
// eager: gleich laden (Vorladen), sonst erst, wenn gespielt werden soll. load: Netzabruf (für Tests)
export function createConvertedSource({ deck, urlFrom, seconds = 0, at = 0, trim = false, eager = false, load = fetch }) {
  const media = new MediaSource();
  const src = URL.createObjectURL(media);
  let buffer = null;
  let started = eager;
  let closed = false;
  let failed = null;
  // Jeder Abschnitt hat seine Nummer; ein Sprung macht alle älteren ungültig
  let turn = 0;
  let abort = null;
  let loading = false;
  let total = seconds;
  let tries = 0;
  let refused = 0;
  let wake = null;
  let shortEnd = -1;
  // Bis hierhin hat der laufende Abschnitt geschrieben
  let writing = 0;

  const rangeAt = (time) => {
    const ranges = buffer?.buffered;
    for (let i = 0; i < (ranges?.length || 0); i++) if (time >= ranges.start(i) - 0.1 && time < ranges.end(i)) return { start: ranges.start(i), end: ranges.end(i) };
    return null;
  };
  // Vor den ersten Daten kennt das Deck nur die Startstelle
  const here = () => (deck.readyState > 0 ? deck.currentTime : deck.currentTime || at);
  const wanted = () => started || !deck.paused;
  const settled = () => new Promise((resolve) => (buffer.updating ? buffer.addEventListener('updateend', resolve, { once: true }) : resolve()));
  // Wartet höchstens ms, kick() und jede Bewegung im Deck wecken früher
  const pause = (ms) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  async function append(bytes, mine) {
    for (;;) {
      await settled();
      if (closed || mine !== turn) return false;
      try {
        buffer.appendBuffer(bytes);
        await settled();
        return !closed && mine === turn;
      } catch (error) {
        if (error?.name !== 'QuotaExceededError') throw error;
        // Voll: Gehörtes wegwerfen, sonst warten, bis das Deck weiter ist
        const old = here() - 20;
        if (buffer.buffered.length && buffer.buffered.start(0) < old - 1) buffer.remove(0, old);
        else await pause(2000);
      }
    }
  }

  function finish() {
    if (closed || media.readyState !== 'open' || buffer.updating) return;
    media.endOfStream();
    if (Number.isFinite(media.duration)) total = media.duration;
  }

  function fail(reason) {
    failed = reason;
    abort?.abort();
    // Das Deck meldet daraufhin einen Fehler; was er bedeutet, sagt state() (useTrouble.js)
    if (!closed && media.readyState === 'open' && !buffer.updating) media.endOfStream('decode');
  }

  // Ein Strom ab from. join: schließt an Vorhandenes an (nahtlos, ohne Vorlauf zu behalten)
  async function stream(from, join, mine) {
    abort?.abort();
    abort = new AbortController();
    const { signal } = abort;
    const begin = Math.max(0, from - RUN_IN);
    const res = await within(load(urlFrom(begin), { signal }));
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      throw Object.assign(new Error(`Status ${res.status}`), { status: res.status });
    }
    if (!/^audio\//.test(res.headers.get('content-type') || MP3)) throw new Error('keine Musik');
    await settled();
    if (closed || mine !== turn) return;
    // Nach endOfStream öffnet erst das Setzen der Stelle die Quelle wieder, vorher wäre abort() ein Fehler
    if (media.readyState === 'ended') buffer.timestampOffset = 0;
    buffer.abort();
    buffer.appendWindowStart = 0;
    buffer.appendWindowEnd = trim && seconds > 0 ? seconds : Infinity;
    buffer.appendWindowStart = join ? from : begin;
    buffer.timestampOffset = begin - ENCODER_DELAY;
    const reader = res.body.getReader();
    let end = from;
    for (;;) {
      const { done, value } = await within(reader.read());
      if (closed || mine !== turn) return;
      if (done) break;
      if (!(await append(value, mine))) return;
      const now = rangeAt(end);
      if (now && now.end > end) {
        end = now.end;
        writing = end;
        tries = 0;
        refused = 0;
      }
      // Weit genug voraus, oder gerade gar nicht gewünscht: nicht weiterlesen, Jellyfin wartet dann mit
      while (!closed && mine === turn && end - here() > AHEAD) await pause(2000);
      if (closed || mine !== turn) return;
    }
    // Zu kurz heißt abgerissen. Kommt beim zweiten Mal wieder nichts dazu, ist der Titel wirklich kürzer als angegeben.
    if (total > 0 && end < total - END_SLACK && end - shortEnd > 0.5) {
      shortEnd = end;
      throw new Error('zu kurz');
    }
    total = end;
  }

  // Lädt ab from, bis der Titel zu Ende ist; nach einem Abriss ab dem Ende des Gepufferten
  async function fill(from, join) {
    const mine = ++turn;
    abort?.abort();
    wake?.();
    loading = true;
    tries = 0;
    for (;;) {
      try {
        await stream(from, join, mine);
        if (closed || mine !== turn) return;
        loading = false;
        await settled();
        ensure();
        return;
      } catch (error) {
        if (closed || mine !== turn) return;
        const status = error?.status;
        if (status && !AWAY.has(status)) {
          refused += 1;
          if (status < 500 || refused >= MAX_REFUSED) {
            loading = false;
            fail('refused');
            return;
          }
        }
        await pause(RETRY[Math.min(tries, RETRY.length - 1)]);
        tries += 1;
        // Angehalten: erst beim Weiterspielen wieder versuchen, ein Funkloch soll in der Pause keinen Akku kosten
        while (!closed && mine === turn && !wanted()) await pause(60000);
        if (closed || mine !== turn) return;
        const have = rangeAt(from);
        if (have) {
          from = have.end - 0.02;
          join = true;
        }
      }
    }
  }

  // Fehlt an der aktuellen Stelle etwas, das niemand mehr holt? Nach Sprüngen, beim Warten und am Ende eines Abschnitts
  function ensure() {
    if (closed || failed || !buffer || !wanted()) return;
    const time = here();
    const have = rangeAt(time);
    if (have && total > 0 && have.end >= total - 0.15) {
      if (!loading) finish();
      return;
    }
    // Der laufende Abschnitt schreibt genau hier weiter
    if (loading && (have ? writing <= have.end + 0.1 && writing >= have.start - 0.1 : Math.abs(writing - time) < 1)) return;
    writing = have ? have.end : time;
    fill(have ? have.end - 0.02 : time, Boolean(have));
  }

  const onPlay = () => {
    wake?.();
    ensure();
  };
  const onSeeking = () => ensure();
  const onWaiting = () => ensure();

  media.addEventListener('sourceopen', () => {
    if (buffer) return;
    buffer = media.addSourceBuffer(MP3);
    if (seconds > 0) media.duration = seconds;
    ensure();
  });
  const close = () => {
    if (closed) return;
    closed = true;
    abort?.abort();
    wake?.();
    deck.removeEventListener('play', onPlay);
    deck.removeEventListener('seeking', onSeeking);
    deck.removeEventListener('waiting', onWaiting);
    URL.revokeObjectURL(src);
  };
  // Das Deck bekommt eine andere Quelle oder wird geleert: aufhören zu laden
  media.addEventListener('sourceclose', close);
  deck.addEventListener('play', onPlay);
  deck.addEventListener('seeking', onSeeking);
  deck.addEventListener('waiting', onWaiting);

  return {
    src,
    close,
    // Das Netz ist (wieder) da: Ein Strom über das alte Netz kommt nicht mehr, ein wartender Versuch läuft sofort
    kick() {
      if (closed || failed || !loading) return;
      const have = rangeAt(here());
      tries = 0;
      writing = have ? have.end : here();
      fill(have ? have.end - 0.02 : here(), Boolean(have));
    },
    failed: () => failed,
  };
}
