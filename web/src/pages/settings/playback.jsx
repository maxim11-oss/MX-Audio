import { CROSSFADE_CHOICES } from '../../player.jsx';
import { Row, Switch } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function playbackEntries(add, { crossfade, setCrossfade, similar, setSimilar, normalize, setNormalize, desktop, narrow, chooseDesktop }) {
  // Wiedergabe
  const crossfadeHint = 'Aus heißt lückenlos, ohne Pause.';
  add(
    'playback',
    'crossfade',
    'Überblenden',
    crossfadeHint,
    <Row title="Überblenden" hint={crossfadeHint}>
      <label className="select">
        <select value={crossfade} onChange={(e) => setCrossfade(Number(e.target.value))} aria-label="Überblenden">
          {CROSSFADE_CHOICES.map((seconds) => (
            <option key={seconds} value={seconds}>
              {seconds ? `${seconds} Sekunden` : 'Aus (lückenlos)'}
            </option>
          ))}
        </select>
      </label>
    </Row>,
    { words: 'crossfade lückenlos gapless übergang' }
  );
  const similarHint = 'Am Ende der Warteschlange kommen ähnliche Titel dazu. Aus heißt: Dann ist Stille.';
  add(
    'playback',
    'similar',
    'Danach ähnliche Songs spielen',
    similarHint,
    <Row title="Danach ähnliche Songs spielen" hint={similarHint}>
      <Switch checked={similar} onChange={setSimilar} label="Danach ähnliche Songs spielen" />
    </Row>,
    { words: 'weiterspielen radio autoplay ende warteschlange mix' }
  );
  if (desktop?.available && !narrow) {
    const hint = 'Das X schließt nur das Fenster, solange Musik läuft.';
    add(
      'playback',
      'background',
      'Beim Schließen weiterspielen',
      hint,
      <Row title="Beim Schließen weiterspielen" hint={hint}>
        <Switch checked={desktop.background} onChange={(on) => chooseDesktop({ background: on })} label="Beim Schließen weiterspielen" />
      </Row>,
      { words: 'hintergrund fenster tray' }
    );
  }

  // Klang
  const normalizeHint = 'Alle Titel ähnlich laut.';
  add(
    'playback',
    'normalize',
    'Lautstärke angleichen',
    normalizeHint,
    <Row title="Lautstärke angleichen" hint={normalizeHint}>
      <Switch checked={normalize} onChange={setNormalize} label="Lautstärke angleichen" />
    </Row>,
    { words: 'normalisieren replaygain' }
  );
}
