import { Transform } from 'node:stream';

// ── Cover-Kennung im Audiostrom entschärfen ──────────────────
// Chromium startet einen Song erst, wenn FFmpeg die Spuren kennt. Ein eingebettetes Cover meldet FFmpeg als Videospur
// (attached_pic), und für diese Spur kommen nie Bilder: avformat_find_stream_info liest dann bis zur vollen Probegröße
// (5 MB), bei LAN-Tempo hunderte Millisekunden bis zum Ton. Darum wird im durchgereichten Strom die Kennung des
// Bildes umbenannt (ein Byte, gleiche Länge): FLAC PICTURE → PADDING, ID3 APIC → XPIC, MP4 covr → xovr, Ogg
// METADATA_BLOCK_PICTURE → XETADATA_BLOCK_PICTURE (mit neuer Seiten-CRC). Länge und Offsets bleiben gleich, also
// stimmen Content-Length, Range und Content-Range weiter. Alles Unbekannte oder Unplausible geht unverändert durch.

// Beim Laden nichts von Node anfassen: Am Handy steckt diese Datei im Paket der Oberfläche, dort gibt es kein Buffer
// (0.10.4: der ganze Server-Teil lud nicht, die App zeigte nur „offline“). Gebraucht wird sie nur am PC.
const EMPTY = typeof Buffer === 'function' ? Buffer.alloc(0) : null;
const BAIL = new Error('Kopf nicht lesbar');
const need = (total) => ({ k: 0, n: total });
const skip = (n) => ({ k: 1, n });

// Der Leser arbeitet als Generator über dem Strom: need(n) hält Bytes zurück, bis das Fenster n Bytes lang ist, und
// gibt das Fenster zum Ändern her; skip(n) gibt das Fenster frei und reicht n weitere Bytes sofort durch. Zurückgehalten
// wird also nur, was gerade gelesen wird (ein paar Bytes, bei Ogg eine Seite).
class Machine {
  constructor(make, base) {
    this.base = base; // absoluter Offset des ersten Bytes im Fenster
    this.win = EMPTY;
    this.out = [];
    this.done = false;
    this.left = 0;
    this.op = null;
    this.gen = make(this);
    this.run(undefined);
  }

  // absoluter Offset des nächsten noch nicht gelesenen Bytes
  at() {
    return this.base + this.win.length;
  }

  release() {
    if (this.win.length) this.out.push(this.win);
    this.base += this.win.length;
    this.win = EMPTY;
  }

  finish() {
    this.done = true;
    this.release();
  }

  run(value) {
    for (;;) {
      let r;
      try {
        r = this.gen.next(value);
      } catch {
        return this.finish();
      }
      if (r.done) return this.finish();
      const op = (this.op = r.value);
      if (op.k === 1) {
        if (!(op.n >= 0)) return this.finish();
        this.release();
        this.left = op.n;
        if (op.n === 0) {
          value = undefined;
          continue;
        }
        return;
      }
      if (this.win.length >= op.n) {
        value = this.win;
        continue;
      }
      return;
    }
  }

  push(chunk) {
    this.out = [];
    let data = chunk;
    while (data.length) {
      if (this.done) {
        this.out.push(data);
        break;
      }
      if (this.op.k === 1) {
        const n = Math.min(this.left, data.length);
        this.out.push(n === data.length ? data : data.subarray(0, n));
        data = data.subarray(n);
        this.left -= n;
        this.base += n;
        if (this.left === 0) this.run(undefined);
      } else {
        const n = Math.min(this.op.n - this.win.length, data.length);
        this.win = this.win.length ? Buffer.concat([this.win, data.subarray(0, n)]) : Buffer.from(data.subarray(0, n));
        data = data.subarray(n);
        if (this.win.length === this.op.n) this.run(this.win);
      }
    }
    return this.out;
  }

  end() {
    this.out = [];
    this.release();
    return this.out;
  }
}

