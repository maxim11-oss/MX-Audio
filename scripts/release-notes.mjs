// Schreibt die Neuerungen der Version aus package.json nach build/release-notes.md (Quelle: web/src/whatsNew.js).
// electron-builder legt die Datei als releaseNotes in latest.yml; die installierten Apps zeigen sie vor dem Neustart.
// Fehlt der Eintrag, bricht das Release ab: Neuerungen erst in whatsNew.js eintragen.
import fs from 'node:fs';
import { releaseNotesText } from '../web/src/whatsNew.js';

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const text = releaseNotesText(version);
if (!text) {
  console.error(`In web/src/whatsNew.js fehlt der Eintrag für Version ${version}.`);
  process.exit(1);
}
fs.writeFileSync(new URL('../build/release-notes.md', import.meta.url), text);
console.log(`Neuerungen für ${version} in build/release-notes.md geschrieben.`);
