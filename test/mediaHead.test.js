import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defuseCover } from '../server/mediaHead.js';

// ── Hilfen: kleine Dateien von Hand bauen ────────────────────
const ascii = (s) => Buffer.from(s, 'latin1');
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const u32le = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const safe = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const noise = (n, seed = 1) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + seed * 17 + (i >> 3)) & 0xff));

// Schickt die Datei in Stücken durch den Transform und fügt das Ergebnis zusammen
async function run(file, sizes, opts = {}) {
  const t = defuseCover(opts);
  const out = [];
  t.on('data', (c) => out.push(Buffer.from(c)));
  const done = new Promise((resolve, reject) => t.on('end', resolve).on('error', reject));
  let at = 0;
  for (let i = 0; at < file.length; i++) {
    const n = Math.min(sizes(i), file.length - at);
    t.write(file.subarray(at, at + n));
    at += n;
  }
  t.end();
  await done;
  return Buffer.concat(out);
}

const whole = (file, opts) => run(file, () => file.length, opts);

// Ergebnis mit einem Stück gleich dem mit festen und zufälligen Stückgrößen, Länge immer gleich
async function stable(file, opts = () => ({})) {
  const ref = await whole(file, opts());
  assert.equal(ref.length, file.length);
  for (const n of [1, 2, 3, 5, 7, 13, 64]) assert.ok((await run(file, () => n, opts())).equals(ref), `Stück ${n}`);
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
  for (let k = 0; k < 20; k++) assert.ok((await run(file, () => 1 + (rnd() % 40), opts())).equals(ref), `Zufall ${k}`);
  return ref;
}

// ── FLAC ─────────────────────────────────────────────────────
const flacBlock = (type, body, last = false) => Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body]);
const frames = noise(300, 3);

test('FLAC: PICTURE als letzter Block wird PADDING, Last-Bit bleibt', async () => {
  const file = Buffer.concat([ascii('fLaC'), flacBlock(0, noise(34)), flacBlock(4, noise(50, 2)), flacBlock(6, noise(200, 5), true), frames]);
  const out = await stable(file);
  const expected = Buffer.from(file);
  expected[4 + 38 + 54] = 0x80 | 1;
  assert.ok(out.equals(expected));
});

test('FLAC: PICTURE als mittlerer Block, Audio dahinter bleibt gleich', async () => {
  const file = Buffer.concat([ascii('fLaC'), flacBlock(0, noise(34)), flacBlock(6, noise(100, 5)), flacBlock(1, Buffer.alloc(20), true), frames]);
  const out = await stable(file);
  const expected = Buffer.from(file);
  expected[4 + 38] = 1;
  assert.ok(out.equals(expected));
});

test('FLAC: Bytes im Audio, die wie Blocktyp 6 aussehen, bleiben', async () => {
  const body = Buffer.alloc(600, 6);
  const file = Buffer.concat([ascii('fLaC'), flacBlock(0, noise(34), true), body]);
  assert.ok((await stable(file)).equals(file));
});

// ── ID3 ──────────────────────────────────────────────────────
function id3tag(major, frameList, { flags = 0, ext = null, padding = 0 } = {}) {
  const parts = frameList.map(([id, body]) => {
    const size = major === 4 ? safe(body.length) : u32(body.length);
    return Buffer.concat([ascii(id), size, Buffer.alloc(2), body]);
  });
  const content = Buffer.concat([ext || Buffer.alloc(0), ...parts, Buffer.alloc(padding)]);
  return Buffer.concat([ascii('ID3'), Buffer.from([major, 0, flags]), safe(content.length), content]);
}
const mp3Audio = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), noise(400, 9)]);

for (const major of [3, 4]) {
  test(`ID3v2.${major}: APIC wird XPIC, andere Frames bleiben`, async () => {
    const tag = id3tag(major, [['TIT2', Buffer.concat([Buffer.from([3]), ascii('Lied')])], ['APIC', noise(300, 4)], ['TALB', Buffer.concat([Buffer.from([3]), ascii('APIC')])]], { padding: 30 });
    const file = Buffer.concat([tag, mp3Audio]);
    const out = await stable(file);
    const expected = Buffer.from(file);
    const at = file.indexOf(ascii('APIC'));
    expected[at] = 0x58;
    assert.ok(out.equals(expected));
    assert.equal(out.indexOf(ascii('XPIC')), at);
  });
}