// ── FLAC ─────────────────────────────────────────────────────
// Metadatenblöcke: 1 Byte (Last-Bit, Typ) + 3 Byte Länge. Typ 6 (PICTURE) wird 1 (PADDING).
function* flac(m) {
  let o = 4; // hinter "fLaC"
  for (let blocks = 0; blocks < 1024; blocks++) {
    const w = yield need(o + 4);
    const type = w[o] & 0x7f;
    const last = w[o] & 0x80;
    if (type === 127) throw BAIL;
    const end = m.base + o + 4 + w.readUIntBE(o + 1, 3);
    if (type === 6) w[o] = last | 1;
    o = 0;
    yield skip(end - m.at());
    if (last) return;
  }
}

// ── ID3v2 (MP3, auch vor FLAC) ───────────────────────────────
const syncsafe = (w, i) => {
  if ((w[i] | w[i + 1] | w[i + 2] | w[i + 3]) & 0x80) throw BAIL;
  return (w[i] << 21) | (w[i + 1] << 14) | (w[i + 2] << 7) | w[i + 3];
};

function* id3(m) {
  for (let tags = 0; tags < 4; tags++) {
    let w = yield need(4);
    if (w.toString('latin1', 0, 4) === 'fLaC') return yield* flac(m);
    if (w.toString('latin1', 0, 3) !== 'ID3') return;
    w = yield need(10);
    const major = w[3];
    const flags = w[5];
    const footer = major === 4 && flags & 0x10 ? 10 : 0;
    const tagEnd = m.base + 10 + syncsafe(w, 6) + footer;
    // Unsynchronisation oder unbekannte Version: Tag unverändert lassen
    if (flags & 0x80 || major < 2 || major > 4) {
      yield skip(tagEnd - m.at());
      continue;
    }
    yield skip(0);
    if (flags & 0x40 && major >= 3) {
      // erweiterter Header: v2.4 zählt sein Größenfeld mit, v2.3 nicht
      w = yield need(4);
      const size = major === 4 ? syncsafe(w, 0) : w.readUInt32BE(0) + 4;
      if (size < 4) throw BAIL;
      yield skip(size - 4);
    }
    const idLen = major === 2 ? 3 : 4;
    const headLen = major === 2 ? 6 : 10;
    const framesEnd = tagEnd - footer;
    while (m.at() + headLen <= framesEnd) {
      w = yield need(headLen);
      if (w[0] === 0) break; // Füllbytes
      const size = major === 2 ? w.readUIntBE(3, 3) : major === 3 ? w.readUInt32BE(4) : syncsafe(w, 4);
      const end = m.base + headLen + size;
      if (end > framesEnd) throw BAIL;
      const id = w.toString('latin1', 0, idLen);
      if (id === 'APIC' || id === 'PIC') w[0] = 0x58;
      yield skip(end - m.at());
    }
    yield skip(tagEnd - m.at());
  }
}

// ── MP4 / M4A ────────────────────────────────────────────────
// moov → udta → meta (FullBox) → ilst → covr. Die Anfänge der Top-Level-Atome werden je Datei gemerkt, damit eine
// spätere Range-Anfrage (moov hinter mdat) dort wieder ansetzen kann.
const KNOWN_KEYS = 500;
const KNOWN_ATOMS = 256;
const known = new Map();

function noteAtom(memory, key, offset) {
  if (key === undefined) return;
  let set = memory.get(key);
  if (!set) {
    set = new Set();
    memory.set(key, set);
    if (memory.size > KNOWN_KEYS) memory.delete(memory.keys().next().value);
  }
  if (set.size < KNOWN_ATOMS) set.add(offset);
}

