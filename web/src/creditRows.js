// Mitwirkende eines Titels ordnen (credits.jsx); ohne Oberfläche, damit es sich testen lässt (test/creditRows.test.js)

// Jellyfin-Art → Bezeichnung und Gruppe im Fenster
export const ROLES = [
  ['Composer', 'Komponist', 'write'],
  ['Lyricist', 'Texter', 'write'],
  ['Writer', 'Autor', 'write'],
  ['Producer', 'Produzent', 'make'],
  ['Arranger', 'Arrangeur', 'make'],
  ['Mixer', 'Mix', 'make'],
  ['Engineer', 'Technik', 'make'],
  ['Conductor', 'Dirigent', 'make'],
  ['Remixer', 'Remix', 'make'],
];
const GROUPS = [
  ['artist', 'Künstler'],
  ['write', 'Text und Komposition'],
  ['make', 'Produktion und Technik'],
];

// Eine Zeile je Person, in der Reihenfolge: erst die Interpreten, dann wie in den Tags. Wer mehreres gemacht hat,
// steht einmal mit allen Rollen („Interpret · Autor · Produzent“).
export function creditPeople(track, item) {
  const people = new Map();
  const add = (name, role, group) => {
    const key = name.trim().toLowerCase();
    if (!key) return;
    const person = people.get(key) || { name: name.trim(), roles: [], groups: new Set() };
    if (!person.roles.includes(role)) person.roles.push(role);
    person.groups.add(group);
    people.set(key, person);
  };
  for (const name of String(track?.artist || '').split(', ')) add(name, 'Interpret', 'artist');
  for (const person of item?.People || []) {
    const role = ROLES.find(([type]) => type === person.Type);
    if (role && person.Name) add(person.Name, role[1], role[2]);
  }
  return [...people.values()];
}

// Fenster wie im Beiheft einer Platte: links die Aufgabe, rechts alle, die sie übernommen haben. Jede Aufgabe steht so
// nur einmal da; wer mehreres gemacht hat, steht bei jeder davon.
export function creditRows(people) {
  const rows = [['Interpret', 'artist'], ...ROLES.map(([, label, group]) => [label, group])].map(([role, group]) => ({
    role,
    group,
    names: people.filter((person) => person.roles.includes(role)).map((person) => person.name),
  }));
  return GROUPS.map(([group, title]) => ({ group, title, rows: rows.filter((row) => row.group === group && row.names.length) })).filter(({ rows: here }) => here.length);
}
