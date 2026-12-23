import { fail } from './store.js';

// Anzeigenamen: Ein Konto kann sich für seine Freunde einen Namen geben (social.json: profiles[id].displayName, leer heißt
// Kontoname). Nur Freunde und das Konto selbst sehen ihn, alle anderen den Jellyfin-Namen; Suche, Anfragen und Rechte
// (UPLOAD_USERS) laufen über den Kontonamen. Zugeordnet wird immer über die Kennung, der Name ist nur Beschriftung.

export const NAME_MAX = 32;

// Unsichtbar oder schreibrichtungsändernd: Format- und Steuerzeichen, Leerstellen mit Buchstabenrang (Hangul-Füller,
// leeres Braille), Variantenzeichen, nicht belegte und private Codepunkte
const HIDDEN = /[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu;
export const cleanName = (value) =>
  String(value)
    .normalize('NFC')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(HIDDEN, '')
    .replace(/\s+/g, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1') // gestapelte Akzente ragen sonst in die Nachbarzeilen
    .trim();

// Kyrillische und griechische Kleinbuchstaben, die (auch groß) wie lateinische aussehen, dazu 0/o und 1/i/l
const TWINS = new Map(
  Object.entries({
    a: [0x430, 0x3b1], b: [0x432, 0x3b2], c: [0x441, 0x3f2], d: [0x501], e: [0x435, 0x3b5], h: [0x43d, 0x4bb, 0x3b7], j: [0x458], k: [0x43a, 0x3ba],
    l: [0x456, 0x3b9, 0x4cf, 0x131, 0x69, 0x31], m: [0x43c, 0x3bc], n: [0x3bd], o: [0x43e, 0x3bf, 0x30], p: [0x440, 0x3c1], q: [0x51b], s: [0x455],
    t: [0x442, 0x3c4], w: [0x51d], x: [0x445, 0x3c7], y: [0x443, 0x3c5], z: [0x3b6],
  }).flatMap(([letter, codes]) => codes.map((code) => [String.fromCodePoint(code), letter]))
);
// Zum Vergleichen: Was gleich aussieht, ist gleich (Groß und Klein, Akzente, Leer- und Satzzeichen, Zwillinge)
export function nameKey(name) {
  const plain = cleanName(name).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss');
  const letters = [...plain].map((char) => TWINS.get(char) || char).join('');
  return letters.replace(/[^\p{L}\p{N}]/gu, '') || letters;
}
// So nennt die App sich selbst und verschwundene Konten
const RESERVED = new Set(['Du', 'Unbekannt'].map(nameKey));

export function createNames({ store, directory, isFriends }) {
  const wish = (id) => store.social.profiles[id]?.displayName || '';

  const indexed = new WeakMap(); // Kontenliste → Map(Schlüssel → Kennungen)
  function accountsByKey(all) {
    let index = indexed.get(all);
    if (!index) {
      index = new Map();
      for (const { id, name } of all.values()) {
        const key = nameKey(name);
        index.set(key, [...(index.get(key) || []), id]);
      }
      indexed.set(all, index);
    }
    return index;
  }
  const otherAccount = (all, id, name) => Boolean(accountsByKey(all).get(nameKey(name))?.some((owner) => owner !== id));

  // Kommt später ein Konto mit diesem Namen dazu, gilt für beide wieder der Kontoname
  const shown = (all, id) => (wish(id) && !otherAccount(all, id, wish(id)) ? wish(id) : all.get(id).name);
  const from = (all, viewer) => (id) => {
    const user = all.get(id);
    return user && (id === viewer || isFriends(viewer, id) ? shown(all, id) : user.name);
  };

  // (Kennung) → Name, wie ihn dieses Konto sieht; undefined bei unbekannten Konten. all: schon geholte Kontenliste
  const namesFor = async (viewer, all) => from(all || (await directory.all()), viewer);
  // Dasselbe sofort, aus der zuletzt geladenen Kontenliste (Jam: darf nicht auf Jellyfin warten)
  function nameNow(viewer, id, fallback) {
    const all = directory.peek();
    return (all && from(all, viewer)(id)) || fallback;
  }

  // Prüft einen Wunschnamen und liefert, was gespeichert wird ('' = Kontoname). all: frisch geholte Kontenliste
  function check(all, me, value) {
    if (typeof value !== 'string') throw fail(400, 'Ungültige Anfrage.');
    const name = cleanName(value);
    if (!name || name === all.get(me.id)?.name) {
      if (value.trim() && !name) throw fail(400, 'Dieser Name besteht nur aus unsichtbaren Zeichen.');
      return '';
    }
    if ([...name].length > NAME_MAX) throw fail(400, `Dein Name darf höchstens ${NAME_MAX} Zeichen haben.`);
    if (!/[\p{L}\p{N}]/u.test(name)) throw fail(400, 'Dein Name braucht mindestens einen Buchstaben oder eine Zahl.');
    const key = nameKey(name);
    const taken = RESERVED.has(key) || otherAccount(all, me.id, name) || [...all.keys()].some((id) => id !== me.id && wish(id) && nameKey(wish(id)) === key);
    if (taken) throw fail(409, 'Dieser Name ist schon vergeben oder einem anderen zu ähnlich.');
    return name;
  }

  return { namesFor, nameNow, check, wish };
}
