// Rechnet aus, wie stark der Klangregler insgesamt anhebt. Damit senkt der Player den Pegel vorab um
// genau diesen Betrag – sonst übersteuert der Ton, sobald ein Band angehoben ist.

// Verstärkung eines Web-Audio-Biquad-Filters in dB bei der Frequenz f
export function biquadDb(type, f0, gainDb, q, f, fs) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'peaking') {
    const al = s / (2 * q);
    b0 = 1 + al * A;
    b1 = -2 * c;
    b2 = 1 - al * A;
    a0 = 1 + al / A;
    a1 = -2 * c;
    a2 = 1 - al / A;
  } else {
    const k = 2 * Math.sqrt(A) * (s / 2) * Math.SQRT2;
    const sg = type === 'lowshelf' ? 1 : -1;
    b0 = A * (A + 1 - sg * (A - 1) * c + k);
    b1 = sg * 2 * A * (A - 1 - sg * (A + 1) * c);
    b2 = A * (A + 1 - sg * (A - 1) * c - k);
    a0 = A + 1 + sg * (A - 1) * c + k;
    a1 = -sg * 2 * (A - 1 + sg * (A + 1) * c);
    a2 = A + 1 + sg * (A - 1) * c - k;
  }
  const w = (2 * Math.PI * f) / fs;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const num = (b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2;
  const den = (a0 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2;
  return 10 * Math.log10(num / den);
}

// Höchste Anhebung (dB) der ganzen Kette. Benachbarte Bänder addieren sich, deshalb kann das mehr sein
// als der höchste einzelne Regler. bands: [{ hz, type }], gains in dB.
export function eqPeakDb(bands, gains, fs, q) {
  let peak = 0;
  for (let k = 0; k <= 96; k++) {
    const f = 20 * Math.pow(1000, k / 96);
    let db = 0;
    bands.forEach((band, i) => {
      if (gains[i]) db += biquadDb(band.type, band.hz, gains[i], q, f, fs);
    });
    if (db > peak) peak = db;
  }
  return peak;
}