// Liest die Kindatome bis end. Ist handlers[typ] gesetzt, übernimmt es das Atom (Fenster = dessen Kopf).
function* walk(m, end, handlers, onBox) {
  while (m.at() + 8 <= end) {
    let w = yield need(8);
    const start = m.base;
    let size = w.readUInt32BE(0);
    let head = 8;
    if (size === 1) {
      w = yield need(16);
      const big = w.readBigUInt64BE(8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw BAIL;
      size = Number(big);
      head = 16;
    } else if (size === 0) {
      if (end === Infinity) return; // reicht bis zum Dateiende
      size = end - start;
    }
    if (size < head || start + size > end) throw BAIL;
    onBox?.(start, size);
    const handler = handlers[w.toString('latin1', 4, 8)];
    if (handler) yield* handler(m, w, head, start + size);
    else yield skip(start + size - m.at());
  }
  if (m.at() < end && end !== Infinity) yield skip(end - m.at());
}

function* ilst(m, w, head, end) {
  yield skip(0);
  yield* walk(m, end, {
    covr: function* (mm, ww, hh, e) {
      ww[4] = 0x78; // covr → xovr
      yield skip(e - mm.at());
    },
  });
}

function* meta(m, w, head, end) {
  yield skip(0);
  const v = yield need(4);
  if (v.readUInt32BE(0) !== 0) {
    // kein FullBox (QuickTime-Art): unverändert lassen
    yield skip(end - m.at());
    return;
  }
  yield skip(0);
  yield* walk(m, end, { ilst });
}

function* udta(m, w, head, end) {
  yield skip(0);
  yield* walk(m, end, { meta });
}

function* moov(m, w, head, end) {
  yield skip(0);
  yield* walk(m, end, { udta });
}

function* mp4(m, memory, key) {
  yield* walk(m, Infinity, {
    moov: function* (mm, w, head, end) {
      yield* moov(mm, w, head, end);
      throw BAIL; // fertig: ab hier reines Durchreichen
    },
  }, (start, size) => {
    noteAtom(memory, key, start);
    noteAtom(memory, key, start + size);
  });
}

// ── Ogg (Vorbis, Opus) ───────────────────────────────────────
const OGG_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let r = i << 24;
  for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  OGG_TABLE[i] = r >>> 0;
}

// Ogg-CRC: Polynom 0x04c11db7, nicht gespiegelt, Start 0, kein Endwert
export function oggCrc(buf) {
  let crc = 0;
  for (let i = 0; i < buf.length; i++) crc = ((crc << 8) ^ OGG_TABLE[((crc >>> 24) ^ buf[i]) & 0xff]) >>> 0;
  return crc;
}

const PICTURE_KEY = 'metadata_block_picture=';

// Zustandsautomat über den Bytes des Kommentar-Pakets (Vorbis: 03 "vorbis", Opus: "OpusTags"): Hersteller, Anzahl,
// dann je Eintrag Länge + Text. Meldet mit onKey(Index), wo ein Bildschlüssel beginnt. Der Index gilt nur, wenn der
// ganze Schlüssel in derselben Seite (page) liegt.
function commentReader() {
  let phase = 'magic';
  let acc = [];
  let skipLeft = 0;
  let then = null;
  let entries = 0;
  let want = 0;
  let keyAt = -1;
  let keyPage = -1;
  let keyText = '';
  let entryLen = 0;
  const skipThen = (n, fn) => {
    if (n > 0) {
      skipLeft = n;
      then = fn;
      phase = 'skip';
    } else fn();
  };
  const nextEntry = () => {
    phase = entries > 0 ? 'entryLen' : 'done';
  };
  const endEntry = () => {
    entries--;
    nextEntry();
  };
  // sammelt ein 32-Bit-Feld (little endian)
  const field = (b, next) => {
    acc.push(b);
    if (acc.length < 4) return;
    const n = (acc[0] | (acc[1] << 8) | (acc[2] << 16)) + acc[3] * 0x1000000;
    acc = [];
    next(n);
  };
  return {
    get done() {
      return phase === 'done' || phase === 'bad';
    },
    feed(w, from, to, page, onKey) {
      let i = from;
      while (i < to && phase !== 'done' && phase !== 'bad') {
        if (phase === 'skip') {
          const n = Math.min(skipLeft, to - i);
          skipLeft -= n;
          i += n;
          if (skipLeft === 0) then();
          continue;
        }
        const b = w[i++];
        switch (phase) {
          case 'magic':
            acc.push(b);
            want = b === 3 ? 7 : 8;
            phase = 'magicRest';
            break;
          case 'magicRest':
            acc.push(b);
            if (acc.length === want) {
              const magic = Buffer.from(acc).toString('latin1');
              acc = [];
              phase = magic === '\x03vorbis' || magic === 'OpusTags' ? 'vendorLen' : 'bad';
            }
            break;
          case 'vendorLen':
            field(b, (n) => skipThen(n, () => (phase = 'count')));
            break;
          case 'count':
            field(b, (n) => {
              entries = n;
              nextEntry();
            });
            break;
          case 'entryLen':
            field(b, (n) => {
              entryLen = n;
              if (n < PICTURE_KEY.length) return skipThen(n, endEntry);
              keyText = '';
              keyAt = -1;
              phase = 'key';
            });
            break;
          case 'key':
            if (keyText === '') {
              keyAt = i - 1;
              keyPage = page;
            }
            keyText += String.fromCharCode(b);
            if (keyText.length === PICTURE_KEY.length) {
              if (keyText.toLowerCase() === PICTURE_KEY && keyPage === page) onKey(keyAt);
              skipThen(entryLen - PICTURE_KEY.length, endEntry);
            }
            break;
          default:
            phase = 'bad';
        }
      }
    },
  };
}

