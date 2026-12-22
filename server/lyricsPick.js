// Gegenprobe für Songtexte mit Zeiten. Bei LrcLib kann jeder hochladen, und manchmal passt gerade der Eintrag
// mit dem richtigen Album und der richtigen Länge nicht: Bei „Monster“ (Kanye West, MBDTF) war es eine
// zensierte Fassung („B!tch“, „fvck“) einer kürzeren Version, ohne das Intro und dadurch 20 s zu früh.
// Jellyfins LrcLib-Plugin hatte genau diesen Eintrag gespeichert. Die übrigen Einträge derselben Länge
// waren sich einig. pickTimed vergleicht deshalb die Zeiten aller Fassungen und nimmt die, der die meisten
// anderen zustimmen. Zeilen haben Jellyfins Form: { Start (Ticks), Text }.

import { bare, fold } from './fold.js';

const TICKS = 1e7;
// Wie weit zwei Fassungen auseinander liegen dürfen und trotzdem als gleich gelten (Sekunden)
const AGREE = 1;

const CENSORED = /\p{L}[!*@$]+\p{L}|f[v*]ck|\bn[!*]gg/iu;
export const censored = (lines) => lines.some((line) => CENSORED.test(line.Text || ''));

function words(text) {
  const plain = String(text || '')
    .toLowerCase()
    .replace(/[!|]/g, 'i')
    .replace(/[*@$]/g, '')
    .replace(/fvck/g, 'fuck')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
  return new Set(plain.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1));
}

function similar(a, b) {
  let both = 0;
  for (const word of a) if (b.has(word)) both++;
  return both / (a.size + b.size - both) >= 0.5;
}

function sung(lines) {
  return lines.filter((line) => line.Start != null).map((line) => ({ at: line.Start / TICKS, words: words(line.Text) })).filter((line) => line.words.size >= 2);
}

// Um wie viele Sekunden b gegenüber a verschoben ist (Median über die einander zugeordneten Zeilen), oder null,
// wenn sich zu wenige Zeilen zuordnen lassen. Zugeordnet wird in Reihenfolge (längste gemeinsame Folge),
// sonst landen Refrains, die alle paar Sekunden wiederkommen, bei der falschen Wiederholung.
export function shift(a, b) {
  const x = sung(a);
  const y = sung(b);
  if (!x.length || !y.length) return null;
  const table = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      table[i][j] = similar(x[i].words, y[j].words) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const gaps = [];
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (similar(x[i].words, y[j].words) && table[i][j] === table[i + 1][j + 1] + 1) gaps.push(y[j++].at - x[i++].at);
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  if (gaps.length < Math.max(5, 0.3 * Math.min(x.length, y.length))) return null;
  gaps.sort((p, q) => p - q);
  return gaps[Math.floor(gaps.length / 2)];
}

const same = (a, b) => a.length === b.length && a.every((line, i) => line.Start === b[i].Start && line.Text === b[i].Text);
const fullness = (lines) => sung(lines).reduce((sum, line) => sum + line.words.size, 0);

// own: der Text, den wir schon haben (Jellyfin oder der genaue LrcLib-Treffer), darf fehlen.
// others: weitere Fassungen mit Zeiten (LrcLib-Suche, Länge schon passend). Eine Kopie von own zählt nicht
// als Bestätigung, sie stammt aus derselben Quelle.
export function pickTimed(own, others) {
  const rest = others.filter((lines) => !own || !same(lines, own));
  const all = own ? [own, ...rest] : rest;
  if (!all.length) return [];
  const agree = all.map(() => 0);
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const gap = shift(all[i], all[j]);
      if (gap !== null && Math.abs(gap) <= AGREE) {
        agree[i]++;
        agree[j]++;
      }
    }
  }
  const ranked = all
    .map((lines, i) => ({ lines, support: agree[i], censored: censored(lines), full: fullness(lines), own: Boolean(own) && i === 0 }))
    .sort((a, b) => b.support - a.support || a.censored - b.censored || b.own - a.own || b.full - a.full);
  if (!own) return ranked[0].lines;
  const mine = ranked.find((entry) => entry.own);
  const best = ranked.find((entry) => !entry.own);
  // Andere Fassungen sind sich einig, und zwar mehr als mit unserer: unsere ist verschoben oder eine andere Version
  if (best && best.support >= 2 && best.support > mine.support) return best.lines;
  // Gleiche Zeiten, aber unsere ist zensiert: eine unzensierte, die mit ihr übereinstimmt, ist besser
  if (mine.censored) {
    const clean = ranked.find((entry) => !entry.own && !entry.censored && Math.abs(shift(own, entry.lines) ?? Infinity) <= AGREE);
    if (clean) return clean.lines;
  }
  return own;
}

// Ist ein Treffer der LrcLib-Suche wirklich dieser Titel? Die Suche findet alles, was die Wörter enthält: Zu „Home“ von
// Drake käme auch „Take Me Home“ von Drake Bell, und bei zufällig gleicher Länge stünde ein fremder Text da.
const PEOPLE = /\s*[,;/]\s*|\s+(?:&|\+|x|vs\.?|feat\.?|ft\.?|featuring|with|and|und)\s+/i;
const who = (name) => fold(String(name || '').replace(/^the\s+/i, ''));
const people = (name) => [who(name), ...String(name || '').split(PEOPLE).map(who)].filter(Boolean);
export function fitsSong(entry, { name, artist }) {
  const theirs = people(entry.artistName);
  const sameArtist = !theirs.length || people(artist).some((one) => theirs.includes(one));
  if (!sameArtist) return false;
  const title = entry.trackName || entry.name;
  if (!title) return true;
  // Zusätze hinter dem Strich („Song - Remastered 2011“, „Song feat. X“) zählen nicht; manche Einträge heißen „Künstler - Song“
  const forms = (text) => {
    const parts = String(text).split(/\s+[-–]\s+/);
    const lead = parts.length > 1 && people(artist).includes(who(parts[0])) ? parts[1] : parts[0];
    return [text, lead].map((form) => bare(String(form).replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, '')));
  };
  const wanted = forms(name);
  return forms(title).some((form) => wanted.includes(form));
}
