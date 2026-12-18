import { isNative } from '../../api.js';
import { APP_ICONS } from '../../appIcons.js';
import { setLive } from '../../live.jsx';
import { rovingKeys } from '../../rovingKeys.js';
import { ACCENTS, THEMES, applyTheme, setCoverColors, visibleAccent } from '../../theme.js';
import { Row, Switch } from '../../settings/parts.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function lookEntries(add, { theme, setTheme, accent, chooseAccent, appIcon, chooseAppIcon, coverColors, setCoverColorsState, lively, setLively, narrow }) {
  // Darstellung
  add(
    'look',
    'theme',
    'Farbschema',
    'Abendlicht Mitternacht Wald',
    <Row title="Farbschema" stack>
      <div className="set-themes" role="radiogroup" aria-label="Farbschema" onKeyDown={rovingKeys}>
        {THEMES.map(([id, name], at) => (
          <button
            key={id}
            role="radio"
            aria-checked={theme === id}
            tabIndex={theme === id || (at === 0 && !THEMES.some(([key]) => key === theme)) ? 0 : -1}
            className="set-theme"
            onClick={() => {
              applyTheme(id);
              setTheme(id);
            }}
          >
            {/* Die Farben kommen aus styles.css (.set-swatch[data-swatch]) */}
            <span className="set-swatch" data-swatch={id} aria-hidden="true">
              <i />
              <i />
              <b />
            </span>
            {name}
          </button>
        ))}
      </div>
    </Row>,
    { words: 'farben dunkel theme design' }
  );
  // Eigene Farbe gewählt: kein Eintrag der Gruppe ist an, der erste bleibt per Tab erreichbar
  const ownAccent = accent && !ACCENTS.some(([hex]) => hex === accent);
  const accentHint =
    accent && visibleAccent(accent) !== accent
      ? 'Auf dunklem Grund kaum zu sehen, die App hellt sie etwas auf.'
      : '';
  add(
    'look',
    'accent',
    'Akzentfarbe',
    accentHint,
    <Row title="Akzentfarbe" stack hint={accentHint}>
      <span className="set-accents" role="radiogroup" aria-label="Akzentfarbe" onKeyDown={rovingKeys}>
        <button role="radio" aria-checked={!accent} tabIndex={!accent || ownAccent ? 0 : -1} className="set-accent set-accent-auto" onClick={() => chooseAccent(null)} title="Wie das Farbschema">
          Schema
        </button>
        {ACCENTS.map(([hex, name]) => (
          <button key={hex} role="radio" aria-checked={accent === hex} tabIndex={accent === hex ? 0 : -1} className="set-accent" style={{ '--swatch': hex }} onClick={() => chooseAccent(hex)} title={name} aria-label={name} />
        ))}
        <label className="set-accent set-accent-own" title="Eigene Farbe" style={accent && !ACCENTS.some(([hex]) => hex === accent) ? { '--swatch': accent } : undefined}>
          <input type="color" value={accent || '#1ed760'} onChange={(e) => chooseAccent(e.target.value)} aria-label="Eigene Farbe" />
        </label>
      </span>
    </Row>,
    { words: 'farbe grün blau pink' }
  );
  const coverHint = 'Der große Player trägt die Farbe des Covers.';
  add(
    'look',
    'cover-colors',
    'Farbe vom Cover',
    coverHint,
    <Row title="Farbe vom Cover" hint={coverHint}>
      <Switch
        checked={coverColors}
        onChange={(on) => {
          setCoverColors(on);
          setCoverColorsState(on);
        }}
        label="Farbe vom Cover"
      />
    </Row>,
    { words: 'cover farbverlauf' }
  );
  // Am Tablet (Touch im PC-Layout) hat der Schalter nichts zu tun: Dort bleibt der große Player wie er ist
  if (narrow || !document.documentElement.classList.contains('touch')) {
    const hint = narrow ? 'Farbfeld und Bass im großen Player.' : 'Treibende Coverfarben und Bass im großen Player.';
    add(
      'look',
      'lively',
      'Lebendiger Player',
      hint,
      <Row title="Lebendiger Player" hint={hint}>
        <Switch
          checked={lively}
          onChange={(on) => {
            setLive(on);
            setLively(on);
          }}
          label="Lebendiger Player"
        />
      </Row>,
      { words: 'animation bewegung' }
    );
  }

  // Das Symbol ändert man selten
  if (appIcon) {
    const iconHint = isNative ? 'Auf dem Startbildschirm kann das Symbol kurz verschwinden.' : '';
    add(
      'look',
      'app-icon',
      'App-Symbol',
      iconHint,
      <Row title="App-Symbol" stack hint={iconHint}>
        <span className="set-accents" role="radiogroup" aria-label="App-Symbol" onKeyDown={rovingKeys}>
          {APP_ICONS.map(({ id, name, background }, at) => (
            <button key={id} role="radio" aria-checked={appIcon === id} tabIndex={appIcon === id || (at === 0 && !APP_ICONS.some((icon) => icon.id === appIcon)) ? 0 : -1} className="set-accent" style={{ '--swatch': background }} onClick={() => chooseAppIcon(id)} title={name} aria-label={name} />
          ))}
        </span>
      </Row>,
      { words: 'icon farbe blau orange logo' }
    );
  }
}
