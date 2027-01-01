import { linksSupported } from '../../links.js';
import { SharedLinks } from '../../ShareLink.jsx';
import { row, toggle } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function privacyEntries(add, { social, me, changePrivacy }) {
  // Datenschutz und Freunde (nur mit dem Dienst für Freunde)
  if (social !== true || !me.profile) return;
  toggle(
    add,
    'privacy',
    'show-now',
    { title: 'Hört gerade zeigen', hint: 'Freunde sehen, was du gerade hörst.', words: 'profil freunde sichtbar' },
    me.profile.showNow !== false,
    (on) => changePrivacy({ showNow: on })
  );
  toggle(
    add,
    'privacy',
    'show-recent',
    { title: 'Zuletzt gehört zeigen', hint: 'Freunde sehen deine letzten 20 Titel.', words: 'profil freunde verlauf sichtbar' },
    me.profile.showRecent === true,
    (on) => changePrivacy({ showRecent: on })
  );
  if (!linksSupported()) return;
  row(
    add,
    'privacy',
    'links',
    { title: 'Geteilte Links', hint: 'Diese Seiten sieht jeder, der den Link hat. Zurückgezogen sind sie sofort weg.', words: 'teilen öffentlich zurückziehen löschen url', stack: true },
    <SharedLinks />
  );
}