test('ID3v2.3 mit erweitertem Header und v2.4 mit Footer-Flag', async () => {
  const ext3 = Buffer.concat([u32(6), Buffer.alloc(6)]);
  const a = Buffer.concat([id3tag(3, [['APIC', noise(50)]], { flags: 0x40, ext: ext3 }), mp3Audio]);
  const outA = await stable(a);
  assert.ok(outA.includes(ascii('XPIC')) && !outA.includes(ascii('APIC')));
  const ext4 = Buffer.concat([safe(6), Buffer.from([1, 0])]);
  const b = Buffer.concat([id3tag(4, [['APIC', noise(50)]], { flags: 0x40, ext: ext4 }), mp3Audio]);
  const outB = await stable(b);
  assert.ok(outB.includes(ascii('XPIC')) && !outB.includes(ascii('APIC')));
});

test('ID3v2.2: PIC wird XIC', async () => {
  const body = noise(40, 2);
  const frame = Buffer.concat([ascii('PIC'), Buffer.from([0, 0, body.length]), body]);
  const file = Buffer.concat([ascii('ID3'), Buffer.from([2, 0, 0]), safe(frame.length), frame, mp3Audio]);
  const out = await stable(file);
  assert.equal(out.indexOf(ascii('XIC')), 10);
});

test('ID3: zwei Tags hintereinander, beide entschärft', async () => {
  const file = Buffer.concat([id3tag(3, [['APIC', noise(20)]]), id3tag(4, [['APIC', noise(20)]]), mp3Audio]);
  const out = await stable(file);
  assert.ok(!out.includes(ascii('APIC')));
});

test('ID3: Unsynchronisation im Tag-Header und unplausible Größe bleiben unverändert', async () => {
  const unsync = Buffer.concat([id3tag(3, [['APIC', noise(30)]], { flags: 0x80 }), mp3Audio]);
  assert.ok((await stable(unsync)).equals(unsync));
  const tag = id3tag(4, [['APIC', noise(30)]]);
  tag.writeUInt8(0x7f, 10 + 4); // Frame-Größe passt nicht mehr in den Tag
  const bad = Buffer.concat([tag, mp3Audio]);
  assert.ok((await stable(bad)).equals(bad));
});

test('ID3 vor FLAC: PICTURE im FLAC wird trotzdem entschärft', async () => {
  const file = Buffer.concat([id3tag(3, [['TIT2', Buffer.from([3, 65])]]), ascii('fLaC'), flacBlock(0, noise(34)), flacBlock(6, noise(40), true), frames]);
  const out = await stable(file);
  assert.equal(out[10 + 12 + 4 + 38] & 0x7f, 1);
});

// ── MP4 ──────────────────────────────────────────────────────
const box = (type, ...kids) => {
  const body = Buffer.concat(kids);
  return Buffer.concat([u32(8 + body.length), ascii(type), body]);
};
const covrMoov = () => box('moov', box('trak', noise(60)), box('udta', box('meta', Buffer.alloc(4), box('hdlr', noise(30)), box('ilst', box('\xa9nam', box('data', noise(20))), box('covr', box('data', noise(150, 6)))))));
const ftyp = box('ftyp', ascii('M4A \0\0\0\0M4A isom'));

test('MP4: covr in moov vor mdat wird xovr', async () => {
  const file = Buffer.concat([ftyp, covrMoov(), box('mdat', noise(500))]);
  const out = await stable(file);
  const at = file.indexOf(ascii('covr'));
  assert.ok(out.equals(Buffer.concat([file.subarray(0, at), ascii('xovr'), file.subarray(at + 4)])));
});

