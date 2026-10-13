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
