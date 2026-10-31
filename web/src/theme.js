// Farbschemata: dieselben Tokens mit anderen Werten (siehe styles.css)
export const THEMES = [
  ['abendlicht', 'Abendlicht'],
  ['mitternacht', 'Mitternacht'],
  ['wald', 'Wald'],
];

export function currentTheme() {
  try {
    const saved = localStorage.getItem('musikapp.theme');
    return THEMES.some(([id]) => id === saved) ? saved : 'abendlicht';
  } catch {
    return 'abendlicht';
  }
}

// Ob die App die Farbe des laufenden Covers trägt oder immer beim Farbschema bleibt
export function coverColorsOn() {
  try {
    return localStorage.getItem('musikapp.coverColors') !== 'off';
  } catch {
    return true;
  }
}

export function setCoverColors(on) {
  try {
    localStorage.setItem('musikapp.coverColors', on ? 'on' : 'off');
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
  window.dispatchEvent(new CustomEvent('app:cover-colors', { detail: on }));
}

export function applyTheme(id) {
  if (id === 'abendlicht') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem('musikapp.theme', id);
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
}

// Akzentfarbe (Play-Knopf, aktiver Zufall, laufender Titel): frei wählbar. Ohne Wahl gilt die des Farbschemas.
// Der große Player nimmt weiter die Farbe des Covers, solange „Farbe vom Cover“ an ist.
export const ACCENTS = [
  ['#1ed760', 'Grün'],
  ['#e9dcc6', 'Creme'],
  ['#7fc4ff', 'Blau'],
  ['#ff6fae', 'Pink'],
  ['#ff9f43', 'Orange'],
  ['#b18cff', 'Lila'],
  ['#ff5a5f', 'Rot'],
];
const HEX = /^#[0-9a-f]{6}$/i;

export function currentAccent() {
  try {
    const saved = localStorage.getItem('musikapp.accent');
    return HEX.test(saved || '') ? saved.toLowerCase() : null;
  } catch {
    return null;
  }
}

// Auf hellen Farben steht dunkle Schrift, auf dunklen helle
const isLight = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
};

// Kontrast nach WCAG gegen den dunklen Grund der App (#111111)
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const BACKGROUND = luminance('#111111');
const contrast = (hex) => (luminance(hex) + 0.05) / (BACKGROUND + 0.05);

// Aktive Symbole (Zufall, Herz, laufender Titel) brauchen mindestens 3:1. Ist die gewählte Farbe zu dunkel,
// kommt schrittweise Weiß dazu, bis sie reicht; der Farbton bleibt erkennbar.
export function visibleAccent(hex) {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const toHex = () => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  for (let step = 0; step < 20 && contrast(toHex()) < 3; step++) {
    [r, g, b] = [r, g, b].map((v) => v + (255 - v) * 0.12);
  }
  return toHex();
}

// Als eigenes Stylesheet statt am Wurzelelement: Dort räumt player.jsx die Farben des Covers bei jedem Titel weg
export function applyAccent(hex) {
  let sheet = document.getElementById('mx-accent');
  if (hex && HEX.test(hex)) {
    if (!sheet) {
      sheet = document.createElement('style');
      sheet.id = 'mx-accent';
      document.head.append(sheet);
    }
    const shown = visibleAccent(hex);
    sheet.textContent = `:root, :root[data-theme] { --accent: ${shown}; --on-accent: ${isLight(shown) ? '#0b0b0b' : '#ffffff'}; }`;
  } else {
    sheet?.remove();
  }
  try {
    if (hex) localStorage.setItem('musikapp.accent', hex);
    else localStorage.removeItem('musikapp.accent');
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
}