test('MP4: moov hinter mdat, Range ab dem gemerkten moov-Anfang', async () => {
  const moov = covrMoov();
  const file = Buffer.concat([ftyp, box('mdat', noise(900)), moov]);
  const at = file.indexOf(ascii('covr'));
  const expected = Buffer.concat([file.subarray(0, at), ascii('xovr'), file.subarray(at + 4)]);
  const memory = new Map();
  // erst der Anfang (nur die ersten Bytes gelesen, Anfrage abgebrochen): moov-Anfang ist trotzdem bekannt
  await run(file.subarray(0, 60), () => 60, { key: 'a', memory });
  const moovAt = file.length - moov.length;
  const tail = file.subarray(moovAt);
  for (const sizes of [() => tail.length, () => 1, () => 5]) {
    const out = await run(tail, sizes, { start: moovAt, key: 'a', memory });
    assert.ok(out.equals(expected.subarray(moovAt)));
  }
  // anderer Schlüssel oder Start mitten in der Datei: unverändert
  assert.ok((await run(tail, () => 9, { start: moovAt, key: 'b', memory })).equals(tail));
  assert.ok((await run(tail, () => 9, { start: moovAt + 1, key: 'a', memory })).equals(tail));
  // ganze Datei in einem Strom: ebenfalls entschärft
  assert.ok((await run(file, () => 11, { key: 'c', memory })).equals(expected));
});

test('MP4: Obergrenze für gemerkte Dateien', async () => {
  const memory = new Map();
  const file = Buffer.concat([ftyp, box('mdat', noise(20))]);
  for (let i = 0; i < 600; i++) await whole(file, { key: `k${i}`, memory });
  assert.ok(memory.size <= 500);
  assert.ok(memory.has('k599') && !memory.has('k0'));
});

