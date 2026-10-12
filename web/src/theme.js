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

export function applyTheme(id) {
  if (id === 'abendlicht') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem('musikapp.theme', id);
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
}

// Während Musik läuft, übernimmt die Akzentfarbe die Farbe des Covers (abschaltbar unter Darstellung)
const COVER_COLOR = 'musikapp.cover-color';
export function followsCover() {
  try {
    return localStorage.getItem(COVER_COLOR) !== 'off';
  } catch {
    return true;
  }
}
export function setFollowsCover(on) {
  try {
    localStorage.setItem(COVER_COLOR, on ? 'on' : 'off');
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen
  }
  window.dispatchEvent(new Event('app:cover-color'));
}
