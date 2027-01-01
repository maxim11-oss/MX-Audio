// Ein JPEG ohne Beifang: Kameradaten (Ort, Gerät, Vorschaubilder), Kommentare und alles hinter dem Bildende fallen weg,
// Farbprofil und Bilddaten bleiben unverändert. Ein eigenes Playlist-Bild ist oft ein Handyfoto mit Standort.
// Ergebnis { data, width, height } oder null, wenn es kein vollständiges JPEG ist.
export function cleanJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const parts = [buf.subarray(0, 2)];
  let size = null;
  let at = 2;
  while (at + 1 < buf.length) {
    if (buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    if (marker === 0xff) {
      at += 1; // Füllbyte
      continue;
    }
    if (marker === 0xd9) {
      parts.push(buf.subarray(at, at + 2));
      return size && { data: Buffer.concat(parts), ...size };
    }
    if (at + 4 > buf.length) return null;
    let end = at + 2 + buf.readUInt16BE(at + 2);
    if (end < at + 4 || end > buf.length) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      if (end < at + 9) return null;
      size = { height: buf.readUInt16BE(at + 5), width: buf.readUInt16BE(at + 7) };
    }
    // Nach dem Kopf eines Durchgangs folgen die Bilddaten bis zur nächsten echten Marke (FF00 und FFD0 bis FFD7 gehören dazu)
    if (marker === 0xda) {
      while (end + 1 < buf.length && !(buf[end] === 0xff && buf[end + 1] !== 0 && !(buf[end + 1] >= 0xd0 && buf[end + 1] <= 0xd7))) end += 1;
    }
    // APP2 nur als Farbprofil, APP14 (Adobe) bestimmt die Farbumrechnung
    const extra = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xee && !(marker === 0xe2 && buf.toString('latin1', at + 4, at + 15) === 'ICC_PROFILE'));
    if (!extra) parts.push(buf.subarray(at, end));
    at = end;
  }
  return null;
}