// ── Ogg ──────────────────────────────────────────────────────
// Unabhängige Berechnung der Ogg-CRC (bitweise)
function crcRef(buf) {
  let crc = 0;
  for (const byte of buf) {
    crc ^= byte << 24;
    for (let i = 0; i < 8; i++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
    crc >>>= 0;
  }
  return crc;
}
function page(seq, packets, { flags = 0, lastContinues = false } = {}) {
  const lace = [];
  packets.forEach((p, i) => {
    let n = p.length;
    while (n >= 255) {
      lace.push(255);
      n -= 255;
    }
    if (!(lastContinues && i === packets.length - 1)) lace.push(n);
  });
  const head = Buffer.alloc(27);
  head.write('OggS');
  head[5] = flags;
  head.writeUInt32LE(1234, 14);
  head.writeUInt32LE(seq, 18);
  head[26] = lace.length;
  const out = Buffer.concat([head, Buffer.from(lace), ...packets]);
  out.writeUInt32LE(crcRef(out), 22);
  return out;
}
const comments = (magic, list) => Buffer.concat([ascii(magic), u32le(4), ascii('test'), u32le(list.length), ...list.map((c) => Buffer.concat([u32le(c.length), ascii(c)]))]);
const pagesOk = (file) => {
  let at = 0;
  while (at < file.length) {
    assert.equal(file.toString('latin1', at, at + 4), 'OggS');
    const segs = file[at + 26];
    let len = 27 + segs;
    for (let i = 0; i < segs; i++) len += file[at + 27 + i];
    const copy = Buffer.from(file.subarray(at, at + len));
    copy.writeUInt32LE(0, 22);
    assert.equal(file.readUInt32LE(at + 22), crcRef(copy), `CRC Seite bei ${at}`);
    at += len;
  }
};

for (const [name, magic, idHead] of [['Opus', 'OpusTags', 'OpusHead'], ['Vorbis', '\x03vorbis', '\x01vorbis']]) {
  test(`Ogg ${name}: Bildschlüssel umbenannt, CRC neu, Rest gleich`, async () => {
    const file = Buffer.concat([
      page(0, [ascii(idHead + 'x'.repeat(12))], { flags: 2 }),
      page(1, [comments(magic, ['ARTIST=Wer', 'metadata_block_picture=' + 'QUJD'.repeat(50), 'TITLE=Lied']), noise(120, 8)]),
      page(2, [noise(300, 3)]),
    ]);
    pagesOk(file);
    const out = await stable(file);
    pagesOk(out);
    assert.ok(!out.toString('latin1').toLowerCase().includes('metadata_block_picture'));
    assert.ok(out.toString('latin1').includes('Xetadata_block_picture='));
    assert.ok(out.toString('latin1').includes('ARTIST=Wer') && out.toString('latin1').includes('TITLE=Lied'));
    assert.ok(out.subarray(out.length - 300 - 28).equals(file.subarray(file.length - 300 - 28)));
  });
}

test('Ogg: Schlüssel großgeschrieben und Bild über mehrere Seiten', async () => {
  const picture = 'METADATA_BLOCK_PICTURE=' + 'A'.repeat(600);
  const packet = comments('OpusTags', [picture]);
  const first = packet.subarray(0, 255); // Seite endet mit einem vollen Segment: das Paket läuft weiter
  const rest = Buffer.concat([packet.subarray(255), noise(40)]);
  const file = Buffer.concat([page(0, [ascii('OpusHead' + '0'.repeat(11))], { flags: 2 }), page(1, [first], { lastContinues: true }), page(2, [rest], { flags: 1 }), page(3, [noise(100)])]);
  pagesOk(file);
  const out = await stable(file);
  pagesOk(out);
  assert.ok(out.includes(ascii('XETADATA_BLOCK_PICTURE=')));
});

test('Ogg: Schlüssel über eine Seitengrenze geteilt bleibt unverändert', async () => {
  const packet = comments('OpusTags', ['F=' + 'x'.repeat(215), 'METADATA_BLOCK_PICTURE=' + 'A'.repeat(100)]);
  const cut = 255;
  assert.equal(packet.indexOf(ascii('METADATA_BLOCK')) + 10, cut);
  const file = Buffer.concat([page(0, [ascii('OpusHead' + '0'.repeat(11))], { flags: 2 }), page(1, [packet.subarray(0, cut)], { lastContinues: true }), page(2, [packet.subarray(cut)], { flags: 1 }), page(3, [noise(100)])]);
  const out = await stable(file);
  assert.ok(out.equals(file));
});

test('Ogg: ohne Bild oder ohne Vorbis/Opus bleibt alles gleich', async () => {
  const plain = Buffer.concat([page(0, [ascii('OpusHead' + '0'.repeat(11))], { flags: 2 }), page(1, [comments('OpusTags', ['TITLE=x'])]), page(2, [noise(100)])]);
  assert.ok((await stable(plain)).equals(plain));
  const flacInOgg = Buffer.concat([page(0, [ascii('\x7fFLAC' + '0'.repeat(30))], { flags: 2 }), page(1, [Buffer.concat([ascii('metadata_block_picture='), noise(50)])]), page(2, [noise(100)])]);
  assert.ok((await stable(flacInOgg)).equals(flacInOgg));
});

// ── Sonstiges ────────────────────────────────────────────────
test('Unbekanntes Format, Kurzes und Range mitten im Kopf bleiben bytegleich', async () => {
  for (const file of [noise(1000), Buffer.alloc(0), ascii('ID3'), ascii('fLa'), ascii('OggS\0\x02'), noise(5), Buffer.concat([ascii('fLaC'), Buffer.from([0x7f, 0, 0, 5]), noise(50)])]) {
    assert.ok((await stable(file)).equals(file));
  }
  const flac = Buffer.concat([ascii('fLaC'), flacBlock(6, noise(40), true), frames]);
  assert.ok((await whole(flac, { start: 4 })).equals(flac));
  assert.ok((await whole(flac, { start: 100, key: 'x' })).equals(flac));
});

test('Nach dem Kopf wird ohne Verzögerung weitergereicht', async () => {
  const file = Buffer.concat([ascii('fLaC'), flacBlock(0, noise(34), true), frames]);
  const t = defuseCover();
  const got = [];
  t.on('data', (c) => got.push(c));
  t.write(file.subarray(0, 60));
  await new Promise((r) => setImmediate(r));
  assert.equal(Buffer.concat(got).length, 60);
  t.write(file.subarray(60, 200));
  await new Promise((r) => setImmediate(r));
  assert.equal(Buffer.concat(got).length, 200);
  t.end();
});
