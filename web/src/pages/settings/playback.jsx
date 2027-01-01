import { CROSSFADE_CHOICES } from '../../player.jsx';
import { row, toggle } from '../../settings/parts.jsx';
import { mobileQualityEntry } from '../../unterwegs/Setting.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function playbackEntries(add, { crossfade, setCrossfade, similar, setSimilar, normalize, setNormalize, desktop, narrow, chooseDesktop }) {
  mobileQualityEntry(add);
  row(
    add,
    'playback',
    'crossfade',
    { title: 'Überblenden', hint: 'Aus heißt lückenlos, ohne Pause.', words: 'crossfade lückenlos gapless übergang' },
    <label className="select">
      <select value={crossfade} onChange={(e) => setCrossfade(Number(e.target.value))} aria-label="Überblenden">
        {CROSSFADE_CHOICES.map((seconds) => (
          <option key={seconds} value={seconds}>
            {seconds ? `${seconds} Sekunden` : 'Aus (lückenlos)'}
          </option>
        ))}
      </select>
    </label>
  );
  toggle(add, 'playback', 'normalize', { title: 'Lautstärke angleichen', hint: 'Alle Titel ähnlich laut.', words: 'normalisieren replaygain' }, normalize, setNormalize);
  toggle(
    add,
    'playback',
    'similar',
    { title: 'Danach ähnliche Titel spielen', hint: 'Am Ende der Warteschlange kommen ähnliche Titel dazu. Aus heißt: Dann ist Stille.', words: 'weiterspielen radio autoplay ende warteschlange mix' },
    similar,
    setSimilar
  );
  if (desktop?.available && !narrow) {
    toggle(
      add,
      'playback',
      'background',
      { title: 'Beim Schließen weiterspielen', hint: 'Das X schließt nur das Fenster, solange Musik läuft.', words: 'hintergrund fenster tray' },
      desktop.background,
      (on) => chooseDesktop({ background: on })
    );
  }
}
