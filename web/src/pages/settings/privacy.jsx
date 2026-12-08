import { Row, Switch } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function privacyEntries(add, { social, me, changePrivacy }) {
  // Datenschutz und Freunde (nur mit dem Dienst für Freunde)
  if (social === true && me.profile) {
    const nowHint = 'Freunde sehen, was du gerade hörst.';
    add(
      'privacy',
      'show-now',
      'Hört gerade zeigen',
      nowHint,
      <Row title="Hört gerade zeigen" hint={nowHint}>
        <Switch checked={me.profile.showNow !== false} onChange={(on) => changePrivacy({ showNow: on })} label="Hört gerade zeigen" />
      </Row>,
      { words: 'profil freunde sichtbar' }
    );
    const recentHint = 'Freunde sehen deine letzten 20 Titel.';
    add(
      'privacy',
      'show-recent',
      'Zuletzt gehört zeigen',
      recentHint,
      <Row title="Zuletzt gehört zeigen" hint={recentHint}>
        <Switch checked={me.profile.showRecent === true} onChange={(on) => changePrivacy({ showRecent: on })} label="Zuletzt gehört zeigen" />
      </Row>,
      { words: 'profil freunde verlauf sichtbar' }
    );
  }
}
