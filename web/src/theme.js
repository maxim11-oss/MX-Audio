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