function* ogg(m) {
  const reader = commentReader();
  let packet = 0; // Index des Pakets, zu dem das nächste Segment gehört
  for (let page = 0; page < 64; page++) {
    let w = yield need(27);
    if (w.toString('latin1', 0, 4) !== 'OggS' || w[4] !== 0) throw BAIL;
    const segs = w[26];
    w = yield need(27 + segs);
    let length = 0;
    for (let i = 0; i < segs; i++) length += w[27 + i];
    w = yield need(27 + segs + length);
    let at = 27 + segs;
    let changed = false;
    for (let i = 0; i < segs; i++) {
      const n = w[27 + i];
      if (packet === 1 && n) {
        reader.feed(w, at, at + n, page, (pos) => {
          w[pos] = 0x58; // M → X
          changed = true;
        });
      }
      at += n;
      if (n < 255) packet++;
    }
    if (changed) {
      w.writeUInt32LE(0, 22);
      w.writeUInt32LE(oggCrc(w.subarray(0, 27 + segs + length)), 22);
    }
    yield skip(0);
    if (packet > 1 || reader.done) return;
  }
}

// ── Einstieg ─────────────────────────────────────────────────
function* head(m, memory, key, start) {
  if (start > 0) {
    // nur Range-Anfragen genau auf einem bekannten MP4-Atom
    if (memory.get(key)?.has(start)) yield* mp4(m, memory, key);
    return;
  }
  const w = yield need(8);
  const tag = w.toString('latin1', 0, 4);
  if (tag === 'fLaC') yield* flac(m);
  else if (tag.startsWith('ID3')) yield* id3(m);
  else if (tag === 'OggS') yield* ogg(m);
  else if (w.toString('latin1', 4, 8) === 'ftyp') yield* mp4(m, memory, key);
}

// Transform, der den Strom byte-genau (gleiche Länge) mit entschärfter Cover-Kennung weitergibt. start ist der
// absolute Offset des ersten Bytes (Range-Start), key der Schlüssel für die gemerkten MP4-Atome (Item-Id, Dateipfad).
export function defuseCover({ start = 0, key, memory = known } = {}) {
  if (key !== undefined && memory.has(key)) {
    // zuletzt benutzt nach hinten
    const set = memory.get(key);
    memory.delete(key);
    memory.set(key, set);
  }
  const m = new Machine((mm) => head(mm, memory, key, start), start);
  return new Transform({
    transform(chunk, enc, cb) {
      if (m.done) return cb(null, chunk);
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      for (const part of m.push(buf)) this.push(part);
      cb();
    },
    flush(cb) {
      for (const part of m.end()) this.push(part);
      cb();
    },
  });
}
