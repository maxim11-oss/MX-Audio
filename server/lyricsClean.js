// Manche Songtexte (vor allem Deutschrap aus Jellyfin-Plugins) enthalten zu jeder Zeile gleich die englische
// Übersetzung: erst die Originalzeile, direkt danach die Übersetzung, beide mit demselben Zeitstempel. Das macht
// den Text doppelt so lang und unlesbar. dropTranslations lässt von jedem solchen Paar nur die erste Zeile stehen.
// Lines haben Jellyfins Form: { Start (Ticks, kann fehlen), Text }.

// Häufige Funktionswörter, die es nur in einer der beiden Sprachen gibt (Wörter, die in beiden vorkommen,
// stehen absichtlich nirgends: in, so, war, was, man, will, an, die, bin, hat, all, kind ...).
const EN = new Set(('the you your yours i me my mine we us our they them their he him his she her it its and but or not no ' +
  'to of for on with that this these those is are was were am be been have has had do does did dont cant wont ill im ive id ' +
  'just like got get gonna wanna know see said say tell what when where why how who all from out up down about into over ' +
  'there here then than too very more some any one only if because while still never always every them yeah').split(' '));
const DE = new Set(('der das den dem des ein eine einen einem einer und oder aber nicht kein keine ich du er es wir ihr sie ' +
  'mich dich mir dir ihm uns euch mein meine meinen dein deine sein seine ist sind bin bist hab habe hast haben hatte ' +
  'wird werden wurde kann kannst können muss musst will willst wollen auf aus bei mit nach von vor zu zum zur für über ' +
  'durch gegen ohne um wie wenn weil dass doch noch schon nur auch dann jetzt immer nie wieder hier da dort sehr ' +
  'mal ja nein ey digga alter').split(' '));

function language(text) {
  const words = text.toLowerCase().replace(/'/g, '').replace(/[^a-zäöüß\s]/g, ' ').split(/\s+/).filter(Boolean);
  let en = 0;
  let de = 0;
  for (const word of words) {
    if (EN.has(word)) en++;
    if (DE.has(word)) de++;
    if (/[äöüß]/.test(word)) de += 2;
  }
  return en > de ? 'en' : de > en ? 'de' : null;
}

export function dropTranslations(lines) {
  const spoken = lines.filter((line) => line.Text?.trim());
  if (spoken.length < 8) return lines;

  // 1. Mit Zeiten: Zeilen, die dieselbe Startzeit wie die Zeile davor haben
  const timed = spoken.every((line) => line.Start != null);
  if (timed) {
    let doubled = 0;
    let verdict = 0; // Paare, deren Sprachen sich unterscheiden (nicht erkannte zählen mit)
    for (let i = 1; i < spoken.length; i++) {
      if (spoken[i].Start !== spoken[i - 1].Start) continue;
      doubled++;
      const [a, b] = [language(spoken[i - 1].Text), language(spoken[i].Text)];
      if (!a || !b || a !== b) verdict++;
    }
    // Erst wenn es durchgehend so ist (Echos und Doppelzeilen kommen auch sonst vor)
    if (doubled >= 6 && doubled / spoken.length >= 0.3 && verdict / doubled >= 0.8) {
      return lines.filter((line, i) => {
        if (!line.Text?.trim()) return true;
        const before = lines.slice(0, i).reverse().find((other) => other.Text?.trim());
        return !(before && before.Start === line.Start);
      });
    }
    return lines;
  }

  // 2. Ohne Zeiten: Original und Übersetzung wechseln sich Zeile für Zeile ab
  const kinds = spoken.map((line) => language(line.Text));
  let pairs = 0;
  let different = 0;
  for (let i = 0; i + 1 < kinds.length; i += 2) {
    if (!kinds[i] || !kinds[i + 1]) continue;
    pairs++;
    if (kinds[i] !== kinds[i + 1]) different++;
  }
  if (pairs >= 8 && different / pairs >= 0.8) {
    const keep = new Set(spoken.filter((_, i) => i % 2 === 0));
    return lines.filter((line) => !line.Text?.trim() || keep.has(line));
  }
  return lines;
}
